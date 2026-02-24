/**
 * Orders domain tools for Pax8 MCP Server
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { getClient } from "../utils/client.js";

/**
 * Order domain tool definitions
 */
export const orderTools: Tool[] = [
  {
    name: "pax8_orders_list",
    description:
      "List orders in Pax8 with pagination. Optionally filter by company. Returns order details including status, line items, and totals.",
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
        companyId: {
          type: "string",
          description: "Filter by company ID (UUID)",
        },
        sort: {
          type: "string",
          description:
            "Sort field and direction (e.g., 'createdDate,desc')",
        },
      },
    },
  },
  {
    name: "pax8_orders_get",
    description:
      "Get detailed information about a specific order by its ID. Returns full order details including line items, status, and pricing.",
    inputSchema: {
      type: "object",
      properties: {
        orderId: {
          type: "string",
          description: "The unique order ID (UUID)",
        },
      },
      required: ["orderId"],
    },
  },
  {
    name: "pax8_orders_create",
    description:
      "Create a new order in Pax8. Requires a company ID and at least one line item. Each line item needs a product ID, quantity, and billing term.",
    inputSchema: {
      type: "object",
      properties: {
        companyId: {
          type: "string",
          description: "The company ID to create the order for (required)",
        },
        lineItems: {
          type: "array",
          description: "Array of line items for the order (required)",
          items: {
            type: "object",
            properties: {
              productId: {
                type: "string",
                description: "Product ID (UUID)",
              },
              quantity: {
                type: "number",
                description: "Number of seats/licenses",
              },
              billingTerm: {
                type: "string",
                enum: ["Monthly", "Annual", "2-Year", "3-Year", "One-Time", "Trial", "Activation"],
                description: "Billing term for this line item",
              },
              provisioningDetails: {
                type: "object",
                description:
                  "Product-specific provisioning details (use pax8_products_provisioning to discover required fields)",
              },
            },
            required: ["productId", "quantity", "billingTerm"],
          },
        },
      },
      required: ["companyId", "lineItems"],
    },
  },
];

/**
 * Handle order domain tool calls
 */
export async function handleOrderTool(
  name: string,
  args: Record<string, unknown>
): Promise<{ content: { type: "text"; text: string }[]; isError?: boolean }> {
  const client = getClient();

  switch (name) {
    case "pax8_orders_list": {
      const params: Record<string, string> = {};
      const { page, size, companyId, sort } = args as {
        page?: number;
        size?: number;
        companyId?: string;
        sort?: string;
      };
      if (page !== undefined) params.page = String(page);
      if (size !== undefined) params.size = String(size);
      if (companyId) params.companyId = companyId;
      if (sort) params.sort = sort;

      const response = await client.get("orders", params);
      return {
        content: [{ type: "text", text: JSON.stringify(response, null, 2) }],
      };
    }

    case "pax8_orders_get": {
      const { orderId } = args as { orderId: string };
      const order = await client.get(`orders/${orderId}`);
      return {
        content: [{ type: "text", text: JSON.stringify(order, null, 2) }],
      };
    }

    case "pax8_orders_create": {
      const { companyId, lineItems } = args as {
        companyId: string;
        lineItems: Array<{
          productId: string;
          quantity: number;
          billingTerm: string;
          provisioningDetails?: Record<string, unknown>;
        }>;
      };

      const body = {
        companyId,
        lineItems: lineItems.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          billingTerm: item.billingTerm,
          ...(item.provisioningDetails && {
            provisioningDetails: item.provisioningDetails,
          }),
        })),
      };

      const order = await client.post("orders", body);
      return {
        content: [{ type: "text", text: JSON.stringify(order, null, 2) }],
      };
    }

    default:
      return {
        content: [{ type: "text", text: `Unknown order tool: ${name}` }],
        isError: true,
      };
  }
}
