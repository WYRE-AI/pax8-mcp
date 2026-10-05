/**
 * Handler-invocation tests for handleCompanyTool -- previously zero test
 * coverage. Mocks utils/client.js's getClient so each test asserts the
 * exact outbound path/params/body each tool builds.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { handleCompanyTool } from "../domains/companies.js";
import { getClient } from "../utils/client.js";

vi.mock("../utils/client.js", () => ({ getClient: vi.fn() }));

const mockGet = vi.fn();
const mockPost = vi.fn();
const mockPatch = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getClient).mockReturnValue({
    get: mockGet,
    post: mockPost,
    patch: mockPatch,
  } as unknown as ReturnType<typeof getClient>);
});

describe("pax8_companies_list", () => {
  it("sends no params when none are given", async () => {
    mockGet.mockResolvedValue({ content: [] });
    await handleCompanyTool("pax8_companies_list", {});
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("companies", { page: "0", size: "50" });
  });

  it("stringifies page/size and forwards the sort filter", async () => {
    // `name` is deliberately excluded here -- passing it switches the handler
    // onto the client-side page-scanning branch (see companyFilterParams and
    // the name-match loop in handleCompanyTool), a different code path with
    // its own return shape that isn't covered yet.
    mockGet.mockResolvedValue({ content: [] });
    await handleCompanyTool("pax8_companies_list", {
      page: 2,
      size: 50,
      sort: "name,asc",
    });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("companies", {
      page: "2",
      size: "50",
      sort: "name,asc",
    });
  });

  it("returns the raw response as formatted JSON", async () => {
    mockGet.mockResolvedValue({ content: [{ id: "c1" }] });
    const result = await handleCompanyTool("pax8_companies_list", {});
    expect(JSON.parse(result.content[0].text)).toEqual({ content: [{ id: "c1" }] });
  });
});

describe("pax8_companies_get", () => {
  it("GETs the exact company id", async () => {
    mockGet.mockResolvedValue({ id: "c1", name: "Acme" });
    await handleCompanyTool("pax8_companies_get", { companyId: "c1" });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("companies/c1");
  });
});

describe("pax8_companies_create", () => {
  it("nests the address fields and omits optional fields when absent", async () => {
    mockPost.mockResolvedValue({ id: "new-1" });
    await handleCompanyTool("pax8_companies_create", {
      confirm: true,
      name: "Acme Corp",
      street: "1 Main St",
      city: "Anytown",
      stateOrProvince: "CA",
      postalCode: "90210",
      country: "US",
    });
    expect(mockPost).toHaveBeenCalledExactlyOnceWith("companies", {
      name: "Acme Corp",
      address: {
        street: "1 Main St",
        city: "Anytown",
        stateOrProvince: "CA",
        postalCode: "90210",
        country: "US",
      },
    });
  });

  it("includes phone/website/billOnBehalfOfEnabled when provided", async () => {
    mockPost.mockResolvedValue({ id: "new-2" });
    await handleCompanyTool("pax8_companies_create", {
      confirm: true,
      name: "Acme Corp",
      street: "1 Main St",
      city: "Anytown",
      stateOrProvince: "CA",
      postalCode: "90210",
      country: "US",
      phone: "555-1212",
      website: "https://acme.example",
      billOnBehalfOfEnabled: true,
    });
    expect(mockPost).toHaveBeenCalledExactlyOnceWith("companies", {
      name: "Acme Corp",
      address: {
        street: "1 Main St",
        city: "Anytown",
        stateOrProvince: "CA",
        postalCode: "90210",
        country: "US",
      },
      phone: "555-1212",
      website: "https://acme.example",
      billOnBehalfOfEnabled: true,
    });
  });

  it("includes billOnBehalfOfEnabled: false (not just truthy values)", async () => {
    mockPost.mockResolvedValue({ id: "new-3" });
    await handleCompanyTool("pax8_companies_create", {
      confirm: true,
      name: "Acme Corp",
      street: "1 Main St",
      city: "Anytown",
      stateOrProvince: "CA",
      postalCode: "90210",
      country: "US",
      billOnBehalfOfEnabled: false,
    });
    const body = mockPost.mock.calls[0][1] as Record<string, unknown>;
    expect(body.billOnBehalfOfEnabled).toBe(false);
  });

  it("refuses without confirm=true and never calls the client", async () => {
    const result = await handleCompanyTool("pax8_companies_create", {
      name: "Acme Corp",
      street: "1 Main St",
      city: "Anytown",
      stateOrProvince: "CA",
      postalCode: "90210",
      country: "US",
    });
    expect(result.isError).toBe(true);
    expect(mockPost).not.toHaveBeenCalled();
  });
});

describe("pax8_companies_update confirm guard", () => {
  it("refuses without confirm=true and never calls the client", async () => {
    const result = await handleCompanyTool("pax8_companies_update", {
      companyId: "c1",
      name: "New Name",
    });
    expect(result.isError).toBe(true);
    expect(mockPatch).not.toHaveBeenCalled();
  });
});

describe("pax8_companies_contacts_list", () => {
  it("GETs the company's contacts path with page/size params", async () => {
    mockGet.mockResolvedValue({ content: [] });
    await handleCompanyTool("pax8_companies_contacts_list", {
      companyId: "c1",
      page: 1,
      size: 10,
    });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("companies/c1/contacts", {
      page: "1",
      size: "10",
    });
  });

  it("defaults to page=0/size=50 when page/size are omitted", async () => {
    mockGet.mockResolvedValue({ content: [] });
    await handleCompanyTool("pax8_companies_contacts_list", { companyId: "c1" });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("companies/c1/contacts", {
      page: "0",
      size: "50",
    });
  });
});

describe("unknown company tool", () => {
  it("returns an isError result naming the unknown tool", async () => {
    const result = await handleCompanyTool("pax8_not_a_real_tool", {});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe("Unknown company tool: pax8_not_a_real_tool");
  });
});

describe("error propagation", () => {
  it("rejects the same way the underlying client call rejects (no internal try/catch)", async () => {
    mockGet.mockRejectedValue(new Error("Pax8 API 500"));
    await expect(handleCompanyTool("pax8_companies_get", { companyId: "c1" })).rejects.toThrow(
      "Pax8 API 500"
    );
  });
});
