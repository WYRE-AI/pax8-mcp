/**
 * Pax8 REST Client
 *
 * Lightweight HTTP client for the Pax8 API with OAuth2 client credentials
 * flow and automatic token management.
 *
 * Base URL: https://api.pax8.com/v1/
 * Token URL: https://login.pax8.com/oauth/token
 */

import { AsyncLocalStorage } from "node:async_hooks";

const PAX8_API_BASE = "https://api.pax8.com/v1";
const PAX8_TOKEN_URL = "https://login.pax8.com/oauth/token";
const PAX8_AUDIENCE = "api://p8p.client";
const MAX_PAGE_SIZE = 200;

/**
 * Configuration for the Pax8 client
 */
interface Pax8ClientConfig {
  clientId: string;
  clientSecret: string;
}

/**
 * Pax8 paginated response envelope
 */
interface Pax8PaginatedResponse<T = unknown> {
  content: T[];
  page: {
    size: number;
    totalElements: number;
    totalPages: number;
    number: number;
  };
}

/**
 * Pax8 REST client with OAuth2 token management
 */
export class Pax8Client {
  private config: Pax8ClientConfig;
  private accessToken: string | null = null;
  private tokenExpiry: number = 0;

  constructor(config: Pax8ClientConfig) {
    this.config = config;
  }

  /**
   * Authenticate with Pax8 OAuth2 endpoint.
   * Caches the token until expiry.
   */
  async authenticate(): Promise<void> {
    const response = await fetch(PAX8_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        audience: PAX8_AUDIENCE,
        grant_type: "client_credentials",
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(
        `Pax8 authentication failed (${response.status}): ${body}`
      );
    }

    const data = (await response.json()) as {
      access_token: string;
      expires_in: number;
      token_type: string;
    };

    this.accessToken = data.access_token;
    // Expire 60 seconds early to avoid edge cases
    this.tokenExpiry = Date.now() + (data.expires_in - 60) * 1000;
  }

  /**
   * Ensure we have a valid access token, refreshing if needed
   */
  private async ensureAuth(): Promise<string> {
    if (!this.accessToken || Date.now() >= this.tokenExpiry) {
      await this.authenticate();
    }
    return this.accessToken!;
  }

  /**
   * Make an authenticated request to the Pax8 API
   */
  private async request(
    method: string,
    path: string,
    params?: Record<string, string>,
    body?: unknown
  ): Promise<unknown> {
    const token = await this.ensureAuth();

    let url = `${PAX8_API_BASE}/${path}`;
    if (params && Object.keys(params).length > 0) {
      const searchParams = new URLSearchParams(params);
      url += `?${searchParams.toString()}`;
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    const options: RequestInit = { method, headers };
    if (body !== undefined) {
      options.body = JSON.stringify(body);
    }

    const response = await fetch(url, options);

    if (!response.ok) {
      const responseBody = await response.text();
      throw new Error(
        `Pax8 API error ${method} /${path} (${response.status}): ${responseBody}`
      );
    }

    // Handle 204 No Content
    if (response.status === 204) {
      return null;
    }

    return response.json();
  }

  /**
   * GET request
   */
  async get(path: string, params?: Record<string, string>): Promise<unknown> {
    return this.request("GET", path, params);
  }

  /**
   * POST request. Optional query params are appended to the path
   * (for example `isMock=true` on POST /orders).
   */
  async post(
    path: string,
    body: unknown,
    params?: Record<string, string>
  ): Promise<unknown> {
    return this.request("POST", path, params, body);
  }

  /**
   * PUT request
   */
  async put(path: string, body: unknown): Promise<unknown> {
    return this.request("PUT", path, undefined, body);
  }

  /**
   * DELETE request
   */
  async delete(path: string): Promise<unknown> {
    return this.request("DELETE", path);
  }

  /**
   * Fetch all pages of a paginated endpoint.
   * Returns the combined content array from all pages.
   */
  async getPaginated(
    path: string,
    params?: Record<string, string>
  ): Promise<unknown[]> {
    const allItems: unknown[] = [];
    let page = 0;
    let totalPages = 1;

    const baseParams = { ...params, size: String(MAX_PAGE_SIZE) };

    do {
      const response = (await this.get(path, {
        ...baseParams,
        page: String(page),
      })) as Pax8PaginatedResponse;

      if (response.content) {
        allItems.push(...response.content);
      }

      totalPages = response.page?.totalPages ?? 1;
      page++;
    } while (page < totalPages);

    return allItems;
  }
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
 * @throws Error if PAX8_CLIENT_ID or PAX8_CLIENT_SECRET environment variables are not set
 * @returns A new Pax8Client instance
 */
export function getClient(): Pax8Client {
  const creds = getCredentials();
  if (!creds) {
    throw new Error(
      "PAX8_CLIENT_ID and PAX8_CLIENT_SECRET environment variables are required. " +
        "Generate API credentials from the Pax8 partner portal."
    );
  }
  return new Pax8Client(creds);
}
