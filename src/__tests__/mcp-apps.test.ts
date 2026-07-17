/**
 * MCP Apps (SEP-1865) contract tests — mirrors the checks an MCP Apps host
 * performs to render the subscription card:
 *   1. the renderable tool advertises the UI resource via _meta
 *   2. the ui:// resource lists and reads back as profile=mcp-app HTML
 *   3. buildSubscriptionCard normalizes a Pax8 subscription into the card
 *      payload the iframe renders from (ids resolved to display names)
 *
 * Note: the tests iterate the domain tool arrays directly rather than
 * importing src/index.ts, which starts a transport on import. The navigation
 * tools (pax8_navigate / pax8_back) are defined in index.ts without _meta.
 */

import { describe, it, expect, vi } from "vitest";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { companyTools } from "../domains/companies.js";
import { productTools } from "../domains/products.js";
import { subscriptionTools } from "../domains/subscriptions.js";
import { orderTools } from "../domains/orders.js";
import { invoiceTools } from "../domains/invoices.js";
import { listResources, readResource } from "../resources.js";
import {
  buildSubscriptionCard,
  applyBrandInjection,
  SUBSCRIPTION_CARD_RESOURCE_URI,
  MCP_APP_RESOURCE_MIME,
  type CardLookupClient,
} from "../card.builder.js";
import { SUBSCRIPTION_CARD_HTML } from "../generated/subscription-card-html.js";

const RENDERABLE_TOOLS = ["pax8_subscriptions_get"];

function getAllTools(): Tool[] {
  return [
    ...companyTools,
    ...productTools,
    ...subscriptionTools,
    ...orderTools,
    ...invoiceTools,
  ];
}

