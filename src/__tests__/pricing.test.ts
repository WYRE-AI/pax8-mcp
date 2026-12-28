import { describe, expect, it } from "vitest";
import { normalizeBuyRates, withBuyRates } from "../utils/pricing.js";

const payload = {
  content: [
    {
      billingTerm: "Monthly",
      commitmentTerm: "1-Year",
      commitmentTermInMonths: 12,
      type: "Volume",
      unitOfMeasurement: "Each",
      rates: [
        {
          partnerBuyRate: 10,
          suggestedRetailPrice: 15,
          startQuantityRange: 1,
          endQuantityRange: 10,
          chargeType: "Per Unit",
        },
        {
          partnerBuyRate: 8,
          suggestedRetailPrice: 12,
          startQuantityRange: 11,
          endQuantityRange: null,
          chargeType: "Per Unit",
        },
      ],
    },
  ],
};

describe("normalizeBuyRates", () => {
  it("computes margin from partner buy rate and suggested retail", () => {
    const rows = normalizeBuyRates(payload);
    expect(rows[0]).toMatchObject({
      billingTerm: "Monthly",
      partnerBuyRate: 10,
      suggestedRetailPrice: 15,
      margin: 5,
      marginPercent: 33.33,
    });
  });

  it("flags the quantity band that contains the requested seats", () => {
    const rows = normalizeBuyRates(payload, 12);
    expect(rows.map((row) => row.matchesQuantity)).toEqual([false, true]);
  });

  it("attaches buyRates beside the raw pricing payload", () => {
    const shaped = withBuyRates(payload, 1) as { buyRates: unknown[]; content: unknown[] };
    expect(shaped.content).toHaveLength(1);
    expect(shaped.buyRates).toHaveLength(2);
  });
});
