/**
 * Handler-invocation tests for handleSubscriptionTool -- previously zero
 * test coverage. Mocks utils/client.js's getClient so each test asserts the
 * exact outbound path/params/body each tool builds. buildSubscriptionCard's
 * own normalization branches (label resolution, commitment variants, best-
 * effort fallback) are already exhaustively covered in mcp-apps.test.ts --
 * this file adds only a thin integration check that pax8_subscriptions_get
 * actually attaches the card end-to-end.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { handleSubscriptionTool } from "../domains/subscriptions.js";
import { getClient } from "../utils/client.js";

vi.mock("../utils/client.js", () => ({ getClient: vi.fn(), getCredentials: vi.fn(() => ({ clientId: "client", clientSecret: "secret" })) }));

const mockGet = vi.fn();
const mockPut = vi.fn();

// pax8_subscriptions_update is a confirmed write: it reads the subscription
// before the PUT, and refuses the call unless confirm is boolean true.
const activeSub = (quantity: number) => ({
  id: "s1",
  quantity,
  status: "Active",
  startDate: "2020-01-01T00:00:00.000Z",
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getClient).mockReturnValue({
    get: mockGet,
    put: mockPut,
  } as unknown as ReturnType<typeof getClient>);
});

describe("pax8_subscriptions_list", () => {
  it("sends no params when none are given", async () => {
    mockGet.mockResolvedValue({ content: [] });
    await handleSubscriptionTool("pax8_subscriptions_list", {});
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("subscriptions", { page: "0", size: "50" });
  });

  it("stringifies page/size and forwards companyId/productId/status/sort", async () => {
    mockGet.mockResolvedValue({ content: [] });
    await handleSubscriptionTool("pax8_subscriptions_list", {
      page: 0,
      size: 50,
      companyId: "c1",
      productId: "p1",
      status: "Active",
      sort: "createdDate,desc",
    });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("subscriptions", {
      page: "0",
      size: "50",
      companyId: "c1",
      productId: "p1",
      status: "Active",
      sort: "createdDate,desc",
    });
  });
});

describe("pax8_subscriptions_get", () => {
  it("GETs the exact subscription id and attaches a resolved _card", async () => {
    mockGet.mockImplementation(async (path: string) => {
      if (path === "subscriptions/11111111-1111-4111-8111-111111111111") {
        return { id: "s1", companyId: "c1", productId: "p1", status: "Active", quantity: 10 };
      }
      if (path === "companies/c1") return { id: "c1", name: "Acme Corp" };
      if (path === "products/p1") return { id: "p1", name: "Microsoft 365", vendorName: "Microsoft" };
      throw new Error(`unexpected path ${path}`);
    });
    const result = await handleSubscriptionTool("pax8_subscriptions_get", { subscriptionId: "11111111-1111-4111-8111-111111111111" });
    expect(mockGet).toHaveBeenCalledWith("subscriptions/11111111-1111-4111-8111-111111111111");
    const payload = JSON.parse(result.content[0].text);
    expect(payload.id).toBe("s1");
    expect(payload._card).toMatchObject({
      id: "s1",
      product: "Microsoft 365",
      vendor: "Microsoft",
      company: "Acme Corp",
      status: "Active",
      quantity: 10,
    });
  });

  it("degrades to a card-less result when the subscription cannot be normalized", async () => {
    mockGet.mockResolvedValue({ unexpected: "shape" });
    const result = await handleSubscriptionTool("pax8_subscriptions_get", { subscriptionId: "22222222-2222-4222-8222-222222222222" });
    const payload = JSON.parse(result.content[0].text);
    expect(payload._card).toBeUndefined();
    expect(payload.unexpected).toBe("shape");
  });
});

describe("pax8_subscriptions_update", () => {
  it("sends only the fields the caller actually provided", async () => {
    mockGet.mockResolvedValue(activeSub(5));
    mockPut.mockResolvedValue({ id: "s1", quantity: 20 });
    await handleSubscriptionTool("pax8_subscriptions_update", {
      subscriptionId: "11111111-1111-4111-8111-111111111111",
      confirm: true,
      quantity: 20,
    });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("subscriptions/11111111-1111-4111-8111-111111111111");
    expect(mockPut).toHaveBeenCalledExactlyOnceWith("subscriptions/11111111-1111-4111-8111-111111111111", { quantity: 20 }, "v1", undefined, 30_000);
  });

  it("refuses without calling Pax8 when only subscriptionId is given", async () => {
    const result = await handleSubscriptionTool("pax8_subscriptions_update", {
      subscriptionId: "11111111-1111-4111-8111-111111111111",
    });
    expect(result.isError).toBe(true);
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockPut).not.toHaveBeenCalled();
  });

  it("sends billingTerm and startDate together when both are given", async () => {
    mockGet.mockResolvedValue(activeSub(5));
    mockPut.mockResolvedValue({ id: "s1" });
    await handleSubscriptionTool("pax8_subscriptions_update", {
      subscriptionId: "11111111-1111-4111-8111-111111111111",
      confirm: true,
      billingTerm: "Annual",
      startDate: "2027-01-01",
    });
    expect(mockPut).toHaveBeenCalledExactlyOnceWith(
      "subscriptions/11111111-1111-4111-8111-111111111111",
      {
        billingTerm: "Annual",
        startDate: "2027-01-01",
      },
      "v1",
      undefined,
      30_000
    );
  });

  it("still sends a confirmed price change", async () => {
    mockGet.mockResolvedValue(activeSub(5));
    mockPut.mockResolvedValue({ id: "s1" });
    await handleSubscriptionTool("pax8_subscriptions_update", {
      subscriptionId: "11111111-1111-4111-8111-111111111111",
      confirm: true,
      price: 12,
    });
    expect(mockPut).toHaveBeenCalledExactlyOnceWith("subscriptions/11111111-1111-4111-8111-111111111111", { price: 12 }, "v1", undefined, 30_000);
  });
});

describe("pax8_subscriptions_usage", () => {
  it("GETs the subscription's usage-summaries sub-path with default page/size", async () => {
    mockGet.mockResolvedValue({ usage: [] });
    await handleSubscriptionTool("pax8_subscriptions_usage", { subscriptionId: "11111111-1111-4111-8111-111111111111" });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("subscriptions/11111111-1111-4111-8111-111111111111/usage-summaries", {
      page: "0",
      size: "50",
    });
  });
});

describe("unknown subscription tool", () => {
  it("returns an isError result naming the unknown tool", async () => {
    const result = await handleSubscriptionTool("pax8_not_a_real_tool", {});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe("Unknown subscription tool: pax8_not_a_real_tool");
  });
});
