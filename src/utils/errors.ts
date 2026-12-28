/**
 * Typed Pax8 failures returned to MCP clients.
 *
 * Messages are redacted before they leave this module. Auth responses and
 * upstream bodies sometimes echo client ids or token material; logs and tool
 * results only see the code, HTTP status, and a scrubbed message.
 */

export type Pax8ErrorCode =
  | "auth"
  | "not_found"
  | "rate_limited"
  | "validation"
  | "upstream"
  | "network"
  | "config"
  | "aborted";

const SECRET_FIELD_RE =
  /((?:access_token|client_secret|client_id|refresh_token|id_token|authorization)["']?\s*[:=]\s*["']?)[^"',\s}]+/gi;
const BEARER_RE = /Bearer\s+[A-Za-z0-9._~+/-]+=*/gi;

export function redactSecrets(text: string): string {
  return text
    .replace(BEARER_RE, "Bearer [redacted]")
    .replace(SECRET_FIELD_RE, "$1[redacted]")
    .slice(0, 500);
}

export function codeFromStatus(status: number): Pax8ErrorCode {
  if (status === 401 || status === 403) return "auth";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status === 400 || status === 409 || status === 422) return "validation";
  return "upstream";
}

export interface Pax8ErrorBody {
  code: Pax8ErrorCode;
  message: string;
  status?: number;
  retryAfter?: string;
}

export class Pax8ApiError extends Error {
  readonly code: Pax8ErrorCode;
  readonly status?: number;
  readonly retryAfter?: string;
  /**
   * True when the failure happened before the API request was dispatched
   * (for example, the access token could not be refreshed). Nothing was sent.
   */
  beforeDispatch?: boolean;

  constructor(
    code: Pax8ErrorCode,
    message: string,
    options?: { status?: number; retryAfter?: string }
  ) {
    super(redactSecrets(message));
    this.name = "Pax8ApiError";
    this.code = code;
    this.status = options?.status;
    this.retryAfter = options?.retryAfter;
  }

  toJSON(): Pax8ErrorBody {
    return {
      code: this.code,
      message: this.message,
      ...(this.status !== undefined ? { status: this.status } : {}),
      ...(this.retryAfter ? { retryAfter: this.retryAfter } : {}),
    };
  }
}

export function toPax8Error(error: unknown): Pax8ApiError {
  if (error instanceof Pax8ApiError) return error;
  if (error instanceof Error) {
    const network =
      error.name === "TypeError" || /fetch failed|network|ECONNREFUSED|ENOTFOUND/i.test(error.message);
    return new Pax8ApiError(network ? "network" : "upstream", error.message);
  }
  return new Pax8ApiError("upstream", "Pax8 request failed");
}
