/**
 * Normalize Pax8 `GET /products/{id}/pricing` into buy-rate rows.
 *
 * The partner API returns partner cost (`partnerBuyRate`) and suggested
 * retail (`suggestedRetailPrice`) per billing term, commitment, and quantity
 * band. Company-specific rates require `companyId` on that request — this
 * helper only reshapes whatever the API returned.
 */

export interface BuyRateRow {
  billingTerm?: string;
  commitmentTerm?: string;
  commitmentTermInMonths?: number;
  pricingType?: string;
  unitOfMeasurement?: string;
  partnerBuyRate?: number;
  suggestedRetailPrice?: number;
  margin?: number;
  marginPercent?: number | null;
  startQuantityRange?: number;
  endQuantityRange?: number | null;
  chargeType?: string;
  matchesQuantity?: boolean;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function normalizeBuyRates(
  payload: unknown,
  quantity?: number
): BuyRateRow[] {
  if (!payload || typeof payload !== "object") return [];
  const content = (payload as { content?: unknown }).content;
  if (!Array.isArray(content)) return [];

  const rows: BuyRateRow[] = [];
  for (const item of content) {
    if (!item || typeof item !== "object") continue;
    const pricing = item as Record<string, unknown>;
    const rates = Array.isArray(pricing.rates) ? pricing.rates : [];
    for (const rate of rates) {
      if (!rate || typeof rate !== "object") continue;
      const row = rate as Record<string, unknown>;
      const buy =
        typeof row.partnerBuyRate === "number" ? row.partnerBuyRate : undefined;
      const retail =
        typeof row.suggestedRetailPrice === "number"
          ? row.suggestedRetailPrice
          : undefined;
      const start =
        typeof row.startQuantityRange === "number" ? row.startQuantityRange : 0;
      const end =
        typeof row.endQuantityRange === "number" ? row.endQuantityRange : null;
      const margin =
        buy !== undefined && retail !== undefined
          ? round2(retail - buy)
          : undefined;
      const marginPercent =
        buy !== undefined && retail !== undefined
          ? retail === 0
            ? null
            : round2(((retail - buy) / retail) * 100)
          : undefined;
      const matches =
        quantity === undefined
          ? undefined
          : quantity >= start && (end === null || quantity <= end);

      rows.push({
        billingTerm: asString(pricing.billingTerm),
        commitmentTerm: asString(pricing.commitmentTerm),
        commitmentTermInMonths:
          typeof pricing.commitmentTermInMonths === "number"
            ? pricing.commitmentTermInMonths
            : undefined,
        pricingType: asString(pricing.type),
        unitOfMeasurement: asString(pricing.unitOfMeasurement),
        partnerBuyRate: buy,
        suggestedRetailPrice: retail,
        margin,
        marginPercent,
        startQuantityRange: start,
        endQuantityRange: end,
        chargeType: asString(row.chargeType),
        ...(matches !== undefined ? { matchesQuantity: matches } : {}),
      });
    }
  }
  return rows;
}

export function withBuyRates(payload: unknown, quantity?: number): unknown {
  const buyRates = normalizeBuyRates(payload, quantity);
  if (payload && typeof payload === "object") {
    return { ...(payload as Record<string, unknown>), buyRates };
  }
  return { raw: payload, buyRates };
}
