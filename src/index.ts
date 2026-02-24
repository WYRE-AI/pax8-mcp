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
import { randomUUID } from "node:crypto";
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
import { resetClient } from "./utils/client.js";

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
    "Subscription lifecycle - list, get, update subscriptions and view usage summaries",
  orders:
    "Order management - list, get, and create orders with line items",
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
 * Create the MCP server
 */
const server = new Server(
  {
    name: "pax8-mcp",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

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

/**
 * Start the server with stdio transport (default)
 */
async function startStdioTransport(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Pax8 MCP server running on stdio");
}

/**
 * Start the server with HTTP Streamable transport
 * In gateway mode, credentials are extracted from request headers on each request
 */
async function startHttpTransport(): Promise<void> {
  const port = parseInt(process.env.MCP_HTTP_PORT || "8080", 10);
  const host = process.env.MCP_HTTP_HOST || "0.0.0.0";
  const authMode = (process.env.AUTH_MODE as AuthMode) || "env";
  const isGatewayMode = authMode === "gateway";

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
    enableJsonResponse: true,
  });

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
        // In gateway mode, extract credentials from headers
        if (isGatewayMode) {
          const clientId = req.headers["x-pax8-client-id"] as
            | string
            | undefined;
          const clientSecret = req.headers["x-pax8-client-secret"] as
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

          // Reset client so next getClient() picks up the new credentials
          resetClient();
          process.env.PAX8_CLIENT_ID = clientId;
          process.env.PAX8_CLIENT_SECRET = clientSecret;
        }

        transport.handleRequest(req, res);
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

  await server.connect(transport);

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
    await server.close();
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
