/**
 * Quotes domain (Pax8 API v2).
 *
 * Creating a draft and adding line items does not email the customer.
 * pax8_quotes_update can set status to "sent", which Pax8 may deliver to
 * the customer — only do that when the user explicitly asked to send it.
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { getClient } from "../utils/client.js";
import { assignParam } from "../utils/paging.js";

const QUOTE_STATUSES = [
  "draft",
  "assigned",
  "sent",
  "closed",
  "declined",
  "accepted",
  "changes_requested",
  "expired",
  "pending",
] as const;

export const quoteTools: Tool[] = [
  {
    name: "pax8_quotes_list",
    description:
      "List Pax8 quotes (GET /v2/quotes). Filter by status, search (client name, reference, creator, totals), and intentType. account=partner returns the partner book, not only the calling user.",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "number" },
        limit: { type: "number", description: "Page size. Quotes use limit, not size." },
        search: { type: "string" },
        status: { type: "string", enum: [...QUOTE_STATUSES] },
        sort: {
          type: "string",
          description:
            "field,direction. Fields include status, client.name, createdOn, updatedOn, totals.recurringTotal",
        },
        account: { type: "string", enum: ["user", "partner"] },
        partnerId: { type: "string" },
        intentType: {
          type: "string",
          enum: ["PARTNER_TO_CLIENT", "PAX8_TO_PARTNER", "PAX8_TO_PARTNER_CLIENT"],
        },
      },
    },
  },
  {
    name: "pax8_quotes_get",
    description: "Get one quote by id (GET /v2/quotes/{quoteId}).",
    inputSchema: {
      type: "object",
      properties: {
        quoteId: { type: "string" },
      },
      required: ["quoteId"],
    },
  },
  {
    name: "pax8_quotes_create",
    description:
      "Create a draft quote for a company (POST /v2/quotes). clientId is the Pax8 company UUID. This does not send the quote. Requires confirm=true.",
    inputSchema: {
      type: "object",
      properties: {
        clientId: { type: "string", description: "Pax8 company UUID" },
        confirm: {
          type: "boolean",
          description: "Must be true. Refuses to create otherwise.",
        },
      },
      required: ["clientId", "confirm"],
    },
  },
  {
    name: "pax8_quotes_add_line_items",
    description:
      "Add line items to a quote (POST /v2/quotes/{quoteId}/line-items, max 30). Standard items need productId, quantity, price, billingTerm, effectiveDate, and type=Standard. Pull price from pax8_products_buy_rates. This does not send the quote. Requires confirm=true.",
    inputSchema: {
      type: "object",
      properties: {
        quoteId: { type: "string" },
        confirm: {
          type: "boolean",
          description: "Must be true. Refuses to add otherwise.",
        },
        lineItems: {
          type: "array",
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["Standard", "Custom", "UsageBased"] },
              productId: { type: "string" },
              quantity: { type: "number" },
              price: { type: "number", description: "Unit price presented on the quote" },
              billingTerm: { type: "string" },
              effectiveDate: { type: "string", description: "ISO-8601 date-time" },
              commitmentTermId: { type: "string" },
              note: { type: "string" },
              cost: { type: "number", description: "Partner cost, used for Custom items" },
              productName: { type: "string" },
              productSku: { type: "string" },
              initialTotal: { type: "number" },
            },
            required: ["quantity", "price", "billingTerm", "effectiveDate"],
          },
        },
      },
      required: ["quoteId", "confirm", "lineItems"],
    },
  },
];

function refuse(message: string): { content: { type: "text"; text: string }[]; isError: true } {
  return {
    content: [
      { type: "text", text: JSON.stringify({ error: { code: "validation", message } }) },
    ],
    isError: true,
  };
}

export async function handleQuoteTool(
  name: string,
  args: Record<string, unknown>
): Promise<{ content: { type: "text"; text: string }[]; isError?: boolean }> {
  const client = getClient();

  switch (name) {
    case "pax8_quotes_list": {
      const { page, limit, search, status, sort, account, partnerId, intentType } = args as {
        page?: number;
        limit?: number;
        search?: string;
        status?: string;
        sort?: string;
        account?: string;
        partnerId?: string;
        intentType?: string;
      };
      const params: Record<string, string> = {};
      assignParam(params, "page", page ?? 0);
      assignParam(params, "limit", limit ?? 25);
      assignParam(params, "search", search);
      assignParam(params, "status", status);
      assignParam(params, "sort", sort);
      assignParam(params, "account", account);
      assignParam(params, "partnerId", partnerId);
      assignParam(params, "intentType", intentType);
      return json(await client.get("quotes", params, "v2"));
    }

    case "pax8_quotes_get": {
      const { quoteId } = args as { quoteId: string };
      return json(await client.get(`quotes/${quoteId}`, undefined, "v2"));
    }

    case "pax8_quotes_create": {
      const { clientId, confirm } = args as { clientId: string; confirm?: boolean };
      if (confirm !== true) {
        return refuse(
          "Refusing to create. Pass confirm=true after the user explicitly asked to create this quote."
        );
      }
      return json(await client.post("quotes", { clientId }, undefined, "v2"));
    }

    case "pax8_quotes_add_line_items": {
      const { quoteId, confirm, lineItems } = args as {
        quoteId: string;
        confirm?: boolean;
        lineItems: Array<Record<string, unknown>>;
      };
      if (confirm !== true) {
        return refuse(
          "Refusing to add line items. Pass confirm=true after the user explicitly asked to add these items."
        );
      }
      const body = lineItems.map((item) => ({
        ...item,
        type: item.type ?? "Standard",
      }));
      return json(
        await client.post(`quotes/${quoteId}/line-items`, body, undefined, "v2")
      );
    }

    default:
      return {
        content: [{ type: "text", text: `Unknown quote tool: ${name}` }],
        isError: true,
      };
  }
}

function json(data: unknown): { content: { type: "text"; text: string }[] } {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}
