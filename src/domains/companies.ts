/**
 * Companies domain tools for Pax8 MCP Server.
 *
 * List filters follow the Partner API (city, country, state, postal code,
 * status, billing flags). The list endpoint has no server-side name query,
 * so `name` scans pages client-side.
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { getClient } from "../utils/client.js";
import { assignParam, pageParams } from "../utils/paging.js";

const COMPANY_STATUS = ["Active", "Inactive", "Deleted"] as const;

export const companyTools: Tool[] = [
  {
    name: "pax8_companies_list",
    description:
      "List Pax8 companies. Server filters: status, city, country, stateOrProvince, postalCode, and billing flags. `name` is a case-insensitive contains match scanned across pages (the Partner API has no name query). Returns the page envelope plus matches.",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "number", description: "Page number (0-indexed, default 0)" },
        size: { type: "number", description: "Page size (default 50, max 200)" },
        name: {
          type: "string",
          description:
            "Case-insensitive substring matched against company name. Scans up to maxPages pages starting at page.",
        },
        maxPages: {
          type: "number",
          description: "Pages to scan when name is set (default 5, max 20)",
        },
        status: { type: "string", enum: [...COMPANY_STATUS] },
        city: { type: "string" },
        country: { type: "string", description: "Country value as stored by Pax8" },
        stateOrProvince: { type: "string" },
        postalCode: { type: "string" },
        selfServiceAllowed: { type: "boolean" },
        billOnBehalfOfEnabled: { type: "boolean" },
        orderApprovalRequired: { type: "boolean" },
        sort: {
          type: "string",
          description: "field,direction. Fields: name, city, country, stateOrProvince, postalCode. Example: name,asc",
        },
      },
    },
  },
  {
    name: "pax8_companies_get",
    description:
      "Get one company by UUID, including address, status, and billing flags.",
    inputSchema: {
      type: "object",
      properties: {
        companyId: { type: "string", description: "Company UUID" },
      },
      required: ["companyId"],
    },
  },
  {
    name: "pax8_companies_create",
    description:
      "Create a company. A company stays Inactive until it has a primary Admin, Billing, and Technical contact. Pass `contacts` to create it Active in one call. Pax8 also expects phone, website, and the three billing flags. Requires confirm=true.",
    inputSchema: {
      type: "object",
      properties: {
        confirm: {
          type: "boolean",
          description: "Must be true. Refuses to create otherwise.",
        },
        name: { type: "string" },
        street: { type: "string" },
        street2: { type: "string" },
        city: { type: "string" },
        stateOrProvince: { type: "string" },
        postalCode: { type: "string" },
        country: { type: "string", description: "ISO 3166-1 alpha-2, e.g. US" },
        phone: { type: "string" },
        website: { type: "string" },
        externalId: { type: "string", description: "Partner PSA/CRM id" },
        billOnBehalfOfEnabled: { type: "boolean" },
        selfServiceAllowed: { type: "boolean" },
        orderApprovalRequired: { type: "boolean" },
        contacts: {
          type: "array",
          description:
            "Optional contacts created with the company. Include primary Admin, Billing, and Technical to activate immediately.",
          items: {
            type: "object",
            properties: {
              firstName: { type: "string" },
              lastName: { type: "string" },
              email: { type: "string" },
              phone: { type: "string" },
              types: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    type: { type: "string", enum: ["Admin", "Billing", "Technical"] },
                    primary: { type: "boolean" },
                  },
                  required: ["type", "primary"],
                },
              },
            },
            required: ["firstName", "lastName", "email", "phone"],
          },
        },
      },
      required: ["name", "street", "city", "stateOrProvince", "postalCode", "country", "confirm"],
    },
  },
  {
    name: "pax8_companies_update",
    description:
      "Patch an existing company. Send only the fields that should change. Requires confirm=true.",
    inputSchema: {
      type: "object",
      properties: {
        companyId: { type: "string" },
        confirm: {
          type: "boolean",
          description: "Must be true. Refuses to update otherwise.",
        },
        name: { type: "string" },
        street: { type: "string" },
        street2: { type: "string" },
        city: { type: "string" },
        stateOrProvince: { type: "string" },
        postalCode: { type: "string" },
        country: { type: "string" },
        phone: { type: "string" },
        website: { type: "string" },
        externalId: { type: "string" },
        billOnBehalfOfEnabled: { type: "boolean" },
        selfServiceAllowed: { type: "boolean" },
        orderApprovalRequired: { type: "boolean" },
      },
      required: ["companyId", "confirm"],
    },
  },
  {
    name: "pax8_companies_contacts_list",
    description: "List contacts for a company, newest first.",
    inputSchema: {
      type: "object",
      properties: {
        companyId: { type: "string" },
        page: { type: "number" },
        size: { type: "number" },
      },
      required: ["companyId"],
    },
  },
  {
    name: "pax8_companies_contacts_get",
    description: "Get one company contact by UUID.",
    inputSchema: {
      type: "object",
      properties: {
        companyId: { type: "string" },
        contactId: { type: "string" },
      },
      required: ["companyId", "contactId"],
    },
  },
  {
    name: "pax8_companies_contacts_create",
    description:
      "Create a contact. A company needs a primary contact of each type (Admin, Billing, Technical) before Pax8 marks it Active. One person can be primary for every type.",
    inputSchema: {
      type: "object",
      properties: {
        companyId: { type: "string" },
        firstName: { type: "string" },
        lastName: { type: "string" },
        email: { type: "string" },
        phone: { type: "string" },
        types: {
          type: "array",
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["Admin", "Billing", "Technical"] },
              primary: { type: "boolean" },
            },
            required: ["type", "primary"],
          },
        },
      },
      required: ["companyId", "firstName", "lastName", "email", "phone", "types"],
    },
  },
];

interface CompanyListArgs {
  page?: number;
  size?: number;
  name?: string;
  maxPages?: number;
  status?: string;
  city?: string;
  country?: string;
  stateOrProvince?: string;
  postalCode?: string;
  selfServiceAllowed?: boolean;
  billOnBehalfOfEnabled?: boolean;
  orderApprovalRequired?: boolean;
  sort?: string;
}

function companyFilterParams(args: CompanyListArgs): Record<string, string> {
  const params = pageParams(args.page, args.size);
  assignParam(params, "status", args.status);
  assignParam(params, "city", args.city);
  assignParam(params, "country", args.country);
  assignParam(params, "stateOrProvince", args.stateOrProvince);
  assignParam(params, "postalCode", args.postalCode);
  assignParam(params, "selfServiceAllowed", args.selfServiceAllowed);
  assignParam(params, "billOnBehalfOfEnabled", args.billOnBehalfOfEnabled);
  assignParam(params, "orderApprovalRequired", args.orderApprovalRequired);
  assignParam(params, "sort", args.sort);
  return params;
}

export async function handleCompanyTool(
  name: string,
  args: Record<string, unknown>
): Promise<{ content: { type: "text"; text: string }[]; isError?: boolean }> {
  const client = getClient();

  switch (name) {
    case "pax8_companies_list": {
      const listArgs = args as CompanyListArgs;
      const params = companyFilterParams(listArgs);
      if (!listArgs.name) {
        const response = await client.get("companies", params);
        return json(response);
      }

      const needle = listArgs.name.toLowerCase();
      const limit = Math.min(20, Math.max(1, Math.floor(listArgs.maxPages ?? 5)));
      const start = listArgs.page ?? 0;
      const matches: unknown[] = [];
      let scanned = 0;
      let totalPages = 1;
      for (let i = 0; i < limit && start + i < totalPages; i++) {
        const response = (await client.get("companies", {
          ...params,
          page: String(start + i),
        })) as { content?: unknown[]; page?: { totalPages?: number } };
        scanned++;
        totalPages = response.page?.totalPages ?? 1;
        for (const row of response.content ?? []) {
          const companyName =
            row && typeof row === "object" && "name" in row
              ? String((row as { name?: unknown }).name ?? "")
              : "";
          if (companyName.toLowerCase().includes(needle)) matches.push(row);
        }
      }
      return json({
        content: matches,
        page: {
          scannedPages: scanned,
          matched: matches.length,
          truncated: start + scanned < totalPages,
          name: listArgs.name,
        },
      });
    }

    case "pax8_companies_get": {
      const { companyId } = args as { companyId: string };
      return json(await client.get(`companies/${companyId}`));
    }

    case "pax8_companies_create": {
      const { confirm } = args as { confirm?: boolean };
      if (confirm !== true) {
        return refuse(
          "Refusing to create. Pass confirm=true after the user explicitly asked to create this company."
        );
      }
      const body = companyWriteBody(args);
      return json(await client.post("companies", body));
    }

    case "pax8_companies_update": {
      const { companyId, confirm, ...rest } = args as { companyId: string; confirm?: boolean };
      if (confirm !== true) {
        return refuse(
          "Refusing to update. Pass confirm=true after the user explicitly asked to change this company."
        );
      }
      return json(await client.patch(`companies/${companyId}`, companyWriteBody(rest)));
    }

    case "pax8_companies_contacts_list": {
      const { companyId, page, size } = args as {
        companyId: string;
        page?: number;
        size?: number;
      };
      return json(
        await client.get(`companies/${companyId}/contacts`, pageParams(page, size))
      );
    }

    case "pax8_companies_contacts_get": {
      const { companyId, contactId } = args as { companyId: string; contactId: string };
      return json(await client.get(`companies/${companyId}/contacts/${contactId}`));
    }

    case "pax8_companies_contacts_create": {
      const { companyId, firstName, lastName, email, phone, types } = args as {
        companyId: string;
        firstName: string;
        lastName: string;
        email: string;
        phone: string;
        types: unknown;
      };
      return json(
        await client.post(`companies/${companyId}/contacts`, {
          firstName,
          lastName,
          email,
          phone,
          types,
        })
      );
    }

    default:
      return {
        content: [{ type: "text", text: `Unknown company tool: ${name}` }],
        isError: true,
      };
  }
}

function companyWriteBody(args: Record<string, unknown>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const key of [
    "name",
    "phone",
    "website",
    "externalId",
    "billOnBehalfOfEnabled",
    "selfServiceAllowed",
    "orderApprovalRequired",
    "contacts",
  ]) {
    if (args[key] !== undefined) body[key] = args[key];
  }
  const address: Record<string, unknown> = {};
  for (const key of ["street", "street2", "city", "stateOrProvince", "postalCode", "country"]) {
    if (args[key] !== undefined) address[key] = args[key];
  }
  if (Object.keys(address).length > 0) body.address = address;
  return body;
}

function json(data: unknown): { content: { type: "text"; text: string }[] } {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

function refuse(message: string): { content: { type: "text"; text: string }[]; isError: true } {
  return {
    content: [
      { type: "text", text: JSON.stringify({ error: { code: "validation", message } }) },
    ],
    isError: true,
  };
}
