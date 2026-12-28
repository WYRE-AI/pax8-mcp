/**
 * S2S guard runs before Pax8 token acquisition.
 *
 * A missing or invalid X-Gateway-S2S header must not reach
 * POST /v1/token. The negative control proves the fetch stub would have
 * counted that call if the guard were ordered too late.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";

const TEST_HOST = "127.0.0.1";
const TEST_PORT = 47641;
const TEST_S2S_SECRET = "test-s2s-guard-ordering-secret-do-not-use-in-prod";
const WRONG_S2S_SECRET = "wrong-secret-must-not-verify";

function mintS2sHeader(secret: string, unixSeconds: number): string {
  const message = `t=${unixSeconds}`;
  const hex = createHmac("sha256", secret).update(message).digest("hex");
  return `${message},v1=${hex}`;
}

const GATEWAY_HEADERS = {
  "x-pax8-client-id": "test-client-id",
  "x-pax8-client-secret": "test-client-secret",
};

let realFetch: typeof fetch;
let tokenCalls = 0;
let dataCalls = 0;

function installFetchStub(): void {
  tokenCalls = 0;
  dataCalls = 0;
  const stub = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

    if (url.startsWith(`http://${TEST_HOST}:${TEST_PORT}`)) {
      return realFetch(input as never, init);
    }
    if (url.startsWith("https://api.pax8.com/v1/token")) {
      tokenCalls++;
      return new Response(
        JSON.stringify({ access_token: "fake-access-token", expires_in: 3600, token_type: "Bearer" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url.startsWith("https://api.pax8.com")) {
      dataCalls++;
      return new Response(
        JSON.stringify({ content: [], page: { size: 50, totalElements: 0, totalPages: 1, number: 0 } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return realFetch(input as never, init);
  });
  global.fetch = stub as unknown as typeof fetch;
}

async function postToMcp(headers: Record<string, string>, body: unknown): Promise<Response> {
  return realFetch(`http://${TEST_HOST}:${TEST_PORT}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

async function waitForServerReady(): Promise<void> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    try {
      const res = await realFetch(`http://${TEST_HOST}:${TEST_PORT}/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("pax8-mcp test HTTP server did not become ready in time");
}

beforeAll(async () => {
  realFetch = globalThis.fetch.bind(globalThis);
  process.env.MCP_TRANSPORT = "http";
  process.env.AUTH_MODE = "gateway";
  process.env.MCP_HTTP_PORT = String(TEST_PORT);
  process.env.MCP_HTTP_HOST = TEST_HOST;
  process.env.CONDUIT_S2S_SECRET = TEST_S2S_SECRET;
  delete process.env.PAX8_CLIENT_ID;
  delete process.env.PAX8_CLIENT_SECRET;

  const server = await import("../index.js");
  await server.startHttpTransport();
  await waitForServerReady();
});

afterAll(async () => {
  const server = await import("../index.js");
  await server.stopHttpServer();
  global.fetch = realFetch;
});

beforeEach(() => {
  installFetchStub();
});

const LIST_COMPANIES = {
  jsonrpc: "2.0",
  method: "tools/call",
  params: { name: "pax8-list-companies", arguments: {} },
  id: 2,
};

describe("S2S guard ordering vs Pax8 token acquisition", () => {
  it("does not reach the token endpoint when the S2S header is missing", async () => {
    const res = await postToMcp({ ...GATEWAY_HEADERS }, LIST_COMPANIES);
    expect(res.status).toBe(401);
    expect(tokenCalls).toBe(0);
    expect(dataCalls).toBe(0);
  });

  it("does not reach the token endpoint when the S2S header is invalid", async () => {
    const res = await postToMcp(
      {
        ...GATEWAY_HEADERS,
        "x-gateway-s2s": mintS2sHeader(WRONG_S2S_SECRET, Math.floor(Date.now() / 1000)),
      },
      LIST_COMPANIES
    );
    expect(res.status).toBe(401);
    expect(tokenCalls).toBe(0);
    expect(dataCalls).toBe(0);
  });

  it("reaches the token endpoint when the S2S header is valid and a grant alias runs", async () => {
    const res = await postToMcp(
      {
        ...GATEWAY_HEADERS,
        "x-gateway-s2s": mintS2sHeader(TEST_S2S_SECRET, Math.floor(Date.now() / 1000)),
      },
      LIST_COMPANIES
    );
    expect(res.status).toBe(200);
    expect(tokenCalls).toBeGreaterThan(0);
    expect(dataCalls).toBeGreaterThan(0);
    const body = await res.text();
    expect(body).not.toContain("test-client-secret");
    expect(body).not.toContain("fake-access-token");
  });
});
