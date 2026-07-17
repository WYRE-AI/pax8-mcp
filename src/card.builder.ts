/**
 * Subscription-card payload builder for the MCP Apps (SEP-1865) UI surface.
 *
 * pax8_subscriptions_get results get a normalized `_card` object attached
 * (see domains/subscriptions.ts) that the ui:// subscription card renders
 * from. The card is progressive enhancement: every step here is best-effort,
 * and a null return simply means the host renders no card while the JSON
 * payload is unchanged.
 */

export const SUBSCRIPTION_CARD_RESOURCE_URI = "ui://pax8/subscription-card.html";

/** MCP Apps resource MIME (RESOURCE_MIME_TYPE in @modelcontextprotocol/ext-apps). */
export const MCP_APP_RESOURCE_MIME = "text/html;profile=mcp-app";

/**
 * Tool `_meta` advertising the card. Carries both the canonical flat key
 * (RESOURCE_URI_META_KEY in ext-apps) and the nested form ext-apps'
 * registerAppTool emits, so any MCP Apps host revision finds it.
 */
export const SUBSCRIPTION_CARD_META = {
  "ui/resourceUri": SUBSCRIPTION_CARD_RESOURCE_URI,
  ui: { resourceUri: SUBSCRIPTION_CARD_RESOURCE_URI },
} as const;

/** Mirror of Brand in ui/subscription-card.ts — keep in sync. */
export interface CardBrand {
  name?: string;
  logoUrl?: string;
  primaryColor?: string;
  accentColor?: string;
  bg?: string;
  text?: string;
}

/** The BRAND_INJECT comment marker baked into the card HTML (see ui/index.html). */
const BRAND_INJECT_RE = /<!--\s*BRAND_INJECT:[\s\S]*?-->/;

/**
 * Serve-time brand injection: replace the BRAND_INJECT marker with an inline
 * `window.__BRAND__` script so self-hosters can theme the card without
 * rebuilding the bundle. An empty brand returns the HTML unchanged (the card
 * renders its neutral defaults). `<` is escaped so brand values can never
 * break out of the script tag.
 */
export function applyBrandInjection(html: string, brand: CardBrand): string {
  if (!brand || Object.values(brand).every((v) => !v)) return html;
  const json = JSON.stringify(brand).replace(/</g, "\\u003c");
  return html.replace(BRAND_INJECT_RE, `<script>window.__BRAND__=${json}</script>`);
}

/**
 * Resolve brand overrides from MCP_BRAND_* environment variables. Guarded for
 * runtimes without `process`, where this returns an empty brand and the card
 * serves its neutral defaults.
 */
export function resolveBrandFromEnv(): CardBrand {
  if (typeof process === "undefined" || !process.env) return {};
  const env = process.env;
  const brand: CardBrand = {};
  if (env.MCP_BRAND_NAME) brand.name = env.MCP_BRAND_NAME;
  if (env.MCP_BRAND_LOGO_URL) brand.logoUrl = env.MCP_BRAND_LOGO_URL;
  if (env.MCP_BRAND_PRIMARY_COLOR) brand.primaryColor = env.MCP_BRAND_PRIMARY_COLOR;
  if (env.MCP_BRAND_ACCENT_COLOR) brand.accentColor = env.MCP_BRAND_ACCENT_COLOR;
  if (env.MCP_BRAND_BG) brand.bg = env.MCP_BRAND_BG;
  if (env.MCP_BRAND_TEXT) brand.text = env.MCP_BRAND_TEXT;
  return brand;
}

/** Mirror of SubscriptionCard in ui/subscription-card.ts — keep in sync. */
export interface SubscriptionCard {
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

/** The slice of the Pax8 client the builder needs (see utils/client.ts). */
export interface CardLookupClient {
  get(path: string, params?: Record<string, string>): Promise<unknown>;
}

/** Return a trimmed non-empty string, or undefined. */
function str(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

/**
 * Best-effort name lookup: Pax8 subscription payloads carry only companyId /
 * productId UUIDs, so display names are resolved server-side via the same
 * single-entity GETs the companies/products domains already use. A failed
 * lookup falls back to the raw id so the card still renders.
 */
async function resolveName(
  client: CardLookupClient,
  path: string
): Promise<Record<string, unknown> | null> {
  try {
    const entity = await client.get(path);
    return entity && typeof entity === "object"
      ? (entity as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Build the renderable card from a pax8_subscriptions_get payload. Company
 * and product ids are resolved to display names best-effort; any failure
 * degrades the card (raw ids) or drops it (null) without ever affecting the
 * tool result.
 */
export async function buildSubscriptionCard(
  subscription: Record<string, unknown>,
  client: CardLookupClient
): Promise<SubscriptionCard | null> {
  const id = str(subscription?.id);
  if (!id) return null;

  const companyId = str(subscription.companyId);
  const productId = str(subscription.productId);
  const [company, product] = await Promise.all([
    companyId ? resolveName(client, `companies/${companyId}`) : null,
    productId ? resolveName(client, `products/${productId}`) : null,
  ]);

  const card: SubscriptionCard = {
    id,
    product: str(product?.name) ?? productId ?? "Subscription",
  };

  const vendor = str(product?.vendorName);
  const companyName = str(company?.name) ?? companyId;
  if (vendor) card.vendor = vendor;
  if (companyName) card.company = companyName;
  if (str(subscription.status)) card.status = str(subscription.status);
  if (typeof subscription.quantity === "number") card.quantity = subscription.quantity;
  if (typeof subscription.price === "number") card.price = subscription.price;
  if (str(subscription.billingTerm)) card.billingTerm = str(subscription.billingTerm);

  // Commitment appears as a nested { term } object or a flat commitmentTerm
  // string depending on the endpoint revision — accept either.
  const commitment =
    str((subscription.commitment as Record<string, unknown> | undefined)?.term) ??
    str(subscription.commitmentTerm);
  if (commitment) card.commitment = commitment;

  if (str(subscription.startDate)) card.startDate = str(subscription.startDate);
  if (str(subscription.endDate)) card.endDate = str(subscription.endDate);
  if (str(subscription.billOnDate)) card.billOnDate = str(subscription.billOnDate);

  return card;
}
