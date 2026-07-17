/**
 * Iframe bridge + renderer for the Pax8 subscription card (MCP Apps, SEP-1865).
 *
 * Runs inside the host's sandboxed iframe. Uses the official MCP Apps client
 * (`App`) to receive the tool result from the host. The card is read-only —
 * it renders the subscription and never calls tools back.
 *
 * The server attaches a normalized `_card` payload to pax8_subscriptions_get
 * results (see src/card.builder.ts) so this renderer never needs to resolve
 * company/product UUIDs itself.
 *
 * Rendering uses DOM construction (no innerHTML) — product names, company
 * names, and statuses are untrusted marketplace data, so text only ever lands
 * in text nodes.
 *
 * White-label: the card is neutral by default (no vendor identity) and applies
 * an injected `window.__BRAND__` override (set by the MCP server via
 * MCP_BRAND_* env vars, or a gateway per-org) so the same card can render in
 * any operator's brand.
 */
import { App } from "@modelcontextprotocol/ext-apps";

interface Brand {
  name?: string;
  logoUrl?: string;
  primaryColor?: string;
  accentColor?: string;
  bg?: string;
  text?: string;
}
declare global {
  interface Window {
    __BRAND__?: Brand;
  }
}

/** Mirror of SubscriptionCard in src/card.builder.ts — keep in sync. */
interface SubscriptionCard {
  id: string;
  product: string;
  vendor?: string;
  company?: string;
  status?: string;
  quantity?: number;
  price?: number;
  billingTerm?: string;
  commitment?: string;
  startDate?: string;
  endDate?: string;
  billOnDate?: string;
}

const brand: Brand = window.__BRAND__ ?? {};
const brandName = brand.name ?? "";

// Apply any injected brand overrides onto the CSS custom properties.
function applyBrand(): void {
  const root = document.documentElement.style;
  if (brand.primaryColor) root.setProperty("--brand-primary", brand.primaryColor);
  if (brand.accentColor) root.setProperty("--brand-accent", brand.accentColor);
  if (brand.bg) root.setProperty("--brand-bg", brand.bg);
  if (brand.text) root.setProperty("--brand-text", brand.text);
}

const app = new App({ name: "Pax8 Subscription Card", version: "1.0.0" });

/** Create an element with a class and (safe, text-node) children. */
function el(
  tag: string,
  className = "",
  ...children: Array<Node | string | null>
): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const child of children) {
    if (child == null) continue;
    node.append(child); // strings become text nodes — never parsed as HTML
  }
  return node;
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function field(label: string, value: string | undefined): HTMLElement | null {
  if (!value) return null;
  return el(
    "div",
    "field",
    el("div", "field__label", label),
    el("div", "field__value", value),
  );
}

function badge(text: string | undefined, cls: string): HTMLElement | null {
  return text ? el("span", `badge ${cls}`, text) : null;
}

function render(s: SubscriptionCard): void {
  // Brand identity only renders when a brand was injected — the neutral
  // default shows just the subscription id/vendor context in the header.
  let brandId: HTMLElement | null = null;
  if (brandName || brand.logoUrl) {
    brandId = el("span", "brandid");
    if (brand.logoUrl) {
      const logo = document.createElement("img");
      logo.src = brand.logoUrl;
      logo.alt = brandName;
      logo.style.display = "inline-block";
      brandId.append(logo);
    }
    if (brandName) brandId.append(el("span", "brand", brandName));
  }

  const price =
    s.price != null
      ? `${s.price.toFixed(2)}${s.billingTerm ? ` / ${s.billingTerm}` : ""}`
      : undefined;

  const body = el(
    "div",
    "card__body",
    el("div", "brandrow", brandId, el("span", "subno", `#${s.id.slice(0, 8)} · Pax8`)),
    el("h1", "", s.product),
    s.vendor ? el("p", "vendor", s.vendor) : null,
    el("div", "badges", badge(s.status, "badge--status"), badge(s.billingTerm, "badge--term")),
    el(
      "div",
      "grid",
      field("Company", s.company),
      field("Quantity", s.quantity != null ? String(s.quantity) : undefined),
      field("Unit price", price),
      field("Commitment", s.commitment),
      field("Start date", s.startDate && fmtDate(s.startDate)),
      field("End date", s.endDate && fmtDate(s.endDate)),
      field("Next bill date", s.billOnDate && fmtDate(s.billOnDate)),
    ),
  );

  const root = document.getElementById("root")!;
  root.replaceChildren(el("div", "card", el("div", "card__bar"), body));
}

// pax8-mcp returns the subscription JSON directly and attaches the normalized
// card to pax8_subscriptions_get results as _card.
function extractCard(obj: unknown): SubscriptionCard | null {
  const card = (obj as { _card?: SubscriptionCard })?._card;
  return card && typeof card.id === "string" && typeof card.product === "string"
    ? card
    : null;
}

applyBrand();

// Must be set before connect() so the initial tool-result isn't missed.
app.ontoolresult = (result: { content?: Array<{ type: string; text?: string }> }) => {
  const payload = (result.content ?? []).find((c) => c.type === "text");
  if (!payload?.text) return;
  try {
    const card = extractCard(JSON.parse(payload.text));
    if (card) render(card);
  } catch {
    /* ignore malformed payloads */
  }
};

app.connect();
