#!/usr/bin/env node
/**
 * Pax8 MCP Server
 *
 * Tools for the Pax8 Partner API (companies, products, subscriptions, orders,
 * invoices, quotes). Every tool is listed up front so remote clients and
 * Conduit grants can see them without a navigation round-trip.
 *
 * Supports stdio and stateless HTTP (Streamable HTTP).
 * Auth: PAX8_CLIENT_ID / PAX8_CLIENT_SECRET, or per-request
 *       X-Pax8-Client-ID / X-Pax8-Client-Secret when AUTH_MODE=gateway.
 *       Gateway mode never falls back to PAX8_* env credentials.
 *
 * HTTP transport refuses to start unless CONDUIT_S2S_SECRET is a real secret.
 * Known placeholders are refused even when MCP_ALLOW_INSECURE_DEV=1.
 * That flag is a local-only escape hatch: it logs a warning, skips
 * X-Gateway-S2S, and listens on 127.0.0.1 only.
 * A configured secret honors MCP_HTTP_HOST. Unset defaults to 127.0.0.1.
 * /health stays unauthenticated and does not read credentials.
 * stdio does not use S2S auth.
 */

import { createServer, IncomingMessage, ServerResponse, type Server as HttpServer } from "node:http";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import { allTools, domainToolNames, resolveToolName } from "./catalog.js";
import { handleCompanyTool } from "./domains/companies.js";
import { handleInvoiceTool } from "./domains/invoices.js";
import { handleOrderTool } from "./domains/orders.js";
import { handleProductTool } from "./domains/products.js";
import { handleQuoteTool } from "./domains/quotes.js";
import { handleSubscriptionTool } from "./domains/subscriptions.js";
import { isLocalRequest } from "./local-request-guard.js";
import { registerResourceHandlers } from "./resources.js";
import { S2S_HEADER, verifyS2sHeader } from "./s2s-verify.js";
import { toPax8Error } from "./utils/errors.js";
import { runWithCredentials } from "./utils/client.js";

type TransportType = "stdio" | "http";
type AuthMode = "env" | "gateway";

/**
 * Public example values. A copied placeholder must not verify as a real
 * secret, and MCP_ALLOW_INSECURE_DEV does not bypass this list.
 */
const KNOWN_PLACEHOLDER_SECRETS = new Set([
  "replace-with-a-real-secret",
  "your-s2s-secret",
  "your-secret",
  "changeme",
  "change-me",
  "placeholder",
  "secret",
  "example",
  "replace-me",
  "s2s-secret",
]);

const LOOPBACK_HOST = "127.0.0.1";

const MISSING_S2S_SECRET_ERROR =
  "Refusing to start HTTP transport: CONDUIT_S2S_SECRET is empty. " +
  "An empty secret would accept unauthenticated /mcp requests (CWE-306). " +
  "Set CONDUIT_S2S_SECRET to the gateway-provisioned service-to-service secret, " +
  "or set MCP_ALLOW_INSECURE_DEV=1 to bypass this check for local development only.";

const PLACEHOLDER_S2S_SECRET_ERROR =
  "Refusing to start HTTP transport: CONDUIT_S2S_SECRET is a known placeholder. " +
  "Generate a secret with `openssl rand -hex 32` and set CONDUIT_S2S_SECRET to that value.";

const INSECURE_DEV_WARNING =
  "SECURITY WARNING: CONDUIT_S2S_SECRET is empty and MCP_ALLOW_INSECURE_DEV=1. " +
  "HTTP /mcp is starting WITHOUT service-to-service authentication and listens on 127.0.0.1 only. " +
  "Do not use MCP_ALLOW_INSECURE_DEV outside local development.";

let httpServer: HttpServer | undefined;

function headerValue(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** Hosts that are already loopback. The insecure-dev bypass still binds 127.0.0.1. */
function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[(.+)\]$/, "$1");
  if (normalized === "localhost" || normalized === "::1" || normalized === "127.0.0.1") {
    return true;
  }
  const bare = normalized.startsWith("::ffff:") ? normalized.slice("::ffff:".length) : normalized;
  const parts = bare.split(".");
  if (parts.length !== 4) return false;
  if (parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return false;
  return parts[0] === "127";
}

/**
 * Secret for X-Gateway-S2S on /mcp. Read at HTTP startup, not module load.
 * The HMAC key is used exactly as configured. Empty or whitespace-only values
 * fail closed unless MCP_ALLOW_INSECURE_DEV=1. A known placeholder
 * always fails closed. The secret value is never written to logs.
 */
