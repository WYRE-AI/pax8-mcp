/**
 * Orders domain tools for Pax8 MCP Server
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { getClient } from "../utils/client.js";
import { assignParam, pageParams } from "../utils/paging.js";

/**
 * Order domain tool definitions
 */
export const orderTools: Tool[] = [
  {
    name: "pax8_orders_list",
    description:
      "List orders for a company or the whole partner (GET /orders). Scheduled future-dated orders are not returned by this Pax8 endpoint.",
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
      "Create an order. Commits real billing unless isMock=true. Requires confirm=true to actually persist the order (not required when isMock=true, since that only validates). Set isMock=true to run Pax8 validation without writing the order. Each line item needs productId, quantity, billingTerm, and lineItemNumber (assigned from the array index when omitted). When the product requiresCommitment, pass commitmentTermId from pax8_products_dependencies. provisioningDetails is an array of {key, values}; a plain object is converted.",
    inputSchema: {
      type: "object",
      properties: {
        companyId: {
          type: "string",
          description: "The company ID to create the order for (required)",
        },
        isMock: {
          type: "boolean",
          description:
            "When true, Pax8 validates the order and does not persist it (isMock query).",
        },
        confirm: {
          type: "boolean",
          description:
            "Must be true to persist the order. Not required when isMock=true. Refuses to create otherwise.",
        },
        lineItems: {
          type: "array",
          description: "Line items for the order",
          items: {
            type: "object",
            properties: {
              productId: { type: "string", description: "Product UUID" },
              quantity: { type: "number", description: "Whole number of seats" },
              billingTerm: {
                type: "string",
                enum: ["Monthly", "Annual", "2-Year", "3-Year", "One-Time", "Trial", "Activation"],
              },
              lineItemNumber: {
                type: "number",
                description: "Reference number inside this order. Defaults to the 1-based index.",
              },
              commitmentTermId: { type: "string" },
              provisionStartDate: { type: "string" },
              parentSubscriptionId: { type: "string" },
              parentLineItemNumber: { type: "number" },
              provisioningDetails: {
                description:
                  "Array of {key, values[]} from pax8_products_provisioning, or a {key: value} object.",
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
      const { page, size, companyId } = args as {
        page?: number;
        size?: number;
        companyId?: string;
      };
      const params = pageParams(page, size);
      assignParam(params, "companyId", companyId);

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
      const { companyId, lineItems, isMock, confirm } = args as {
        companyId: string;
        isMock?: boolean;
        confirm?: boolean;
        lineItems: Array<{
          productId: string;
          quantity: number;
          billingTerm: string;
          lineItemNumber?: number;
          commitmentTermId?: string;
          provisionStartDate?: string;
          parentSubscriptionId?: string;
          parentLineItemNumber?: number;
          provisioningDetails?: unknown;
        }>;
      };

      if (isMock !== true && confirm !== true) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                error: {
                  code: "validation",
                  message:
                    "Refusing to create. This commits real billing. Pass confirm=true after the user explicitly asked to place this order, or isMock=true to validate only.",
                },
              }),
            },
          ],
          isError: true,
        };
      }

      const body = {
        companyId,
        lineItems: lineItems.map((item, index) => ({
          productId: item.productId,
          quantity: item.quantity,
          billingTerm: item.billingTerm,
          lineItemNumber: item.lineItemNumber ?? index + 1,
          ...(item.commitmentTermId ? { commitmentTermId: item.commitmentTermId } : {}),
          ...(item.provisionStartDate ? { provisionStartDate: item.provisionStartDate } : {}),
          ...(item.parentSubscriptionId
            ? { parentSubscriptionId: item.parentSubscriptionId }
            : {}),
          ...(item.parentLineItemNumber !== undefined
            ? { parentLineItemNumber: item.parentLineItemNumber }
            : {}),
          ...(item.provisioningDetails !== undefined
            ? { provisioningDetails: normalizeProvisioning(item.provisioningDetails) }
            : {}),
        })),
      };

      const params: Record<string, string> = {};
      if (isMock === true) params.isMock = "true";
      const order = await client.post("orders", body, params);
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

export function normalizeProvisioning(value: unknown): unknown {
  if (Array.isArray(value) || value === null || typeof value !== "object") return value;
  return Object.entries(value as Record<string, unknown>).map(([key, raw]) => ({
    key,
    values: Array.isArray(raw) ? raw.map(String) : [String(raw)],
  }));
}
