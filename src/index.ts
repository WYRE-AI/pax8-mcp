#!/usr/bin/env node
/**
 * Pax8 MCP Server
 *
 * This MCP server provides tools for interacting with the Pax8 Cloud Marketplace API.
 * It implements a decision tree architecture where tools are dynamically
 * loaded based on the selected domain.
 *
 * Supports both stdio and HTTP (StreamableHTTP) transports.
 * Authentication: Set PAX8_CLIENT_ID and PAX8_CLIENT_SECRET environment variables (env mode)
 *                 or pass X-Pax8-Client-ID and X-Pax8-Client-Secret headers (gateway mode)
 * Rate Limit: 1000 requests/minute
 */

import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";

// Domain imports
import { companyTools, handleCompanyTool } from "./domains/companies.js";
import { productTools, handleProductTool } from "./domains/products.js";
import {
  subscriptionTools,
  handleSubscriptionTool,
} from "./domains/subscriptions.js";
import { orderTools, handleOrderTool } from "./domains/orders.js";
import { invoiceTools, handleInvoiceTool } from "./domains/invoices.js";
import { registerResourceHandlers } from "./resources.js";
import { runWithCredentials } from "./utils/client.js";

/**
 * Transport and auth configuration types
 */
type TransportType = "stdio" | "http";
type AuthMode = "env" | "gateway";

/**
 * Available domains for navigation
 */
type Domain =
  | "companies"
  | "products"
  | "subscriptions"
  | "orders"
  | "invoices";

/**
 * Domain metadata for navigation
 */
const domainDescriptions: Record<Domain, string> = {
  companies:
    "Company management - list, get, and create partner companies and their contacts",
  products:
    "Product catalog - browse products, view pricing, and check provisioning details",
  subscriptions:
    "Subscription lifecycle - list and get subscriptions, buy more seats on an existing subscription (confirmed write), and view usage summaries",
  orders:
    "Order management - list and get orders, and place a new product purchase (confirmed write). Seat increases on an existing subscription belong in subscriptions",
  invoices:
    "Invoice retrieval - list invoices, get details, and view line items",
};

/**
 * Server state management
 */
interface ServerState {
  currentDomain: Domain | null;
}

const state: ServerState = {
  currentDomain: null,
};

/**
 * Get tools for a specific domain
 */
function getDomainTools(domain: Domain): Tool[] {
  switch (domain) {
    case "companies":
      return companyTools;
    case "products":
      return productTools;
    case "subscriptions":
      return subscriptionTools;
    case "orders":
      return orderTools;
    case "invoices":
      return invoiceTools;
  }
}

/**
 * Navigation tool - entry point for decision tree
 */
const navigateTool: Tool = {
  name: "pax8_navigate",
  description:
    "Navigate to a specific domain in Pax8. Call this first to select which area you want to work with. After navigation, domain-specific tools will be available.",
  inputSchema: {
    type: "object",
    properties: {
      domain: {
        type: "string",
        enum: [
          "companies",
          "products",
          "subscriptions",
          "orders",
          "invoices",
        ],
        description: `The domain to navigate to:
- companies: ${domainDescriptions.companies}
- products: ${domainDescriptions.products}
- subscriptions: ${domainDescriptions.subscriptions}
- orders: ${domainDescriptions.orders}
- invoices: ${domainDescriptions.invoices}`,
      },
    },
    required: ["domain"],
  },
};

/**
 * Back navigation tool - return to domain selection
 */
const backTool: Tool = {
  name: "pax8_back",
  description:
    "Return to domain selection. Use this to switch to a different area of Pax8.",
  inputSchema: {
    type: "object",
    properties: {},
  },
};

/**
 * Create a fresh MCP server with all request handlers registered.
 *
 * A new Server instance is built for every HTTP request (see startHttpTransport)
 * so that each client can run `initialize` independently. Reusing a single
 * shared Server + stateful transport caused every client after the first to
 * receive "-32600 Server already initialized" and therefore see zero tools.
 */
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

  // MCP Apps (SEP-1865): serve the ui:// subscription-card resource.
  registerResourceHandlers(server);

  /**
   * Handle ListTools requests - returns tools based on current state
   */
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const tools: Tool[] = [];

    if (state.currentDomain === null) {
      // At root - show navigation tool only
      tools.push(navigateTool);
    } else {
      // In a domain - show domain tools plus back navigation
      tools.push(backTool);
      tools.push(...getDomainTools(state.currentDomain));
    }

    return { tools };
  });

  /**
   * Handle CallTool requests
   */
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    try {
      // Handle navigation
      if (name === "pax8_navigate") {
        const { domain } = args as { domain: Domain };
        state.currentDomain = domain;

        const domainTools = getDomainTools(domain);
        const toolNames = domainTools.map((t) => t.name).join(", ");

        return {
          content: [
            {
              type: "text",
              text: `Navigated to ${domain} domain. Available tools: ${toolNames}`,
            },
          ],
        };
      }

      // Handle back navigation
      if (name === "pax8_back") {
        state.currentDomain = null;
        return {
          content: [
            {
              type: "text",
              text: "Returned to domain selection. Use pax8_navigate to select a domain: companies, products, subscriptions, orders, invoices",
            },
          ],
        };
      }

      // Route to appropriate domain handler
      const toolArgs = (args ?? {}) as Record<string, unknown>;

      if (name.startsWith("pax8_companies_")) {
        return await handleCompanyTool(name, toolArgs);
      }
      if (name.startsWith("pax8_products_")) {
        return await handleProductTool(name, toolArgs);
      }
      if (name.startsWith("pax8_subscriptions_")) {
        return await handleSubscriptionTool(name, toolArgs);
      }
      if (name.startsWith("pax8_orders_")) {
        return await handleOrderTool(name, toolArgs);
      }
      if (name.startsWith("pax8_invoices_")) {
        return await handleInvoiceTool(name, toolArgs);
      }

      // Unknown tool
      return {
        content: [
          {
            type: "text",
            text: `Unknown tool: ${name}. Use pax8_navigate to select a domain first.`,
          },
        ],
        isError: true,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text", text: `Error: ${message}` }],
        isError: true,
      };
    }
  });

  return server;
}