function resolveHttpS2sSecret(): string {
  const secret = process.env.CONDUIT_S2S_SECRET ?? "";
  const trimmed = secret.trim();
  if (KNOWN_PLACEHOLDER_SECRETS.has(trimmed.toLowerCase())) {
    console.error(PLACEHOLDER_S2S_SECRET_ERROR);
    process.exit(1);
  }
  if (trimmed) return secret;

  if (process.env.MCP_ALLOW_INSECURE_DEV === "1") {
    console.error(INSECURE_DEV_WARNING);
    return "";
  }

  console.error(MISSING_S2S_SECRET_ERROR);
  process.exit(1);
}

/**
 * No secret (insecure-dev bypass only): always 127.0.0.1, including when
 * MCP_HTTP_HOST is a wider address such as 0.0.0.0.
 * A configured secret honors MCP_HTTP_HOST. Unset defaults to 127.0.0.1.
 */
function resolveListenHost(s2sSecret: string): string {
  const configured = (process.env.MCP_HTTP_HOST ?? "").trim();
  if (s2sSecret) return configured || LOOPBACK_HOST;
  if (configured && !isLoopbackHost(configured)) {
    console.error(
      `WARNING: MCP_HTTP_HOST=${configured} is not a loopback address. ` +
        "MCP_ALLOW_INSECURE_DEV=1 without CONDUIT_S2S_SECRET cannot listen there. " +
        `Binding ${LOOPBACK_HOST} only.`
    );
  }
  return LOOPBACK_HOST;
}

function createFreshServer(): Server {
  const server = new Server(
    {
      name: "pax8-mcp",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
        resources: {},
      },
    }
  );

  registerResourceHandlers(server);

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return { tools: allTools() };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const { name, arguments: args } = request.params;
    const resolved = resolveToolName(name);

    try {
      if (resolved === "pax8_navigate") {
        const { domain } = args as { domain: string };
        const toolNames = domainToolNames(domain);
        return {
          content: [
            {
              type: "text",
              text: `Domain ${domain} tools (already listed, no further navigation required): ${toolNames.join(", ")}`,
            },
          ],
        };
      }

      if (resolved === "pax8_back") {
        return {
          content: [
            {
              type: "text",
              text: "All Pax8 tools are listed. Call companies, products, subscriptions, orders, invoices, or quotes tools directly.",
            },
          ],
        };
      }

      const toolArgs = (args ?? {}) as Record<string, unknown>;

      if (resolved.startsWith("pax8_companies_")) {
        return await handleCompanyTool(resolved, toolArgs);
      }
      if (resolved.startsWith("pax8_products_")) {
        return await handleProductTool(resolved, toolArgs);
      }
      if (resolved.startsWith("pax8_subscriptions_")) {
        return await handleSubscriptionTool(resolved, toolArgs, extra?.signal);
      }
      if (resolved.startsWith("pax8_orders_")) {
        return await handleOrderTool(resolved, toolArgs);
      }
      if (resolved.startsWith("pax8_invoices_")) {
        return await handleInvoiceTool(resolved, toolArgs);
      }
      if (resolved.startsWith("pax8_quotes_")) {
        return await handleQuoteTool(resolved, toolArgs);
      }

      return {
        content: [
          {
            type: "text",
            text: `Unknown tool: ${name}.`,
          },
        ],
        isError: true,
      };
    } catch (error) {
      const typed = toPax8Error(error);
      console.error(
        `Tool ${resolved} failed: ${typed.code}${typed.status ? ` status=${typed.status}` : ""}`
      );
      return {
        content: [{ type: "text", text: JSON.stringify({ error: typed.toJSON() }, null, 2) }],
        isError: true,
      };
    }
  });

  return server;
}

async function startStdioTransport(): Promise<void> {
  const server = createFreshServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Pax8 MCP server running on stdio");
}

