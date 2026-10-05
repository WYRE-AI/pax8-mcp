/**
 * Full tool catalog.
 *
 * Every tool is listed on tools/list. Remote clients (Conduit, claude.ai,
 * mcp-remote) do not reliably apply tools/list_changed, so hiding tools
 * behind pax8_navigate left sessions with an empty grant intersection.
 *
 * Conduit's advertised Pax8 grant uses hyphenated names. Those names are
 * registered as aliases of the canonical pax8_* tools.
 */
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { companyTools } from "./domains/companies.js";
import { invoiceTools } from "./domains/invoices.js";
import { orderTools } from "./domains/orders.js";
import { productTools } from "./domains/products.js";
import { quoteTools } from "./domains/quotes.js";
import { subscriptionTools } from "./domains/subscriptions.js";

export const CONDUIT_GRANT_ALIASES: Record<string, string> = {
  "pax8-list-products": "pax8_products_list",
  "pax8-lookup-product": "pax8_products_lookup",
  "pax8-get-product-by-uuid": "pax8_products_get",
  "pax8-list-subscriptions": "pax8_subscriptions_list",
  "pax8-list-companies": "pax8_companies_list",
  "pax8-list-orders": "pax8_orders_list",
  "pax8-list-invoices": "pax8_invoices_list",
};

const DOMAINS = [
  "companies",
  "products",
  "subscriptions",
  "orders",
  "invoices",
  "quotes",
] as const;

export type Domain = (typeof DOMAINS)[number];

export const navigateTool: Tool = {
  name: "pax8_navigate",
  description:
    "Describe the tools in one Pax8 domain. Every tool is already listed; this does not hide or reveal tools. Domains: companies, products, subscriptions, orders, invoices, quotes.",
  inputSchema: {
    type: "object",
    properties: {
      domain: {
        type: "string",
        enum: [...DOMAINS],
      },
    },
    required: ["domain"],
  },
};

export const backTool: Tool = {
  name: "pax8_back",
  description:
    "No-op kept for older prompts. All Pax8 tools stay listed; call the tool you need directly.",
  inputSchema: {
    type: "object",
    properties: {},
  },
};

export function canonicalTools(): Tool[] {
  return [
    navigateTool,
    backTool,
    ...companyTools,
    ...productTools,
    ...subscriptionTools,
    ...orderTools,
    ...invoiceTools,
    ...quoteTools,
  ];
}

export function grantAliasTools(canonical: Tool[] = canonicalTools()): Tool[] {
  return Object.entries(CONDUIT_GRANT_ALIASES).map(([alias, target]) => {
    const tool = canonical.find((entry) => entry.name === target);
    if (!tool) {
      throw new Error(`Conduit grant alias ${alias} targets missing tool ${target}`);
    }
    const { _meta: _ignored, ...rest } = tool;
    return {
      ...rest,
      name: alias,
      description: `${tool.description} Conduit grant alias of ${target}.`,
    };
  });
}

export function allTools(): Tool[] {
  const canonical = canonicalTools();
  return [...canonical, ...grantAliasTools(canonical)];
}

export function resolveToolName(name: string): string {
  return CONDUIT_GRANT_ALIASES[name] ?? name;
}

export function domainToolNames(domain: string): string[] {
  const prefix = `pax8_${domain}_`;
  return canonicalTools()
    .filter((tool) => tool.name.startsWith(prefix))
    .map((tool) => tool.name);
}
