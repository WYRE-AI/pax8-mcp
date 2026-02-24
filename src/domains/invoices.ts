/**
 * Invoices domain tools for Pax8 MCP Server
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { getClient } from "../utils/client.js";

/**
 * Invoice domain tool definitions
 */
export const invoiceTools: Tool[] = [
  {
    name: "pax8_invoices_list",
    description:
      "List invoices in Pax8 with pagination. Optionally filter by company, date range, or status. Returns invoice details including total, status, and dates.",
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
        invoiceDateStart: {
          type: "string",
          description:
            "Filter invoices from this date (ISO 8601 format, e.g., '2024-01-01')",
        },
        invoiceDateEnd: {
          type: "string",
          description:
            "Filter invoices until this date (ISO 8601 format, e.g., '2024-12-31')",
        },
        status: {
          type: "string",
          enum: ["Unpaid", "Paid", "Void", "Carried"],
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
      const params: Record<string, string> = {};
      const {
        page,
        size,
        companyId,
        invoiceDateStart,
        invoiceDateEnd,
        status,
        sort,
      } = args as {
        page?: number;
        size?: number;
        companyId?: string;
        invoiceDateStart?: string;
        invoiceDateEnd?: string;
        status?: string;
        sort?: string;
      };
      if (page !== undefined) params.page = String(page);
      if (size !== undefined) params.size = String(size);
      if (companyId) params.companyId = companyId;
      if (invoiceDateStart) params.invoiceDateStart = invoiceDateStart;
      if (invoiceDateEnd) params.invoiceDateEnd = invoiceDateEnd;
      if (status) params.status = status;
      if (sort) params.sort = sort;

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
      const params: Record<string, string> = {};
      if (page !== undefined) params.page = String(page);
      if (size !== undefined) params.size = String(size);

      const response = await client.get(
        `invoices/${invoiceId}/items`,
        params
      );
      return {
        content: [{ type: "text", text: JSON.stringify(response, null, 2) }],
      };
    }

    default:
      return {
        content: [{ type: "text", text: `Unknown invoice tool: ${name}` }],
        isError: true,
      };
  }
}
