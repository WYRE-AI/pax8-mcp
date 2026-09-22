import { describe, expect, it } from "vitest";
import { normalizeProvisioning } from "../domains/orders.js";

describe("normalizeProvisioning", () => {
  it("turns a key/value object into Pax8 {key, values[]} entries", () => {
    expect(
      normalizeProvisioning({
        msDomain: "contoso",
        seats: ["1", "2"],
      })
    ).toEqual([
      { key: "msDomain", values: ["contoso"] },
      { key: "seats", values: ["1", "2"] },
    ]);
  });

  it("leaves an already-shaped array untouched", () => {
    const details = [{ key: "msDomain", values: ["contoso"] }];
    expect(normalizeProvisioning(details)).toBe(details);
  });
});
