/**
 * Invoices domain tools for Pax8 MCP Server
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { getClient } from "../utils/client.js";
import { assignParam, pageParams } from "../utils/paging.js";

/**
 * Invoice domain tool definitions
 */
export const invoiceTools: Tool[] = [
  {
    name: "pax8_invoices_list",
    description:
      "List partner invoices. Filter by company, status, exact invoiceDate, or invoiceDateRangeStart/End (invoiceDateStart/End are accepted aliases), plus dueDate, total, balance, and carriedBalance.",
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
        invoiceDate: {
          type: "string",
          description: "Exact invoice date (yyyy-MM-dd)",
        },
        invoiceDateRangeStart: {
          type: "string",
          description: "Inclusive range start (yyyy-MM-dd). invoiceDateStart is an alias.",
        },
        invoiceDateRangeEnd: {
          type: "string",
          description: "Inclusive range end (yyyy-MM-dd). invoiceDateEnd is an alias.",
        },
        invoiceDateStart: { type: "string", description: "Alias of invoiceDateRangeStart" },
        invoiceDateEnd: { type: "string", description: "Alias of invoiceDateRangeEnd" },
        dueDate: { type: "string", description: "Exact due date (yyyy-MM-dd)" },
        total: { type: "number" },
        balance: { type: "number" },
        carriedBalance: { type: "number" },
        status: {
          type: "string",
          enum: ["Unpaid", "Paid", "Void", "Carried", "Nothing Due", "Credited"],
          description: "Filter by invoice status",
        },
        sort: {
          type: "string",
          description:
            "Sort field and direction (e.g., 'invoiceDate,desc')",
        },
      },
    },
  },
  {
    name: "pax8_invoices_get",
    description:
      "Get detailed information about a specific invoice by its ID. Returns full invoice details including company, total, balance, and dates.",
    inputSchema: {
      type: "object",
      properties: {
        invoiceId: {
          type: "string",
          description: "The unique invoice ID (UUID)",
        },
      },
      required: ["invoiceId"],
    },
  },
  {
    name: "pax8_invoices_items",
    description:
      "Get line items for a specific invoice. Returns detailed breakdown of charges including product, quantity, unit price, and total per line item.",
    inputSchema: {
      type: "object",
      properties: {
        invoiceId: {
          type: "string",
          description: "The invoice ID to get line items for (required)",
        },
        page: {
          type: "number",
          description: "Page number (0-indexed, default: 0)",
        },
        size: {
          type: "number",
          description: "Number of items per page (default: 50, max: 200)",
        },
      },
      required: ["invoiceId"],
    },
  },
  {
    name: "pax8_invoices_draft_items",
    description:
      "List draft invoice items before they are finalized (GET /invoices/draftItems). monthOffset 0 is the upcoming invoice. This is a snapshot, not the invoice Pax8 will issue, and it excludes usage billed in arrears.",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "number" },
        size: { type: "number" },
        companyId: { type: "string" },
        monthOffset: {
          type: "number",
          description: "Months ahead of the current billing month. 0 is the next invoice.",
        },
      },
    },
  },
];

/**
 * Handle invoice domain tool calls
 */
export async function handleInvoiceTool(
  name: string,
  args: Record<string, unknown>
): Promise<{ content: { type: "text"; text: string }[]; isError?: boolean }> {
  const client = getClient();

  switch (name) {
    case "pax8_invoices_list": {
      const {
        page,
        size,
        companyId,
        invoiceDate,
        invoiceDateRangeStart,
        invoiceDateRangeEnd,
        invoiceDateStart,
        invoiceDateEnd,
        dueDate,
        total,
        balance,
        carriedBalance,
        status,
        sort,
      } = args as {
        page?: number;
        size?: number;
        companyId?: string;
        invoiceDate?: string;
        invoiceDateRangeStart?: string;
        invoiceDateRangeEnd?: string;
        invoiceDateStart?: string;
        invoiceDateEnd?: string;
        dueDate?: string;
        total?: number;
        balance?: number;
        carriedBalance?: number;
        status?: string;
        sort?: string;
      };
      const params = pageParams(page, size);
      assignParam(params, "companyId", companyId);
      assignParam(params, "invoiceDate", invoiceDate);
      assignParam(params, "invoiceDateRangeStart", invoiceDateRangeStart || invoiceDateStart);
      assignParam(params, "invoiceDateRangeEnd", invoiceDateRangeEnd || invoiceDateEnd);
      assignParam(params, "dueDate", dueDate);
      assignParam(params, "total", total);
      assignParam(params, "balance", balance);
      assignParam(params, "carriedBalance", carriedBalance);
      assignParam(params, "status", status);
      assignParam(params, "sort", sort);

      const response = await client.get("invoices", params);
      return {
        content: [{ type: "text", text: JSON.stringify(response, null, 2) }],
      };
    }

    case "pax8_invoices_get": {
      const { invoiceId } = args as { invoiceId: string };
      const invoice = await client.get(`invoices/${invoiceId}`);
      return {
        content: [{ type: "text", text: JSON.stringify(invoice, null, 2) }],
      };
    }

    case "pax8_invoices_items": {
      const { invoiceId, page, size } = args as {
        invoiceId: string;
        page?: number;
        size?: number;
      };
      const response = await client.get(
        `invoices/${invoiceId}/items`,
        pageParams(page, size)
      );
      return {
        content: [{ type: "text", text: JSON.stringify(response, null, 2) }],
      };
    }

    case "pax8_invoices_draft_items": {
      const { page, size, companyId, monthOffset } = args as {
        page?: number;
        size?: number;
        companyId?: string;
        monthOffset?: number;
      };
      const params = pageParams(page, size);
      assignParam(params, "companyId", companyId);
      assignParam(params, "monthOffset", monthOffset);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(await client.get("invoices/draftItems", params), null, 2),
          },
        ],
      };
    }

    default:
      return {
        content: [{ type: "text", text: `Unknown invoice tool: ${name}` }],
        isError: true,
      };
  }
}
