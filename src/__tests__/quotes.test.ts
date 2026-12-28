/**
 * Handler-invocation tests for handleQuoteTool -- previously zero test
 * coverage. Mocks utils/client.js's getClient so each test asserts the
 * exact outbound path/body each tool builds, and that the confirm=true
 * guard on the two write tools (create, add_line_items) actually blocks
 * the underlying client call when absent.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { handleQuoteTool } from "../domains/quotes.js";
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

describe("pax8_quotes_create", () => {
  it("creates the draft quote when confirm=true", async () => {
    mockPost.mockResolvedValue({ id: "q1" });
    await handleQuoteTool("pax8_quotes_create", { clientId: "c1", confirm: true });
    expect(mockPost).toHaveBeenCalledExactlyOnceWith(
      "quotes",
      { clientId: "c1" },
      undefined,
      "v2"
    );
  });

  it("refuses without confirm=true and never calls the client", async () => {
    const result = await handleQuoteTool("pax8_quotes_create", { clientId: "c1" });
    expect(result.isError).toBe(true);
    expect(mockPost).not.toHaveBeenCalled();
  });
});

describe("pax8_quotes_add_line_items", () => {
  const lineItems = [
    { productId: "p1", quantity: 1, price: 10, billingTerm: "Monthly", effectiveDate: "2026-01-01" },
  ];

  it("defaults type to Standard and posts when confirm=true", async () => {
    mockPost.mockResolvedValue({ id: "q1" });
    await handleQuoteTool("pax8_quotes_add_line_items", {
      quoteId: "q1",
      confirm: true,
      lineItems,
    });
    expect(mockPost).toHaveBeenCalledExactlyOnceWith(
      "quotes/q1/line-items",
      [{ ...lineItems[0], type: "Standard" }],
      undefined,
      "v2"
    );
  });

  it("refuses without confirm=true and never calls the client", async () => {
    const result = await handleQuoteTool("pax8_quotes_add_line_items", {
      quoteId: "q1",
      lineItems,
    });
    expect(result.isError).toBe(true);
    expect(mockPost).not.toHaveBeenCalled();
  });
});

describe("unknown quote tool", () => {
  it("returns an isError result naming the unknown tool", async () => {
    const result = await handleQuoteTool("pax8_not_a_real_tool", {});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe("Unknown quote tool: pax8_not_a_real_tool");
  });
});

describe("error propagation", () => {
  it("rejects the same way the underlying client call rejects (no internal try/catch)", async () => {
    mockGet.mockRejectedValue(new Error("Pax8 API 500"));
    await expect(handleQuoteTool("pax8_quotes_get", { quoteId: "q1" })).rejects.toThrow(
      "Pax8 API 500"
    );
  });
});
