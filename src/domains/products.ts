/**
 * Products domain tools for Pax8 MCP Server.
 *
 * Catalog search uses the Partner `search` query (name, vendor, SKU, id).
 * Pricing is company-specific when companyId is supplied and is reshaped
 * into buy-rate rows (partner cost vs suggested retail).
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { getClient } from "../utils/client.js";
import { assignParam, pageParams } from "../utils/paging.js";
import { withBuyRates } from "../utils/pricing.js";

const BILLING_TERMS = [
  "Monthly",
  "Annual",
  "2-Year",
  "3-Year",
  "One-Time",
  "Trial",
  "Activation",
] as const;

export const productTools: Tool[] = [
  {
    name: "pax8_products_list",
    description:
      "List Pax8 catalog products. Filter with search (name, vendor, SKU, or id) and vendorName. Returns the API page envelope.",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "number", description: "Page number (0-indexed, default 0)" },
        size: { type: "number", description: "Page size (default 50, max 200)" },
        search: {
          type: "string",
          description: "Search name, vendor, SKU, and id. `name` is accepted as an alias.",
        },
        name: {
          type: "string",
          description: "Alias of search, kept for older callers.",
        },
        vendorName: { type: "string", description: "Exact vendor name, e.g. Microsoft" },
        sort: {
          type: "string",
          description: "name or vendor, with optional direction. Example: name,asc",
        },
      },
    },
  },
  {
    name: "pax8_products_lookup",
    description:
      "Look up catalog products by a search string (name, vendor, SKU, or id), optionally narrowed to one vendor. Prefer this over paging the full catalog.",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string", description: "Name, vendor, SKU, or product id" },
        vendorName: { type: "string" },
        page: { type: "number" },
        size: { type: "number" },
      },
      required: ["search"],
    },
  },
  {
    name: "pax8_products_get",
    description: "Get one product by UUID, including SKU, vendorSku, and requiresCommitment.",
    inputSchema: {
      type: "object",
      properties: {
        productId: { type: "string", description: "Product UUID" },
      },
      required: ["productId"],
    },
  },
  {
    name: "pax8_products_pricing",
    description:
      "Get live pricing for a product. Pass companyId for that customer's rates. The result includes the raw Pax8 payload plus buyRates: partnerBuyRate, suggestedRetailPrice, and margin for each quantity band. Pass quantity to flag the matching band.",
    inputSchema: {
      type: "object",
      properties: {
        productId: { type: "string" },
        companyId: {
          type: "string",
          description: "Company UUID. Omit for the partner default rate card.",
        },
        quantity: {
          type: "number",
          description: "Seat count used to mark the matching rate band",
        },
      },
      required: ["productId"],
    },
  },
  {
    name: "pax8_products_buy_rates",
    description:
      "Buy-rate view of product pricing for margin checks. Requires companyId so the rate card is the one Pax8 will bill for that customer. Returns partnerBuyRate, suggestedRetailPrice, margin, and the band that matches quantity when provided.",
    inputSchema: {
      type: "object",
      properties: {
        productId: { type: "string" },
        companyId: { type: "string" },
        quantity: { type: "number" },
        billingTerm: { type: "string", enum: [...BILLING_TERMS] },
      },
      required: ["productId", "companyId"],
    },
  },
  {
    name: "pax8_products_provisioning",
    description:
      "Get provisioning fields required to order a product (GET /products/{id}/provision-details). Each field has a key, valueType, and possibleValues.",
    inputSchema: {
      type: "object",
      properties: {
        productId: { type: "string" },
      },
      required: ["productId"],
    },
  },
  {
    name: "pax8_products_dependencies",
    description:
      "Get commitment and product dependencies for a product. Use commitmentDependencies to pick commitmentTermId when requiresCommitment is true. The commitment term must be at least as long as the billing term.",
    inputSchema: {
      type: "object",
      properties: {
        productId: { type: "string" },
      },
      required: ["productId"],
    },
  },
];

export async function handleProductTool(
  name: string,
  args: Record<string, unknown>
): Promise<{ content: { type: "text"; text: string }[]; isError?: boolean }> {
  const client = getClient();

  switch (name) {
    case "pax8_products_list":
    case "pax8_products_lookup": {
      const { page, size, search, name: nameFilter, vendorName, sort } = args as {
        page?: number;
        size?: number;
        search?: string;
        name?: string;
        vendorName?: string;
        sort?: string;
      };
      const params = pageParams(page, size);
      assignParam(params, "search", search || nameFilter);
      assignParam(params, "vendorName", vendorName);
      assignParam(params, "sort", sort);
      return json(await client.get("products", params));
    }

    case "pax8_products_get": {
      const { productId } = args as { productId: string };
      return json(await client.get(`products/${productId}`));
    }

    case "pax8_products_pricing":
    case "pax8_products_buy_rates": {
      const { productId, companyId, quantity, billingTerm } = args as {
        productId: string;
        companyId?: string;
        quantity?: number;
        billingTerm?: string;
      };
      const params: Record<string, string> = {};
      assignParam(params, "companyId", companyId);
      const pricing = await client.get(`products/${productId}/pricing`, params);
      const shaped = withBuyRates(pricing, quantity);
      if (
        name === "pax8_products_buy_rates" &&
        billingTerm &&
        shaped &&
        typeof shaped === "object" &&
        Array.isArray((shaped as { buyRates?: unknown }).buyRates)
      ) {
        const all = (shaped as { buyRates: Array<{ billingTerm?: string }> }).buyRates;
        return json({
          ...(shaped as Record<string, unknown>),
          buyRates: all.filter((row) => row.billingTerm === billingTerm),
        });
      }
      return json(shaped);
    }

    case "pax8_products_provisioning": {
      const { productId } = args as { productId: string };
      return json(await client.get(`products/${productId}/provision-details`));
    }

    case "pax8_products_dependencies": {
      const { productId } = args as { productId: string };
      return json(await client.get(`products/${productId}/dependencies`));
    }

    default:
      return {
        content: [{ type: "text", text: `Unknown product tool: ${name}` }],
        isError: true,
      };
  }
}

function json(data: unknown): { content: { type: "text"; text: string }[] } {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}
