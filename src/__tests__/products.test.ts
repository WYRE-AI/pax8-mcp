/**
 * Handler-invocation tests for handleProductTool -- previously zero test
 * coverage. Mocks utils/client.js's getClient so each test asserts the
 * exact outbound path/params each tool builds.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { handleProductTool } from "../domains/products.js";
import { getClient } from "../utils/client.js";

vi.mock("../utils/client.js", () => ({ getClient: vi.fn() }));

const mockGet = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getClient).mockReturnValue({ get: mockGet } as unknown as ReturnType<typeof getClient>);
});

describe("pax8_products_list", () => {
  it("sends no params when none are given", async () => {
    mockGet.mockResolvedValue({ content: [] });
    await handleProductTool("pax8_products_list", {});
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("products", { page: "0", size: "50" });
  });

  it("stringifies page/size, normalizes name to the search param, and forwards vendorName/sort filters", async () => {
    // `name` is an accepted alias for `search` (see the `search || nameFilter`
    // fallback in handleProductTool) -- the outbound param is always `search`.
    mockGet.mockResolvedValue({ content: [] });
    await handleProductTool("pax8_products_list", {
      page: 0,
      size: 200,
      vendorName: "Microsoft",
      name: "365",
      sort: "vendorName,desc",
    });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("products", {
      page: "0",
      size: "200",
      vendorName: "Microsoft",
      search: "365",
      sort: "vendorName,desc",
    });
  });
});

describe("pax8_products_get", () => {
  it("GETs the exact product id", async () => {
    mockGet.mockResolvedValue({ id: "p1" });
    await handleProductTool("pax8_products_get", { productId: "p1" });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("products/p1");
  });
});

describe("pax8_products_pricing", () => {
  it("GETs the product's pricing sub-path", async () => {
    mockGet.mockResolvedValue({ tiers: [] });
    const result = await handleProductTool("pax8_products_pricing", { productId: "p1" });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("products/p1/pricing", {});
    // withBuyRates always attaches a buyRates array (empty when the raw
    // payload has no `content` array to derive bands from).
    expect(JSON.parse(result.content[0].text)).toEqual({ tiers: [], buyRates: [] });
  });
});

describe("pax8_products_provisioning", () => {
  it("GETs the product's provision-details sub-path", async () => {
    mockGet.mockResolvedValue({ fields: [] });
    await handleProductTool("pax8_products_provisioning", { productId: "p1" });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("products/p1/provision-details");
  });
});

describe("unknown product tool", () => {
  it("returns an isError result naming the unknown tool", async () => {
    const result = await handleProductTool("pax8_not_a_real_tool", {});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe("Unknown product tool: pax8_not_a_real_tool");
  });
});
