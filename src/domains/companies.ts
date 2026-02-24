/**
 * Companies domain tools for Pax8 MCP Server
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { getClient } from "../utils/client.js";

/**
 * Company domain tool definitions
 */
export const companyTools: Tool[] = [
  {
    name: "pax8_companies_list",
    description:
      "List companies in Pax8 with pagination. Optionally filter by company name. Returns company details including name, address, and status.",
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
        name: {
          type: "string",
          description: "Filter companies by name (partial match)",
        },
        sort: {
          type: "string",
          description:
            "Sort field and direction (e.g., 'name,asc' or 'name,desc')",
        },
      },
    },
  },
  {
    name: "pax8_companies_get",
    description:
      "Get detailed information about a specific company by its ID. Returns full company profile including address, phone, and website.",
    inputSchema: {
      type: "object",
      properties: {
        companyId: {
          type: "string",
          description: "The unique company ID (UUID)",
        },
      },
      required: ["companyId"],
    },
  },
  {
    name: "pax8_companies_create",
    description:
      "Create a new company in Pax8. Name and address fields are required.",
    inputSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Company name (required)",
        },
        street: {
          type: "string",
          description: "Street address (required)",
        },
        city: {
          type: "string",
          description: "City (required)",
        },
        stateOrProvince: {
          type: "string",
          description: "State or province (required)",
        },
        postalCode: {
          type: "string",
          description: "Postal/ZIP code (required)",
        },
        country: {
          type: "string",
          description: "Country code, e.g., 'US' (required)",
        },
        phone: {
          type: "string",
          description: "Company phone number",
        },
        website: {
          type: "string",
          description: "Company website URL",
        },
        billOnBehalfOfEnabled: {
          type: "boolean",
          description: "Whether bill-on-behalf-of is enabled",
        },
      },
      required: [
        "name",
        "street",
        "city",
        "stateOrProvince",
        "postalCode",
        "country",
      ],
    },
  },
  {
    name: "pax8_companies_contacts_list",
    description:
      "List contacts for a specific company. Returns contact details including name, email, and phone.",
    inputSchema: {
      type: "object",
      properties: {
        companyId: {
          type: "string",
          description: "The company ID to list contacts for (required)",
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
      required: ["companyId"],
    },
  },
];

/**
 * Handle company domain tool calls
 */
export async function handleCompanyTool(
  name: string,
  args: Record<string, unknown>
): Promise<{ content: { type: "text"; text: string }[]; isError?: boolean }> {
  const client = getClient();

  switch (name) {
    case "pax8_companies_list": {
      const params: Record<string, string> = {};
      const { page, size, name: nameFilter, sort } = args as {
        page?: number;
        size?: number;
        name?: string;
        sort?: string;
      };
      if (page !== undefined) params.page = String(page);
      if (size !== undefined) params.size = String(size);
      if (nameFilter) params.name = nameFilter;
      if (sort) params.sort = sort;

      const response = await client.get("companies", params);
      return {
        content: [{ type: "text", text: JSON.stringify(response, null, 2) }],
      };
    }

    case "pax8_companies_get": {
      const { companyId } = args as { companyId: string };
      const company = await client.get(`companies/${companyId}`);
      return {
        content: [{ type: "text", text: JSON.stringify(company, null, 2) }],
      };
    }

    case "pax8_companies_create": {
      const {
        name: companyName,
        street,
        city,
        stateOrProvince,
        postalCode,
        country,
        phone,
        website,
        billOnBehalfOfEnabled,
      } = args as {
        name: string;
        street: string;
        city: string;
        stateOrProvince: string;
        postalCode: string;
        country: string;
        phone?: string;
        website?: string;
        billOnBehalfOfEnabled?: boolean;
      };

      const body: Record<string, unknown> = {
        name: companyName,
        address: {
          street,
          city,
          stateOrProvince,
          postalCode,
          country,
        },
      };
      if (phone) body.phone = phone;
      if (website) body.website = website;
      if (billOnBehalfOfEnabled !== undefined)
        body.billOnBehalfOfEnabled = billOnBehalfOfEnabled;

      const company = await client.post("companies", body);
      return {
        content: [{ type: "text", text: JSON.stringify(company, null, 2) }],
      };
    }

    case "pax8_companies_contacts_list": {
      const { companyId, page, size } = args as {
        companyId: string;
        page?: number;
        size?: number;
      };
      const params: Record<string, string> = {};
      if (page !== undefined) params.page = String(page);
      if (size !== undefined) params.size = String(size);

      const response = await client.get(
        `companies/${companyId}/contacts`,
        params
      );
      return {
        content: [{ type: "text", text: JSON.stringify(response, null, 2) }],
      };
    }

    default:
      return {
        content: [{ type: "text", text: `Unknown company tool: ${name}` }],
        isError: true,
      };
  }
}
