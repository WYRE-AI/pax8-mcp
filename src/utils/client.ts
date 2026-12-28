/**
 * Pax8 REST Client
 *
 * Lightweight HTTP client for the Pax8 Partner API with OAuth2 client
 * credentials and automatic token management.
 *
 * API:   https://api.pax8.com/v1  (quotes live under /v2)
 * Token: https://api.pax8.com/v1/token
 *        audience https://api.pax8.com  (partner endpoints)
 *
 * Override with PAX8_TOKEN_URL and PAX8_AUDIENCE when a tenant still uses
 * the legacy login host or the api://p8p.client audience.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { Pax8ApiError, codeFromStatus, redactSecrets } from "./errors.js";

const PAX8_API_ORIGIN = "https://api.pax8.com";
const PAX8_API_BASE = `${PAX8_API_ORIGIN}/v1`;
const DEFAULT_TOKEN_URL = `${PAX8_API_BASE}/token`;
const DEFAULT_AUDIENCE = "https://api.pax8.com";

export type Pax8ApiVersion = "v1" | "v2";

/**
 * Configuration for the Pax8 client
 */
interface Pax8ClientConfig {
  clientId: string;
  clientSecret: string;
}

/**
 * Pax8 REST client with OAuth2 token management.
 * One instance per call — tokens are not shared across tenants.
 */
export class Pax8Client {
  private config: Pax8ClientConfig;
  private accessToken: string | null = null;
  private tokenExpiry: number = 0;

  constructor(config: Pax8ClientConfig) {
    this.config = config;
  }

  private tokenUrl(): string {
    return process.env.PAX8_TOKEN_URL || DEFAULT_TOKEN_URL;
  }

  private audience(): string {
    return process.env.PAX8_AUDIENCE || DEFAULT_AUDIENCE;
  }

  /**
   * Authenticate with the Pax8 token endpoint.
   * Caches the token until expiry. The access token is never logged.
   */
  async authenticate(signal?: AbortSignal): Promise<void> {
    let response: Response;
    try {
      response = await fetch(this.tokenUrl(), {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          client_id: this.config.clientId,
          client_secret: this.config.clientSecret,
          audience: this.audience(),
          grant_type: "client_credentials",
        }),
      });
    } catch (error) {
      if (signal?.aborted) throw abortedRequestError("POST", "token");
      const message = error instanceof Error ? error.message : "token request failed";
      throw new Pax8ApiError("network", `Pax8 authentication failed: ${message}`);
    }

    if (!response.ok) {
      const body = await response.text();
      throw new Pax8ApiError(
        "auth",
        `Pax8 authentication failed (${response.status}): ${redactSecrets(body)}`,
        { status: response.status }
      );
    }

    let data: { access_token?: unknown; expires_in?: unknown };
    try {
      const parsed: unknown = await response.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("token response is not an object");
      }
      data = parsed as { access_token?: unknown; expires_in?: unknown };
    } catch {
      // Malformed JSON or a non-object body: no token, and no API request
      // was dispatched with it.
      throw new Pax8ApiError(
        "auth",
        "Pax8 authentication returned a malformed token response",
        { status: response.status }
      );
    }

    if (typeof data.access_token !== "string" || data.access_token === "") {
      throw new Pax8ApiError("auth", "Pax8 authentication returned no access token", {
        status: response.status,
      });
    }

    this.accessToken = data.access_token;
    const ttl = typeof data.expires_in === "number" ? data.expires_in : 3600;
    // Expire 60 seconds early to avoid edge cases
    this.tokenExpiry = Date.now() + Math.max(0, ttl - 60) * 1000;
  }

  /**
   * Ensure we have a valid access token, refreshing if needed
   */
  private async ensureAuth(signal?: AbortSignal): Promise<string> {
    if (!this.accessToken || Date.now() >= this.tokenExpiry) {
      await this.authenticate(signal);
    }
    return this.accessToken!;
  }

  private endpoint(path: string, apiVersion: Pax8ApiVersion): string {
    const base = apiVersion === "v2" ? `${PAX8_API_ORIGIN}/v2` : PAX8_API_BASE;
    return `${base}/${path.replace(/^\//, "")}`;
  }

  /**
   * Make an authenticated request to the Pax8 API.
   * Query values are strings. Upstream bodies are redacted before they
   * become error messages.
   */
  async request(
    method: string,
    path: string,
    params?: Record<string, string>,
    body?: unknown,
    apiVersion: Pax8ApiVersion = "v1",
    signal?: AbortSignal,
    timeoutMs?: number
  ): Promise<unknown> {
    if (signal?.aborted) throw abortedRequestError(method, path);
    let token: string;
    try {
      token = await this.ensureAuth(signal);
    } catch (error) {
      // Token refresh happens before fetch(); the API request was not sent.
      if (error instanceof Pax8ApiError) {
        error.beforeDispatch = true;
        throw error;
      }
      // Any other authentication failure also happened before dispatch.
      const message = error instanceof Error ? error.message : "token request failed";
      const wrapped = new Pax8ApiError("auth", "Pax8 authentication failed: " + message);
      wrapped.beforeDispatch = true;
      throw wrapped;
    }
    // The caller may have cancelled while the token was being refreshed.
    if (signal?.aborted) throw abortedRequestError(method, path);

    let url = this.endpoint(path, apiVersion);
    if (params && Object.keys(params).length > 0) {
      const searchParams = new URLSearchParams(params);
      url += `?${searchParams.toString()}`;
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    };

    // Do not attach the caller signal to a dispatched request. Aborting an
    // in-flight write would hide whether Pax8 applied it, and would let the
    // next queued update read the subscription before that outcome is known.
    // The signal is checked before dispatch and during token refresh only.
    const options: RequestInit = { method, headers };
    if (timeoutMs !== undefined) options.signal = AbortSignal.timeout(timeoutMs);
    if (body !== undefined) {
      options.body = JSON.stringify(body);
    }

    let response: Response;
    try {
      response = await fetch(url, options);
    } catch (error) {
      const message = error instanceof Error ? error.message : "request failed";
      throw new Pax8ApiError(
        "network",
        `Pax8 API network error ${method} /${path}: ${message}`
      );
    }

    if (!response.ok) {
      let responseBody: string;
      try {
        responseBody = await response.text();
      } catch {
        // The status is already known even if the body cannot be read
        // (for example, the timeout fired while the body was streaming).
        responseBody = "";
      }
      const retryAfter = response.headers.get("retry-after") ?? undefined;
      throw new Pax8ApiError(
        codeFromStatus(response.status),
        `Pax8 API error ${method} /${path} (${response.status}): ${redactSecrets(responseBody)}`,
        { status: response.status, retryAfter }
      );
    }

    if (response.status === 204) {
      return null;
    }

    const text = await response.text();
    if (!text) return null;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }

  async get(
    path: string,
    params?: Record<string, string>,
    apiVersion: Pax8ApiVersion = "v1"
  ): Promise<unknown> {
    return this.request("GET", path, params, undefined, apiVersion);
  }

  async post(
    path: string,
    body: unknown,
    params?: Record<string, string>,
    apiVersion: Pax8ApiVersion = "v1"
  ): Promise<unknown> {
    return this.request("POST", path, params, body, apiVersion);
  }

  async put(
    path: string,
    body: unknown,
    apiVersion: Pax8ApiVersion = "v1",
    signal?: AbortSignal,
    timeoutMs?: number
  ): Promise<unknown> {
    return this.request("PUT", path, undefined, body, apiVersion, signal, timeoutMs);
  }

  async patch(path: string, body: unknown): Promise<unknown> {
    return this.request("PATCH", path, undefined, body, "v1");
  }

  async delete(path: string): Promise<unknown> {
    return this.request("DELETE", path);
  }
}

