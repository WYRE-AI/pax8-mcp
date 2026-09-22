/**
 * Subscriptions domain tools for Pax8 MCP Server
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { buildSubscriptionCard, SUBSCRIPTION_CARD_META } from "../card.builder.js";
import { getClient } from "../utils/client.js";
import { assignParam, pageParams } from "../utils/paging.js";

/**
 * Subscription domain tool definitions
 */
export const subscriptionTools: Tool[] = [
  {
    name: "pax8_subscriptions_list",
    description:
      "List subscriptions in Pax8 with pagination. Optionally filter by company, status, or product. Returns subscription details including quantity, billing term, and status.",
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
        productId: {
          type: "string",
          description: "Filter by product ID (UUID)",
        },
        status: {
          type: "string",
          enum: [
            "Active",
            "Cancelled",
            "PendingManual",
            "PendingAutomated",
            "PendingCancel",
            "WaitingForDetails",
            "Trial",
            "Converted",
            "PendingActivation",
            "Activated",
          ],
          description:
            "Filter by subscription status. PendingAutomatic is accepted and sent as PendingAutomated.",
        },
        billingTerm: {
          type: "string",
          enum: ["Monthly", "Annual", "2-Year", "3-Year", "One-Time", "Trial", "Activation"],
          description: "Filter by billing term",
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
    name: "pax8_subscriptions_get",
    description:
      "Get detailed information about a specific subscription by its ID. Returns full subscription details including product, company, quantity, billing term, and pricing.",
    _meta: SUBSCRIPTION_CARD_META,
    inputSchema: {
      type: "object",
      properties: {
        subscriptionId: {
          type: "string",
          description: "The unique subscription ID (UUID)",
        },
      },
      required: ["subscriptionId"],
    },
  },
  {
    name: "pax8_subscriptions_update",
    description:
      "Update a subscription (quantity, billing term, price, or start date). At least one of those fields is required by Pax8. Future-dated subscriptions are not supported.",
    inputSchema: {
      type: "object",
      properties: {
        subscriptionId: {
          type: "string",
          description: "The subscription ID to update (required)",
        },
        quantity: {
          type: "number",
          description: "New seat/license quantity",
        },
        billingTerm: {
          type: "string",
          enum: ["Monthly", "Annual", "2-Year", "3-Year", "One-Time", "Trial", "Activation"],
          description: "New billing term",
        },
        startDate: {
          type: "string",
          description:
            "New start date for the subscription change (ISO 8601 format)",
        },
        price: {
          type: "number",
          description: "New unit price",
        },
      },
      required: ["subscriptionId"],
    },
  },
  {
    name: "pax8_subscriptions_usage",
    description:
      "Get usage summary for a specific subscription. Returns consumption/usage data for usage-based subscriptions.",
    inputSchema: {
      type: "object",
      properties: {
        subscriptionId: {
          type: "string",
          description:
            "The subscription ID to get usage for (required)",
        },
        page: { type: "number", description: "Page number (0-indexed)" },
        size: { type: "number", description: "Page size (default 50, max 200)" },
      },
      required: ["subscriptionId"],
    },
  },
  {
    name: "pax8_subscriptions_history",
    description:
      "List every record in a subscription lineage, newest first (GET /subscriptions/{id}/history). Pass the original subscription id returned by list or get. Use this when quantity, price, or term changed and the current record is not enough.",
    inputSchema: {
      type: "object",
      properties: {
        subscriptionId: {
          type: "string",
          description: "Original subscription id for the lineage",
        },
      },
      required: ["subscriptionId"],
    },
  },
  {
    name: "pax8_subscriptions_cancel",
    description:
      "Cancel a subscription (DELETE /subscriptions/{id}). Requires confirm=true. This stops billing for that subscription at Pax8; it does not remove the customer from the vendor portal by itself.",
    inputSchema: {
      type: "object",
      properties: {
        subscriptionId: { type: "string" },
        confirm: {
          type: "boolean",
          description: "Must be true. Refuses to cancel otherwise.",
        },
      },
      required: ["subscriptionId", "confirm"],
    },
  },
  {
    name: "pax8_subscriptions_usage_lines",
    description:
      "List usage lines for one usage summary on one calendar day (GET /usage-summaries/{id}/usage-lines). usageDate is a single day, not a range. Includes quantity, currentCharges, partnerTotal, and currentProfit.",
    inputSchema: {
      type: "object",
      properties: {
        usageSummaryId: { type: "string" },
        usageDate: { type: "string", description: "yyyy-MM-dd" },
        productId: { type: "string" },
        page: { type: "number" },
        size: { type: "number" },
      },
      required: ["usageSummaryId", "usageDate"],
    },
  },
];

/**
 * Handle subscription domain tool calls
 */
export async function handleSubscriptionTool(
  name: string,
  args: Record<string, unknown>
): Promise<{ content: { type: "text"; text: string }[]; isError?: boolean }> {
  const client = getClient();

  switch (name) {
    case "pax8_subscriptions_list": {
      const params = pageParams(
        (args as { page?: number }).page,
        (args as { size?: number }).size
      );
      const { companyId, productId, status, billingTerm, sort } = args as {
        companyId?: string;
        productId?: string;
        status?: string;
        billingTerm?: string;
        sort?: string;
      };
      assignParam(params, "companyId", companyId);
      assignParam(params, "productId", productId);
      assignParam(
        params,
        "status",
        status === "PendingAutomatic" ? "PendingAutomated" : status
      );
      assignParam(params, "billingTerm", billingTerm);
      assignParam(params, "sort", sort);

      const response = await client.get("subscriptions", params);
      return {
        content: [{ type: "text", text: JSON.stringify(response, null, 2) }],
      };
    }

    case "pax8_subscriptions_get": {
      const { subscriptionId } = args as { subscriptionId: string };
      const subscription = await client.get(
        `subscriptions/${subscriptionId}`
      );

      // MCP Apps: attach the normalized card payload the ui:// subscription
      // card renders from. Best-effort — any failure just means no UI
      // surface; the model-visible JSON is otherwise unchanged.
      let payload: unknown = subscription;
      if (subscription && typeof subscription === "object") {
        try {
          const withCard = { ...(subscription as Record<string, unknown>) };
          const card = await buildSubscriptionCard(withCard, client);
          if (card) {
            withCard._card = card;
            payload = withCard;
          }
        } catch {
          // Card building never fails the tool result.
        }
      }

      return {
        content: [
          { type: "text", text: JSON.stringify(payload, null, 2) },
        ],
      };
    }

    case "pax8_subscriptions_update": {
      const { subscriptionId, ...updateData } = args as {
        subscriptionId: string;
        quantity?: number;
        billingTerm?: string;
        startDate?: string;
        price?: number;
      };

      const body: Record<string, unknown> = {};
      if (updateData.quantity !== undefined) body.quantity = updateData.quantity;
      if (updateData.billingTerm) body.billingTerm = updateData.billingTerm;
      if (updateData.startDate) body.startDate = updateData.startDate;
      if (updateData.price !== undefined) body.price = updateData.price;

      const subscription = await client.put(
        `subscriptions/${subscriptionId}`,
        body
      );
      return {
        content: [
          { type: "text", text: JSON.stringify(subscription, null, 2) },
        ],
      };
    }

    case "pax8_subscriptions_usage": {
      const { subscriptionId, page, size } = args as {
        subscriptionId: string;
        page?: number;
        size?: number;
      };
      const usage = await client.get(
        `subscriptions/${subscriptionId}/usage-summaries`,
        pageParams(page, size)
      );
      return {
        content: [{ type: "text", text: JSON.stringify(usage, null, 2) }],
      };
    }

    case "pax8_subscriptions_history": {
      const { subscriptionId } = args as { subscriptionId: string };
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              await client.get(`subscriptions/${subscriptionId}/history`),
              null,
              2
            ),
          },
        ],
      };
    }

    case "pax8_subscriptions_cancel": {
      const { subscriptionId, confirm } = args as {
        subscriptionId: string;
        confirm?: boolean;
      };
      if (confirm !== true) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                error: {
                  code: "validation",
                  message:
                    "Refusing to cancel. Pass confirm=true after the user explicitly asked to cancel this subscription.",
                },
              }),
            },
          ],
          isError: true,
        };
      }
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              await client.delete(`subscriptions/${subscriptionId}`),
              null,
              2
            ),
          },
        ],
      };
    }

    case "pax8_subscriptions_usage_lines": {
      const { usageSummaryId, usageDate, productId, page, size } = args as {
        usageSummaryId: string;
        usageDate: string;
        productId?: string;
        page?: number;
        size?: number;
      };
      const params = pageParams(page, size);
      assignParam(params, "usageDate", usageDate);
      assignParam(params, "productId", productId);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              await client.get(
                `usage-summaries/${usageSummaryId}/usage-lines`,
                params
              ),
              null,
              2
            ),
          },
        ],
      };
    }

    default:
      return {
        content: [
          { type: "text", text: `Unknown subscription tool: ${name}` },
        ],
        isError: true,
      };
  }
}
