/**
 * Handler-invocation tests for handleOrderTool -- previously zero test
 * coverage. Mocks utils/client.js's getClient so each test asserts the
 * exact outbound path/params/body each tool builds.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { handleOrderTool } from "../domains/orders.js";
import { getClient } from "../utils/client.js";

vi.mock("../utils/client.js", () => ({ getClient: vi.fn() }));

const mockGet = vi.fn();
const mockPost = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getClient).mockReturnValue({
    get: mockGet,
    post: mockPost,
  } as unknown as ReturnType<typeof getClient>);
});

describe("pax8_orders_list", () => {
  it("sends no params when none are given", async () => {
    mockGet.mockResolvedValue({ content: [] });
    await handleOrderTool("pax8_orders_list", {});
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("orders", { page: "0", size: "50" });
  });

  it("stringifies page/size and forwards companyId", async () => {
    // orders_list has no sort param -- it's not in the tool's inputSchema
    // and the handler never reads it, unlike every other *_list tool here.
    mockGet.mockResolvedValue({ content: [] });
    await handleOrderTool("pax8_orders_list", { page: 1, size: 25, companyId: "c1" });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("orders", {
      page: "1",
      size: "25",
      companyId: "c1",
    });
  });
});

describe("pax8_orders_get", () => {
  it("GETs the exact order id", async () => {
    mockGet.mockResolvedValue({ id: "o1" });
    await handleOrderTool("pax8_orders_get", { orderId: "o1" });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("orders/o1");
  });
});

describe("pax8_orders_create", () => {
  it("maps line items 1:1, omitting provisioningDetails when absent", async () => {
    mockPost.mockResolvedValue({ id: "o-new" });
    await handleOrderTool("pax8_orders_create", {
      companyId: "c1",
      confirm: true,
      lineItems: [{ productId: "p1", quantity: 5, billingTerm: "Monthly" }],
    });
    expect(mockPost).toHaveBeenCalledExactlyOnceWith(
      "orders",
      {
        companyId: "c1",
        lineItems: [{ productId: "p1", quantity: 5, billingTerm: "Monthly", lineItemNumber: 1 }],
      },
      {}
    );
  });

  it("includes provisioningDetails per line item when provided", async () => {
    mockPost.mockResolvedValue({ id: "o-new-2" });
    await handleOrderTool("pax8_orders_create", {
      companyId: "c1",
      confirm: true,
      lineItems: [
        { productId: "p1", quantity: 1, billingTerm: "Annual", provisioningDetails: { seats: 1 } },
        { productId: "p2", quantity: 2, billingTerm: "Monthly" },
      ],
    });
    expect(mockPost).toHaveBeenCalledExactlyOnceWith(
      "orders",
      {
        companyId: "c1",
        lineItems: [
          {
            productId: "p1",
            quantity: 1,
            billingTerm: "Annual",
            lineItemNumber: 1,
            provisioningDetails: [{ key: "seats", values: ["1"] }],
          },
          { productId: "p2", quantity: 2, billingTerm: "Monthly", lineItemNumber: 2 },
        ],
      },
      {}
    );
  });
});

describe("unknown order tool", () => {
  it("returns an isError result naming the unknown tool", async () => {
    const result = await handleOrderTool("pax8_not_a_real_tool", {});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe("Unknown order tool: pax8_not_a_real_tool");
  });
});
