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
      "WRITE tool. Creates a new product purchase via POST /v1/orders. Use this when the company does not already subscribe to the product. To buy one more seat of an existing subscription, use pax8_subscriptions_update with increaseBy and confirm=true instead; Pax8 quantity changes are a subscription update, not an order line that references the old subscription. Commits real billing unless isMock=true. Requires confirm=true to actually persist the order (not required when isMock=true, since that only validates). Set isMock=true to run Pax8 validation without writing the order. Each line item needs productId, quantity, billingTerm, and lineItemNumber (assigned from the array index when omitted). When the product requiresCommitment, pass commitmentTermId from pax8_products_dependencies. provisioningDetails is an array of {key, values}; a plain object is converted.",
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
      const planned = planOrderCreate(args);
      if (!planned.ok) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                error: { code: "validation", message: planned.message },
              }),
            },
          ],
          isError: true,
        };
      }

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

export function normalizeProvisioning(value: unknown): unknown {
  if (Array.isArray(value) || value === null || typeof value !== "object") return value;
  return Object.entries(value as Record<string, unknown>).map(([key, raw]) => ({
    key,
    values: Array.isArray(raw) ? raw.map(String) : [String(raw)],
  }));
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

function isWholeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value);
}

/**
 * An order create that passed validation before any Pax8 call: `confirm`
 * was boolean true unless `isMock` was true, and every line item had a
 * product id, a positive whole-number quantity, and a supported billing
 * term.
 *
 * `body` is the JSON sent to `POST /v1/orders` (`companyId` and the
 * validated `lineItems`, with `lineItemNumber` filled in). `isMock` is true
 * when the caller asked for validation only, in which case the request adds
 * `?isMock=true` and Pax8 does not store the order.
 */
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

    for (const key of ["commitmentTermId", "provisionStartDate", "parentSubscriptionId"]) {
      if (row[key] !== undefined) {
        if (typeof row[key] !== "string" || (row[key] as string).trim() === "") {
          return { ok: false, message: `lineItems[${index}].${key} must be a string.` };
        }
        built[key] = row[key];
      }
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
