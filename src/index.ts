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
 * Conduit S2S: when CONDUIT_S2S_SECRET is set, /mcp requires X-Gateway-S2S.
 *              Empty secret leaves enforcement off (dark-by-default).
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
import { registerResourceHandlers } from "./resources.js";
import { S2S_HEADER, verifyS2sHeader } from "./s2s-verify.js";
import { toPax8Error } from "./utils/errors.js";
import { runWithCredentials } from "./utils/client.js";

type TransportType = "stdio" | "http";
type AuthMode = "env" | "gateway";

const S2S_SECRET = process.env.CONDUIT_S2S_SECRET || "";

let httpServer: HttpServer | undefined;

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

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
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
        return await handleSubscriptionTool(resolved, toolArgs);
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

function headerValue(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name];
  if (Array.isArray(value)) return value[0];
  return value;
}

async function startHttpTransport(): Promise<void> {
  const port = parseInt(process.env.MCP_HTTP_PORT || "8080", 10);
  const host = process.env.MCP_HTTP_HOST || "0.0.0.0";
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
          s2sEnforced: S2S_SECRET !== "",
          timestamp: new Date().toISOString(),
        })
      );
      return;
    }

    if (url.pathname === "/mcp") {
      if (
        S2S_SECRET &&
        !verifyS2sHeader(headerValue(req, S2S_HEADER), S2S_SECRET)
      ) {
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
        clientId = headerValue(req, "x-pax8-client-id");
        clientSecret = headerValue(req, "x-pax8-client-secret");

        if (!clientId || !clientSecret) {
          console.error("Gateway mode: missing Pax8 credential headers");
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
      console.error(
        `Conduit S2S: ${S2S_SECRET ? "enforced" : "disabled (CONDUIT_S2S_SECRET empty)"}`
      );
      resolve();
    });
  });

  const shutdown = async () => {
    console.error("Shutting down Pax8 MCP server...");
    await stopHttpServer();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

export async function stopHttpServer(): Promise<void> {
  if (!httpServer) return;
  const server = httpServer;
  httpServer = undefined;
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

async function main() {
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

main().catch((error) => {
  const typed = toPax8Error(error);
  console.error(`Failed to start Pax8 MCP server: ${typed.code}`);
  process.exit(1);
});
