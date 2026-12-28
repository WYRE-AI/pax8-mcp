import { createHmac } from "node:crypto";
import { request } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startHttpTransport } from "../index.js";
import { isLocalRequest } from "../local-request-guard.js";

describe("local request guard", () => {
  it.each(["127.0.0.1", "127.20.30.40:8080", "localhost:8080", "[::1]", "[::1]:80"])(
    "accepts loopback Host %s",
    (host) => expect(isLocalRequest({ host })).toBe(true)
  );

  it.each([undefined, "example.com", "localhost.example.com", "127.0.0.256", "example.com@localhost"])(
    "rejects missing or non-local Host %s",
    (host) => expect(isLocalRequest({ host })).toBe(false)
  );

  it.each(["http://localhost:3000", "https://[::1]", "https://127.0.0.2"])(
    "accepts loopback Origin %s",
    (origin) => expect(isLocalRequest({ host: "localhost", origin })).toBe(true)
  );

  it.each(["null", "", "invalid", "https://example.com", "ftp://localhost", "http://localhost:65536", "http://localhost/path"])(
    "rejects invalid or foreign Origin %s",
    (origin) => expect(isLocalRequest({ host: "localhost", origin })).toBe(false)
  );
});

describe("HTTP /mcp with a foreign Host", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    { secret: "", status: 403 },
    { secret: "test-s2s-key-7419", status: 200 },
  ])("returns $status with the dev flag set", async ({ secret, status }) => {
    vi.stubEnv("MCP_HTTP_HOST", "127.0.0.1");
    vi.stubEnv("MCP_HTTP_PORT", "0");
    vi.stubEnv("AUTH_MODE", "gateway");
    vi.stubEnv("MCP_ALLOW_INSECURE_DEV", "1");
    vi.stubEnv("CONDUIT_S2S_SECRET", secret);

    const server = await startHttpTransport();
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("expected a TCP listen address");
      const message = `t=${Math.floor(Date.now() / 1000)}`;
      const headers: Record<string, string> = {
        host: "gateway.example.com",
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        "x-pax8-client-id": "test-id",
        "x-pax8-client-secret": "test-secret",
      };
      if (secret) {
        const signature = createHmac("sha256", secret).update(message).digest("hex");
        headers["x-gateway-s2s"] = `${message},v1=${signature}`;
      }
      const result = await new Promise<number | undefined>((resolve, reject) => {
        const req = request(
          { hostname: "127.0.0.1", port: address.port, path: "/mcp", method: "POST", headers },
          (res) => {
            res.resume();
            res.on("end", () => resolve(res.statusCode));
          }
        );
        req.on("error", reject);
        req.end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }));
      });
      expect(result).toBe(status);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