describe("MCP Apps subscription card", () => {
  describe("tool _meta advertisement", () => {
    it.each(RENDERABLE_TOOLS)("%s links the card via _meta", (name) => {
      const tool = getAllTools().find((t) => t.name === name);
      expect(tool).toBeDefined();
      // Canonical flat key (ext-apps RESOURCE_URI_META_KEY) …
      expect(tool?._meta?.["ui/resourceUri"]).toBe(SUBSCRIPTION_CARD_RESOURCE_URI);
      // … and the nested form registerAppTool also emits.
      expect((tool?._meta?.ui as { resourceUri?: string })?.resourceUri).toBe(
        SUBSCRIPTION_CARD_RESOURCE_URI
      );
    });

    it("no other tools carry UI metadata", () => {
      const others = getAllTools().filter(
        (t) => t._meta && !RENDERABLE_TOOLS.includes(t.name)
      );
      expect(others).toEqual([]);
    });
  });

  describe("ui:// resource", () => {
    it("is listed with the MCP Apps MIME type", () => {
      const card = listResources().find(
        (r) => r.uri === SUBSCRIPTION_CARD_RESOURCE_URI
      );
      expect(card?.mimeType).toBe(MCP_APP_RESOURCE_MIME);
    });

    it("reads back as profile=mcp-app HTML containing the card app", () => {
      const content = readResource(SUBSCRIPTION_CARD_RESOURCE_URI);
      expect(content.mimeType).toBe(MCP_APP_RESOURCE_MIME);
      // No MCP_BRAND_* env set → the embedded HTML is served byte-identical.
      expect(content.text).toBe(SUBSCRIPTION_CARD_HTML);
      expect(content.text).toContain("card__bar");
      // The injection marker survives the vite build, exactly once.
      expect(content.text.match(/BRAND_INJECT/g)).toHaveLength(1);
      // The vite build must have inlined the bridge script — a bare <script src>
      // would be unloadable from a resources/read HTML string.
      expect(content.text).not.toContain('src="./subscription-card.ts"');
    });

    it("serves neutral defaults with no vendor identity", () => {
      const { text } = readResource(SUBSCRIPTION_CARD_RESOURCE_URI);
      expect(text).not.toMatch(/WYRE/i);
      expect(text).not.toContain("00c9db"); // WYRE cyan
      expect(text).not.toContain("ede947"); // WYRE yellow
      expect(text).not.toContain("fonts.googleapis.com"); // no external fetches
    });

    it("injects MCP_BRAND_* env vars into the served HTML", () => {
      vi.stubEnv("MCP_BRAND_NAME", "Acme MSP");
      vi.stubEnv("MCP_BRAND_PRIMARY_COLOR", "#ff0000");
      try {
        const { text } = readResource(SUBSCRIPTION_CARD_RESOURCE_URI);
        expect(text).toContain(
          '<script>window.__BRAND__={"name":"Acme MSP","primaryColor":"#ff0000"}</script>'
        );
        expect(text).not.toContain("BRAND_INJECT");
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it("rejects unknown resource URIs", () => {
      expect(() => readResource("ui://pax8/nope.html")).toThrow(/Unknown resource/);
    });
  });

  describe("applyBrandInjection", () => {
    const html = SUBSCRIPTION_CARD_HTML;

    it("replaces the marker with an inline window.__BRAND__ script", () => {
      const out = applyBrandInjection(html, { name: "Acme", primaryColor: "#123456" });
      expect(out).toContain('window.__BRAND__={"name":"Acme","primaryColor":"#123456"}');
      expect(out).not.toContain("BRAND_INJECT");
    });

    it("escapes < so brand values cannot break out of the script tag", () => {
      const out = applyBrandInjection(html, { name: "</script><script>alert(1)" });
      expect(out).not.toContain("</script><script>alert(1)");
      expect(out).toContain("\\u003c/script>\\u003cscript>alert(1)");
    });

    it("returns the HTML unchanged for an empty brand", () => {
      expect(applyBrandInjection(html, {})).toBe(html);
      expect(applyBrandInjection(html, { name: "" })).toBe(html);
    });
  });

  describe("buildSubscriptionCard", () => {
    const subscription = {
      id: "5b74857f-b8a1-472e-b78a-c8ba79e4c374",
      companyId: "b7bb7a9d-3f9c-4b19-9821-2d59d1b18de3",
      productId: "6b3f2b1e-0af7-4b44-9db8-9a12e21556c4",
      quantity: 25,
      startDate: "2026-01-01",
      endDate: "2027-01-01",
      billOnDate: "2026-08-01",
      status: "Active",
      price: 12.5,
      billingTerm: "Monthly",
      commitment: { term: "1-Year", endDate: "2027-01-01" },
    };

    const mockGet = vi.fn(async (path: string) => {
      if (path.startsWith("companies/")) return { id: "b7bb", name: "Acme Corp" };
      if (path.startsWith("products/"))
        return { id: "6b3f", name: "Microsoft 365 Business Premium", vendorName: "Microsoft" };
      throw new Error(`unexpected path ${path}`);
    });
    const client: CardLookupClient = { get: mockGet };

    it("resolves company and product ids to display names", async () => {
      const card = await buildSubscriptionCard(subscription, client);
      expect(card).toEqual({
        id: "5b74857f-b8a1-472e-b78a-c8ba79e4c374",
        product: "Microsoft 365 Business Premium",
        vendor: "Microsoft",
        company: "Acme Corp",
        status: "Active",
        quantity: 25,
        price: 12.5,
        billingTerm: "Monthly",
        commitment: "1-Year",
        startDate: "2026-01-01",
        endDate: "2027-01-01",
        billOnDate: "2026-08-01",
      });
    });

    it("accepts the flat commitmentTerm variant", async () => {
      const { commitment: _commitment, ...rest } = subscription;
      const card = await buildSubscriptionCard(
        { ...rest, commitmentTerm: "3-Year" },
        client
      );
      expect(card?.commitment).toBe("3-Year");
    });

    it("falls back to raw ids when lookups fail (card is best-effort)", async () => {
      const failing: CardLookupClient = {
        get: vi.fn(async () => {
          throw new Error("Pax8 500");
        }),
      };
      const card = await buildSubscriptionCard(subscription, failing);
      expect(card?.product).toBe(subscription.productId);
      expect(card?.company).toBe(subscription.companyId);
      expect(card?.status).toBe("Active");
    });

    it("omits fields the payload does not carry", async () => {
      const card = await buildSubscriptionCard(
        { id: "sub-1", status: "Trial" },
        client
      );
      expect(card).toEqual({ id: "sub-1", product: "Subscription", status: "Trial" });
    });

    it("returns null for payloads that are not a subscription", async () => {
      expect(await buildSubscriptionCard({}, client)).toBeNull();
      expect(await buildSubscriptionCard({ id: 42 }, client)).toBeNull();
      expect(await buildSubscriptionCard({ quantity: 5 }, client)).toBeNull();
    });
  });
});
