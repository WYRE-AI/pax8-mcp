/**
 * Products domain tools for Pax8 MCP Server
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { getClient } from "../utils/client.js";

/**
 * Product domain tool definitions
 */
export const productTools: Tool[] = [
  {
    name: "pax8_products_list",
    description:
      "List products in the Pax8 catalog with pagination. Optionally filter by vendor or product name. Returns product details including name, vendor, and status.",
    inputSchema: {
      type: "object",
      properties: {
        page: {
          type: "number",
          description: "Page number (0-indexed, default: 0)",
        },
        size: {
          type: "number",
          description: "Number of items per page (default: 50, max: 200)",
        },
        vendorName: {
          type: "string",
          description: "Filter by vendor name (e.g., 'Microsoft')",
        },
        name: {
          type: "string",
          description: "Filter by product name (partial match)",
        },
        sort: {
          type: "string",
          description:
            "Sort field and direction (e.g., 'name,asc' or 'vendorName,desc')",
        },
      },
    },
  },
  {
    name: "pax8_products_get",
    description:
      "Get detailed information about a specific product by its ID. Returns full product details including vendor, name, and available billing terms.",
    inputSchema: {
      type: "object",
      properties: {
        productId: {
          type: "string",
          description: "The unique product ID (UUID)",
        },
      },
      required: ["productId"],
    },
  },
  {
    name: "pax8_products_pricing",
    description:
      "Get pricing information for a specific product. Returns available pricing tiers, billing terms, and rates.",
    inputSchema: {
      type: "object",
      properties: {
        productId: {
          type: "string",
          description: "The product ID to get pricing for (required)",
        },
      },
      required: ["productId"],
    },
  },
  {
    name: "pax8_products_provisioning",
    description:
      "Get provisioning details for a specific product. Returns required provisioning fields and dependencies.",
    inputSchema: {
      type: "object",
      properties: {
        productId: {
          type: "string",
          description:
            "The product ID to get provisioning details for (required)",
        },
      },
      required: ["productId"],
    },
  },
];

/**
 * Handle product domain tool calls
 */
export async function handleProductTool(
  name: string,
  args: Record<string, unknown>
): Promise<{ content: { type: "text"; text: string }[]; isError?: boolean }> {
  const client = getClient();

  switch (name) {
    case "pax8_products_list": {
      const params: Record<string, string> = {};
      const { page, size, vendorName, name: nameFilter, sort } = args as {
        page?: number;
        size?: number;
        vendorName?: string;
        name?: string;
        sort?: string;
      };
      if (page !== undefined) params.page = String(page);
      if (size !== undefined) params.size = String(size);
      if (vendorName) params.vendorName = vendorName;
      if (nameFilter) params.name = nameFilter;
      if (sort) params.sort = sort;

      const response = await client.get("products", params);
      return {
        content: [{ type: "text", text: JSON.stringify(response, null, 2) }],
      };
    }

    case "pax8_products_get": {
      const { productId } = args as { productId: string };
      const product = await client.get(`products/${productId}`);
      return {
        content: [{ type: "text", text: JSON.stringify(product, null, 2) }],
      };
    }

    case "pax8_products_pricing": {
      const { productId } = args as { productId: string };
      const pricing = await client.get(`products/${productId}/pricing`);
      return {
        content: [{ type: "text", text: JSON.stringify(pricing, null, 2) }],
      };
    }

    case "pax8_products_provisioning": {
      const { productId } = args as { productId: string };
      const provisioning = await client.get(
        `products/${productId}/provisioning-details`
      );
      return {
        content: [
          { type: "text", text: JSON.stringify(provisioning, null, 2) },
        ],
      };
    }

    default:
      return {
        content: [{ type: "text", text: `Unknown product tool: ${name}` }],
        isError: true,
      };
  }
}