/**
 * True only for a `Pax8ApiError` whose code is `"aborted"`, which the client
 * throws when the caller signal was aborted before a request was dispatched.
 * Native `AbortError` or `TimeoutError` exceptions are not matched; the client
 * wraps those in a `Pax8ApiError` with code `"network"`.
 */
export function isAbortError(error: unknown): boolean {
  return error instanceof Pax8ApiError && error.code === "aborted";
}

function abortedRequestError(method: string, path: string): Pax8ApiError {
  return new Pax8ApiError(
    "aborted",
    `Pax8 request ${method} /${path} was cancelled by the caller before it was sent.`
  );
}

/**
 * Request-scoped credential store. Gateway mode runs each HTTP request's
 * handler inside `runWithCredentials`, so concurrent requests for different
 * tenants each see only their own credentials — no shared mutable state to
 * race on (the prior implementation mutated `process.env` + a module-level
 * client singleton per request, which let one tenant's in-flight request
 * observe another tenant's credentials under concurrent load).
 */
const credStore = new AsyncLocalStorage<Pax8ClientConfig>();

export function runWithCredentials<T>(
  creds: Pax8ClientConfig,
  fn: () => T
): T {
  return credStore.run(creds, fn);
}

export function getCredentials(): Pax8ClientConfig | null {
  const scoped = credStore.getStore();
  if (scoped?.clientId && scoped?.clientSecret) return scoped;

  const clientId = process.env.PAX8_CLIENT_ID;
  const clientSecret = process.env.PAX8_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

/**
 * Build a fresh Pax8 client from the current request's scoped credentials
 * (or `process.env` outside gateway mode, e.g. stdio). No client instance
 * is cached or shared across calls.
 *
 * @throws Pax8ApiError if credentials are not set
 */
export function getClient(): Pax8Client {
  const creds = getCredentials();
  if (!creds) {
    throw new Pax8ApiError(
      "config",
      "PAX8_CLIENT_ID and PAX8_CLIENT_SECRET environment variables are required. " +
        "Generate API credentials from the Pax8 partner portal (Integrations Hub). " +
        "In Conduit gateway mode, send X-Pax8-Client-ID and X-Pax8-Client-Secret."
    );
  }
  return new Pax8Client(creds);
}

/** Exported for tests that lock the documented token defaults. */
export const PAX8_DEFAULT_TOKEN_URL = DEFAULT_TOKEN_URL;
export const PAX8_DEFAULT_AUDIENCE = DEFAULT_AUDIENCE;