/**
 * Start the server with stdio transport (default)
 *
 * stdio is inherently single-client, so a single shared Server is fine here.
 */
async function startStdioTransport(): Promise<void> {
  const server = createFreshServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Pax8 MCP server running on stdio");
}

/**
 * Start the server with HTTP Streamable transport
 *
 * A fresh Server + StreamableHTTPServerTransport is created for every request.
 * The transport is stateless (no sessionIdGenerator), which lets multiple
 * clients each run `initialize` when the server sits behind the multi-user
 * gateway. A single shared stateful transport only allowed one initialize and
 * returned "-32600 Server already initialized" (and zero tools) to everyone else.
 *
 * In gateway mode, credentials are extracted from request headers on each request.
 */
async function startHttpTransport(): Promise<void> {
  const port = parseInt(process.env.MCP_HTTP_PORT || "8080", 10);
  const host = process.env.MCP_HTTP_HOST || "0.0.0.0";
  const authMode = (process.env.AUTH_MODE as AuthMode) || "env";
  const isGatewayMode = authMode === "gateway";

  const httpServer = createServer(
    (req: IncomingMessage, res: ServerResponse) => {
      const url = new URL(
        req.url || "/",
        `http://${req.headers.host || "localhost"}`
      );

      // Health endpoint - no auth required
      if (url.pathname === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            status: "ok",
            transport: "http",
            authMode: isGatewayMode ? "gateway" : "env",
            timestamp: new Date().toISOString(),
          })
        );
        return;
      }

      // MCP endpoint
      if (url.pathname === "/mcp") {
        // Stateless transport only supports POST (no GET SSE streams)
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

        // In gateway mode, extract credentials from headers
        let clientId: string | undefined;
        let clientSecret: string | undefined;
        if (isGatewayMode) {
          clientId = req.headers["x-pax8-client-id"] as string | undefined;
          clientSecret = req.headers["x-pax8-client-secret"] as
            | string
            | undefined;

          if (!clientId || !clientSecret) {
            console.error(
              "Gateway mode: Missing X-Pax8-Client-ID or X-Pax8-Client-Secret header"
            );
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

        // Build a fresh Server + Transport per request so each client's
        // initialize is independent. No sessionIdGenerator = stateless mode.
        const requestServer = createFreshServer();
        const requestTransport = new StreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
        });

        // Dispose both once the response is done.
        res.on("close", () => {
          void requestTransport.close();
          void requestServer.close();
        });

        // Guard the entire per-request lifecycle: on any failure respond 500
        // and never rethrow, so a single bad request cannot crash the container
        // via the unhandledRejection handler below.
        const handle = async () => {
          try {
            await requestServer.connect(requestTransport);
            await requestTransport.handleRequest(req, res);
          } catch (error) {
            console.error("Error handling MCP request:", error);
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

        // Scope credentials to this request only (AsyncLocalStorage) so
        // concurrent gateway requests for different tenants never share
        // mutable credential state — the prior implementation mutated
        // process.env + a module-level client singleton per request, which
        // let one tenant's in-flight request observe another tenant's
        // credentials under concurrent load.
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

      // 404 for everything else
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error: "Not found",
          endpoints: ["/mcp", "/health"],
        })
      );
    }
  );

  await new Promise<void>((resolve) => {
    httpServer.listen(port, host, () => {
      console.error(
        `Pax8 MCP server listening on http://${host}:${port}/mcp`
      );
      console.error(
        `Health check available at http://${host}:${port}/health`
      );
      console.error(
        `Authentication mode: ${isGatewayMode ? "gateway (header-based)" : "env (environment variables)"}`
      );
      resolve();
    });
  });

  // Graceful shutdown
  const shutdown = async () => {
    console.error("Shutting down Pax8 MCP server...");
    await new Promise<void>((resolve, reject) => {
      httpServer.close((err) => (err ? reject(err) : resolve()));
    });
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

/**
 * Main entry point - selects transport based on MCP_TRANSPORT env var
 */
async function main() {
  const transportType =
    (process.env.MCP_TRANSPORT as TransportType) || "stdio";

  if (transportType === "http") {
    await startHttpTransport();
  } else {
    await startStdioTransport();
  }
}

// Handle unhandled promise rejections
process.on("unhandledRejection", (reason, promise) => {
  console.error("Unhandled Rejection at:", promise, "reason:", reason);
  process.exit(1);
});

// Handle uncaught exceptions
process.on("uncaughtException", (error) => {
  console.error("Uncaught Exception:", error);
  process.exit(1);
});

main().catch(console.error);
