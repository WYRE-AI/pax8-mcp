/**
 * Subscriptions domain tools for Pax8 MCP Server
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { buildSubscriptionCard, SUBSCRIPTION_CARD_META } from "../card.builder.js";
import { getClient } from "../utils/client.js";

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
          enum: ["Active", "Cancelled", "PendingManual", "PendingAutomatic", "PendingCancel", "WaitingForDetails", "Trial", "Converted", "PendingActivation"],
          description: "Filter by subscription status",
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
      "Update an existing subscription. Use this to change quantity or billing term. Only specify the fields you want to change.",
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
      },
      required: ["subscriptionId"],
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
      const params: Record<string, string> = {};
      const { page, size, companyId, productId, status, sort } = args as {
        page?: number;
        size?: number;
        companyId?: string;
        productId?: string;
        status?: string;
        sort?: string;
      };
      if (page !== undefined) params.page = String(page);
      if (size !== undefined) params.size = String(size);
      if (companyId) params.companyId = companyId;
      if (productId) params.productId = productId;
      if (status) params.status = status;
      if (sort) params.sort = sort;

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
      };

      const body: Record<string, unknown> = {};
      if (updateData.quantity !== undefined) body.quantity = updateData.quantity;
      if (updateData.billingTerm) body.billingTerm = updateData.billingTerm;
      if (updateData.startDate) body.startDate = updateData.startDate;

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
      const { subscriptionId } = args as { subscriptionId: string };
      const usage = await client.get(
        `subscriptions/${subscriptionId}/usage-summaries`
      );
      return {
        content: [{ type: "text", text: JSON.stringify(usage, null, 2) }],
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