export async function startHttpTransport(): Promise<HttpServer> {
  const s2sSecret = resolveHttpS2sSecret();
  const port = parseInt(process.env.MCP_HTTP_PORT || "8080", 10);
  // Loopback unless the operator opts into a wider bind. A wider bind is
  // honored only when CONDUIT_S2S_SECRET is set. The insecure-dev bypass
  // always listens on 127.0.0.1, including when the image sets 0.0.0.0.
  const host = resolveListenHost(s2sSecret);
  const authMode = (process.env.AUTH_MODE as AuthMode) || "env";
  const isGatewayMode = authMode === "gateway";

  httpServer = createServer((req: IncomingMessage, res: ServerResponse) => {
    // Only the path is used, so parse against a fixed base rather than the
    // client-supplied Host header. A target that still cannot be parsed (e.g. "//")
    // must answer 400, never throw out of the listener.
    let url: URL;
    try {
      url = new URL(req.url || "/", 'http://localhost');
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Bad request' }));
      return;
    }

    if (url.pathname === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          status: "ok",
          transport: "http",
          authMode: isGatewayMode ? "gateway" : "env",
          s2sEnforced: s2sSecret !== "",
          timestamp: new Date().toISOString(),
        })
      );
      return;
    }

    if (url.pathname === "/mcp") {
      // Empty s2sSecret is only reachable when MCP_ALLOW_INSECURE_DEV=1;
      // startup refuses otherwise. A configured secret is always enforced,
      // before any credential extraction.
      if (s2sSecret === "" && !isLocalRequest(req.headers)) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Local development requires a loopback Host and Origin if present." }));
        return;
      }

      if (s2sSecret && !verifyS2sHeader(headerValue(req.headers[S2S_HEADER]), s2sSecret)) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error:
              "Missing or invalid X-Gateway-S2S header: this endpoint only accepts requests signed by the gateway.",
          })
        );
        return;
      }

      if (req.method !== "POST") {
        res.writeHead(405, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            error: { code: -32000, message: "Method not allowed" },
            id: null,
          })
        );
        return;
      }

      let clientId: string | undefined;
      let clientSecret: string | undefined;
      if (isGatewayMode) {
        // Gateway mode: credentials must arrive on every request. Reject
        // explicitly when either header is missing. Falling through would
        // resolve PAX8_* from the process environment, which is not
        // request-scoped.
        clientId = headerValue(req.headers["x-pax8-client-id"]);
        clientSecret = headerValue(req.headers["x-pax8-client-secret"]);

        if (!clientId || !clientSecret) {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              error: "Missing credentials",
              message:
                "Gateway mode requires X-Pax8-Client-ID and X-Pax8-Client-Secret headers",
              required: ["X-Pax8-Client-ID", "X-Pax8-Client-Secret"],
            })
          );
          return;
        }
      }

      const requestServer = createFreshServer();
      const requestTransport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });

      res.on("close", () => {
        void requestTransport.close();
        void requestServer.close();
      });

      const handle = async () => {
        try {
          await requestServer.connect(requestTransport);
          await requestTransport.handleRequest(req, res);
        } catch (error) {
          const typed = toPax8Error(error);
          console.error(`Error handling MCP request: ${typed.code}`);
          if (!res.headersSent) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                jsonrpc: "2.0",
                error: { code: -32603, message: "Internal error" },
                id: null,
              })
            );
          }
        }
      };

      if (isGatewayMode) {
        void runWithCredentials(
          { clientId: clientId!, clientSecret: clientSecret! },
          handle
        );
      } else {
        void handle();
      }
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        error: "Not found",
        endpoints: ["/mcp", "/health"],
      })
    );
  });

  await new Promise<void>((resolve) => {
    httpServer!.listen(port, host, () => {
      console.error(`Pax8 MCP server listening on http://${host}:${port}/mcp`);
      console.error(`Health check available at http://${host}:${port}/health`);
      console.error(
        `Authentication mode: ${isGatewayMode ? "gateway (header-based)" : "env (environment variables)"}`
      );
      console.error(`Conduit S2S: ${s2sSecret ? "enforced" : "not enforced (local dev bypass)"}`);
      resolve();
    });
  });

  return httpServer;
}

export async function stopHttpServer(): Promise<void> {
  if (!httpServer) return;
  const server = httpServer;
  httpServer = undefined;
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

function setupShutdownHandlers(): void {
  const shutdown = async () => {
    console.error("Shutting down Pax8 MCP server...");
    await stopHttpServer();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

async function main() {
  setupShutdownHandlers();
  const transportType = (process.env.MCP_TRANSPORT as TransportType) || "stdio";

  if (transportType === "http") {
    await startHttpTransport();
  } else {
    await startStdioTransport();
  }
}

process.on("unhandledRejection", (reason) => {
  const typed = toPax8Error(reason);
  console.error(`Unhandled Rejection: ${typed.code}`);
  process.exit(1);
});

process.on("uncaughtException", (error) => {
  const typed = toPax8Error(error);
  console.error(`Uncaught Exception: ${typed.code}`);
  process.exit(1);
});

// Vitest imports this module to call startHttpTransport. Skip the CLI
// entrypoint there. `node dist/index.js` still starts stdio or HTTP.
if (process.env.VITEST !== "true") {
  main().catch((error) => {
    const typed = toPax8Error(error);
    console.error(`Failed to start Pax8 MCP server: ${typed.code}`);
    process.exit(1);
  });
}
