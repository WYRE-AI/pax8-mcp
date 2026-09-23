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
      "WRITE tool. Creates a new product purchase via POST https://api.pax8.com/v1/orders. Use this when the company does not already subscribe to the product. To buy one more seat of an existing subscription, use pax8_subscriptions_update with increaseBy and confirm=true instead — Pax8 quantity changes are a subscription update, not an order line that references the old subscription. confirm must be boolean true or nothing is purchased. Set isMock=true to run Pax8 validation only (query isMock=true); the order is not stored and confirm is not required. Each line item needs productId, a positive whole-number quantity, and billingTerm. lineItemNumber defaults to the 1-based index. Scheduled or future-dated orders are not supported by Pax8. When the product requires a commitment, pass commitmentTermId. provisioningDetails may be an array of {key, values} or a {key: value} object.",
    inputSchema: {
      type: "object",
      properties: {
        companyId: {
          type: "string",
          description: "The company ID to create the order for (required)",
        },
        confirm: {
          type: "boolean",
          description:
            "Must be true to purchase. Refused when omitted or false, unless isMock is true.",
        },
        isMock: {
          type: "boolean",
          description:
            "When true, Pax8 validates the order and does not persist it (isMock query). confirm is not required.",
        },
        lineItems: {
          type: "array",
          description: "Array of line items for the order (required, at least one)",
          items: {
            type: "object",
            properties: {
              productId: {
                type: "string",
                description: "Product ID (UUID)",
              },
              quantity: {
                type: "number",
                description: "Positive whole number of seats/licenses",
              },
              billingTerm: {
                type: "string",
                enum: ["Monthly", "Annual", "2-Year", "3-Year", "One-Time", "Trial", "Activation"],
                description: "Billing term for this line item",
              },
              lineItemNumber: {
                type: "number",
                description:
                  "Reference number inside this order. Defaults to the 1-based index. Required by Pax8.",
              },
              commitmentTermId: {
                type: "string",
                description:
                  "Required when the product requiresCommitment. Pick a term at least as long as billingTerm.",
              },
              provisionStartDate: {
                type: "string",
                description: "Provision start (ISO 8601). Future-dated orders are not supported by Pax8.",
              },
              parentSubscriptionId: {
                type: "string",
                description: "Subscription this line depends on, when the product has a parent.",
              },
              parentLineItemNumber: {
                type: "number",
                description: "Parent line item number in this same order.",
              },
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
      const planned = planOrderCreate(args);
      if (!planned.ok) return toolError(planned.message);

      const params: Record<string, string> = {};
      if (planned.order.isMock) params.isMock = "true";
      const order = await client.post("orders", planned.order.body, params);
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

const ORDER_BILLING_TERMS = new Set([
  "Monthly",
  "Annual",
  "2-Year",
  "3-Year",
  "One-Time",
  "Trial",
  "Activation",
]);

function toolError(message: string): {
  content: { type: "text"; text: string }[];
  isError: true;
} {
  return {
    content: [{ type: "text", text: `Error: ${message}` }],
    isError: true,
  };
}

function isWholeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value);
}

/**
 * Pax8 provisioningDetails is an array of {key, values[]}. Callers may pass
 * that shape or a flat {key: value} object.
 */
export function normalizeProvisioning(value: unknown): unknown {
  if (Array.isArray(value) || value === null || typeof value !== "object") {
    return value;
  }
  return Object.entries(value as Record<string, unknown>).map(([key, raw]) => ({
    key,
    values: Array.isArray(raw) ? raw.map(String) : [String(raw)],
  }));
}

export interface PlannedOrder {
  body: {
    companyId: string;
    lineItems: Array<Record<string, unknown>>;
  };
  isMock: boolean;
}

/**
 * Validate an order write before any Pax8 call.
 * isMock=true is validation-only and does not require confirm.
 */
export function planOrderCreate(
  args: Record<string, unknown>
): { ok: true; order: PlannedOrder } | { ok: false; message: string } {
  const isMock = args.isMock === true;
  if (!isMock && args.confirm !== true) {
    return {
      ok: false,
      message:
        "Refusing to create an order. pax8_orders_create is a write tool and purchases products. Pass confirm=true only after the user explicitly asked to place this order. Pass isMock=true to validate without purchasing. To add seats to an existing subscription, use pax8_subscriptions_update with increaseBy instead.",
    };
  }

  const companyId = args.companyId;
  if (typeof companyId !== "string" || companyId.trim() === "") {
    return { ok: false, message: "companyId is required." };
  }
  if (!Array.isArray(args.lineItems) || args.lineItems.length === 0) {
    return { ok: false, message: "lineItems must contain at least one item." };
  }

  const lineItems: Array<Record<string, unknown>> = [];
  for (let index = 0; index < args.lineItems.length; index++) {
    const item = args.lineItems[index];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, message: `lineItems[${index}] must be an object.` };
    }
    const row = item as Record<string, unknown>;
    if (typeof row.productId !== "string" || row.productId.trim() === "") {
      return { ok: false, message: `lineItems[${index}].productId is required.` };
    }
    if (!isWholeNumber(row.quantity) || row.quantity < 1) {
      return {
        ok: false,
        message: `lineItems[${index}].quantity must be a positive whole number.`,
      };
    }
    if (typeof row.billingTerm !== "string" || !ORDER_BILLING_TERMS.has(row.billingTerm)) {
      return {
        ok: false,
        message: `lineItems[${index}].billingTerm must be one of Monthly, Annual, 2-Year, 3-Year, One-Time, Trial, Activation.`,
      };
    }

    const lineItemNumber =
      row.lineItemNumber === undefined ? index + 1 : row.lineItemNumber;
    if (!isWholeNumber(lineItemNumber) || lineItemNumber < 1) {
      return {
        ok: false,
        message: `lineItems[${index}].lineItemNumber must be a positive whole number.`,
      };
    }

    const built: Record<string, unknown> = {
      productId: row.productId,
      quantity: row.quantity,
      billingTerm: row.billingTerm,
      lineItemNumber,
    };

    if (row.commitmentTermId !== undefined) {
      if (typeof row.commitmentTermId !== "string" || row.commitmentTermId.trim() === "") {
        return {
          ok: false,
          message: `lineItems[${index}].commitmentTermId must be a string.`,
        };
      }
      built.commitmentTermId = row.commitmentTermId;
    }
    if (row.provisionStartDate !== undefined) {
      if (typeof row.provisionStartDate !== "string" || row.provisionStartDate.trim() === "") {
        return {
          ok: false,
          message: `lineItems[${index}].provisionStartDate must be an ISO 8601 string.`,
        };
      }
      built.provisionStartDate = row.provisionStartDate;
    }
    if (row.parentSubscriptionId !== undefined) {
      if (
        typeof row.parentSubscriptionId !== "string" ||
        row.parentSubscriptionId.trim() === ""
      ) {
        return {
          ok: false,
          message: `lineItems[${index}].parentSubscriptionId must be a string.`,
        };
      }
      built.parentSubscriptionId = row.parentSubscriptionId;
    }
    if (row.parentLineItemNumber !== undefined) {
      if (!isWholeNumber(row.parentLineItemNumber) || row.parentLineItemNumber < 1) {
        return {
          ok: false,
          message: `lineItems[${index}].parentLineItemNumber must be a positive whole number.`,
        };
      }
      built.parentLineItemNumber = row.parentLineItemNumber;
    }
    if (row.provisioningDetails !== undefined) {
      built.provisioningDetails = normalizeProvisioning(row.provisioningDetails);
    }

    lineItems.push(built);
  }

  return {
    ok: true,
    order: {
      isMock,
      body: { companyId, lineItems },
    },
  };
}
