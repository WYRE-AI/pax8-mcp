import { describe, expect, it } from "vitest";
import {
  CONDUIT_GRANT_ALIASES,
  allTools,
  canonicalTools,
  resolveToolName,
} from "../catalog.js";

const GRANT_NAMES = [
  "pax8-list-products",
  "pax8-lookup-product",
  "pax8-get-product-by-uuid",
  "pax8-list-subscriptions",
  "pax8-list-companies",
  "pax8-list-orders",
  "pax8-list-invoices",
];

describe("tool catalog", () => {
  it("lists every canonical tool without requiring navigation", () => {
    const names = canonicalTools().map((tool) => tool.name);
    expect(names).toContain("pax8_navigate");
    expect(names).toContain("pax8_companies_list");
    expect(names).toContain("pax8_products_lookup");
    expect(names).toContain("pax8_products_buy_rates");
    expect(names).toContain("pax8_subscriptions_history");
    expect(names).toContain("pax8_invoices_draft_items");
    expect(names).toContain("pax8_quotes_list");
    expect(new Set(names).size).toBe(names.length);
  });

  it("registers the seven Conduit grant names as aliases", () => {
    const names = allTools().map((tool) => tool.name);
    for (const grant of GRANT_NAMES) {
      expect(names).toContain(grant);
      expect(resolveToolName(grant)).toBe(CONDUIT_GRANT_ALIASES[grant]);
    }
  });

  it("does not copy MCP App metadata onto grant aliases", () => {
    const aliases = allTools().filter((tool) => tool.name.includes("-"));
    expect(aliases.every((tool) => tool._meta === undefined)).toBe(true);
  });
});
