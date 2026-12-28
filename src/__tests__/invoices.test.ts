/**
 * Handler-invocation tests for handleInvoiceTool -- previously zero test
 * coverage. Mocks utils/client.js's getClient so each test asserts the
 * exact outbound path/params each tool builds.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { handleInvoiceTool } from "../domains/invoices.js";
import { getClient } from "../utils/client.js";

vi.mock("../utils/client.js", () => ({ getClient: vi.fn() }));

const mockGet = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getClient).mockReturnValue({ get: mockGet } as unknown as ReturnType<typeof getClient>);
});

describe("pax8_invoices_list", () => {
  it("sends no params when none are given", async () => {
    mockGet.mockResolvedValue({ content: [] });
    await handleInvoiceTool("pax8_invoices_list", {});
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("invoices", { page: "0", size: "50" });
  });

  it("stringifies page/size, normalizes the invoiceDateStart/End aliases to invoiceDateRangeStart/End, and forwards every other filter field", async () => {
    mockGet.mockResolvedValue({ content: [] });
    await handleInvoiceTool("pax8_invoices_list", {
      page: 3,
      size: 100,
      companyId: "c1",
      invoiceDateStart: "2026-01-01",
      invoiceDateEnd: "2026-12-31",
      status: "Unpaid",
      sort: "invoiceDate,desc",
    });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("invoices", {
      page: "3",
      size: "100",
      companyId: "c1",
      invoiceDateRangeStart: "2026-01-01",
      invoiceDateRangeEnd: "2026-12-31",
      status: "Unpaid",
      sort: "invoiceDate,desc",
    });
  });
});

describe("pax8_invoices_get", () => {
  it("GETs the exact invoice id", async () => {
    mockGet.mockResolvedValue({ id: "inv1" });
    await handleInvoiceTool("pax8_invoices_get", { invoiceId: "inv1" });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("invoices/inv1");
  });
});

describe("pax8_invoices_items", () => {
  it("GETs the invoice's items sub-path with page/size params", async () => {
    mockGet.mockResolvedValue({ content: [] });
    await handleInvoiceTool("pax8_invoices_items", { invoiceId: "inv1", page: 0, size: 50 });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("invoices/inv1/items", {
      page: "0",
      size: "50",
    });
  });

  it("defaults to page=0/size=50 when page/size are omitted", async () => {
    mockGet.mockResolvedValue({ content: [] });
    await handleInvoiceTool("pax8_invoices_items", { invoiceId: "inv1" });
    expect(mockGet).toHaveBeenCalledExactlyOnceWith("invoices/inv1/items", {
      page: "0",
      size: "50",
    });
  });
});

describe("unknown invoice tool", () => {
  it("returns an isError result naming the unknown tool", async () => {
    const result = await handleInvoiceTool("pax8_not_a_real_tool", {});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe("Unknown invoice tool: pax8_not_a_real_tool");
  });
});
