import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  handleSubscriptionTool,
  planSubscriptionUpdate,
  subscriptionUpdateBody,
} from "../domains/subscriptions.js";
import {
  handleOrderTool,
  normalizeProvisioning,
  planOrderCreate,
} from "../domains/orders.js";

const SUB_ID = "04814f37-bef0-48b7-b388-c04a1e31f889";
const COMPANY_ID = "f7fc273a-8d86-45c9-a26f-ffd42416adda";
const PRODUCT_ID = "aaaee3f2-262c-47a4-b0e6-f9ce8b54fcd7";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function tokenResponse(): Response {
  return jsonResponse({
    access_token: "test-token",
    expires_in: 3600,
    token_type: "Bearer",
  });
}

function activeSubscription(quantity: number, extra: Record<string, unknown> = {}) {
  return {
    id: SUB_ID,
    quantity,
    status: "Active",
    startDate: "2020-01-01T00:00:00.000Z",
    ...extra,
  };
}

describe("planSubscriptionUpdate", () => {
  it("refuses when confirm is not boolean true", () => {
    const refused = planSubscriptionUpdate({
      subscriptionId: SUB_ID,
      confirm: "true",
      increaseBy: 1,
    });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.message).toMatch(/confirm=true/);
  });

  it("refuses price changes", () => {
    const refused = planSubscriptionUpdate({
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      price: 10,
    });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.message).toMatch(/price/);
  });

  it("refuses increaseBy and quantity together", () => {
    const refused = planSubscriptionUpdate({
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      quantity: 5,
    });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.message).toMatch(/not both/);
  });

  it("refuses quantity 0", () => {
    const refused = planSubscriptionUpdate({
      subscriptionId: SUB_ID,
      confirm: true,
      quantity: 0,
    });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.message).toMatch(/at least 1/);
  });

  it("refuses a non-positive increaseBy", () => {
    expect(
      planSubscriptionUpdate({
        subscriptionId: SUB_ID,
        confirm: true,
        increaseBy: 0,
      }).ok
    ).toBe(false);
    expect(
      planSubscriptionUpdate({
        subscriptionId: SUB_ID,
        confirm: true,
        increaseBy: 1.5,
      }).ok
    ).toBe(false);
  });

  it("accepts an expected current quantity and rejects an invalid value", () => {
    expect(
      planSubscriptionUpdate({
        subscriptionId: SUB_ID,
        confirm: true,
        increaseBy: 1,
        expectedQuantity: 4,
      }).ok
    ).toBe(true);
    expect(
      planSubscriptionUpdate({
        subscriptionId: SUB_ID,
        confirm: true,
        increaseBy: 1,
        expectedQuantity: 4.5,
      }).ok
    ).toBe(false);
    expect(
      planSubscriptionUpdate({
        subscriptionId: SUB_ID,
        confirm: true,
        increaseBy: 1,
        expectedQuantity: -1,
      }).ok
    ).toBe(false);
  });

  it("does not treat the string true as allowDecrease", () => {
    const planned = planSubscriptionUpdate({
      subscriptionId: SUB_ID,
      confirm: true,
      quantity: 2,
      allowDecrease: "true",
    });
    expect(planned.ok).toBe(true);
    if (planned.ok) expect(planned.plan.allowDecrease).toBe(false);
  });
});

describe("subscriptionUpdateBody", () => {
  const plan = (overrides: Record<string, unknown> = {}) => {
    const planned = planSubscriptionUpdate({
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      ...overrides,
    });
    if (!planned.ok) throw new Error(planned.message);
    return planned.plan;
  };

  it("adds increaseBy to the current quantity", () => {
    const update = subscriptionUpdateBody(activeSubscription(4), plan());
    expect(update).toEqual({ ok: true, body: { quantity: 5 } });
  });

  it("refuses an increase when the expected quantity differs from the current quantity", () => {
    const update = subscriptionUpdateBody(
      activeSubscription(5),
      plan({ expectedQuantity: 4 })
    );
    expect(update.ok).toBe(false);
    if (!update.ok) {
      expect(update.message).toMatch(/Current quantity is 5, not the expected 4/);
    }
  });

  it("refuses a decrease unless allowDecrease is true", () => {
    const blocked = subscriptionUpdateBody(
      activeSubscription(5),
      plan({ increaseBy: undefined, quantity: 3 })
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.message).toMatch(/decrease/);

    const allowed = subscriptionUpdateBody(
      activeSubscription(5),
      plan({ increaseBy: undefined, quantity: 3, allowDecrease: true })
    );
    expect(allowed).toEqual({ ok: true, body: { quantity: 3 } });
  });

  it("refuses a quantity below 1 even when a decrease was requested", () => {
    const update = subscriptionUpdateBody(activeSubscription(2), {
      subscriptionId: SUB_ID,
      absoluteQuantity: 0,
      allowDecrease: true,
      extra: {},
    });
    expect(update.ok).toBe(false);
    if (!update.ok) expect(update.message).toMatch(/below 1/);
  });

  it("refuses cancelled and future-dated subscriptions", () => {
    const cancelled = subscriptionUpdateBody(
      activeSubscription(4, { status: "Cancelled" }),
      plan()
    );
    expect(cancelled.ok).toBe(false);
    if (!cancelled.ok) expect(cancelled.message).toMatch(/Cancelled/);

    const future = subscriptionUpdateBody(
      activeSubscription(4, { startDate: "2999-01-01T00:00:00.000Z" }),
      plan(),
      new Date("2026-01-01T00:00:00.000Z")
    );
    expect(future.ok).toBe(false);
    if (!future.ok) expect(future.message).toMatch(/future/);
  });

  it("sends billing term without repeating an unchanged quantity", () => {
    const update = subscriptionUpdateBody(
      activeSubscription(4),
      plan({ increaseBy: undefined, billingTerm: "Annual" })
    );
    expect(update).toEqual({ ok: true, body: { billingTerm: "Annual" } });
  });

  it("reports an unchanged quantity instead of calling Pax8", () => {
    const update = subscriptionUpdateBody(
      activeSubscription(4),
      plan({ increaseBy: undefined, quantity: 4 })
    );
    expect(update.ok).toBe(false);
    if (!update.ok) expect(update.message).toMatch(/already 4/);
  });
});

describe("pax8_subscriptions_update", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    process.env.PAX8_CLIENT_ID = "client";
    process.env.PAX8_CLIENT_SECRET = "secret";
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.PAX8_CLIENT_ID;
    delete process.env.PAX8_CLIENT_SECRET;
  });

  it("buys one more seat and PUTs the new total", async () => {
    fetchMock
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(jsonResponse(activeSubscription(4)))
      .mockResolvedValueOnce(jsonResponse(activeSubscription(5)));

    const result = await handleSubscriptionTool("pax8_subscriptions_update", {
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
    });

    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text).quantity).toBe(5);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const getCall = fetchMock.mock.calls[1];
    expect(getCall[0]).toBe(`https://api.pax8.com/v1/subscriptions/${SUB_ID}`);
    expect(getCall[1].method).toBe("GET");

    const putCall = fetchMock.mock.calls[2];
    expect(putCall[0]).toBe(`https://api.pax8.com/v1/subscriptions/${SUB_ID}`);
    expect(putCall[1].method).toBe("PUT");
    expect(JSON.parse(putCall[1].body)).toEqual({ quantity: 5 });
    expect(putCall[1].headers.Authorization).toBe("Bearer test-token");
  });

  it("does not call Pax8 when confirm is missing", async () => {
    const result = await handleSubscriptionTool("pax8_subscriptions_update", {
      subscriptionId: SUB_ID,
      increaseBy: 1,
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/confirm=true/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not PUT when the expected quantity differs from the current quantity", async () => {
    fetchMock
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(jsonResponse(activeSubscription(5)));

    const result = await handleSubscriptionTool(
      "pax8_subscriptions_update",
      {
        subscriptionId: SUB_ID,
        confirm: true,
        increaseBy: 1,
        expectedQuantity: 4,
      }
    );

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(
      /Current quantity is 5, not the expected 4/
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1].method).toBe("GET");
  });

  it("does not PUT when the new quantity would decrease seats", async () => {
    fetchMock
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(jsonResponse(activeSubscription(5)));

    const result = await handleSubscriptionTool("pax8_subscriptions_update", {
      subscriptionId: SUB_ID,
      confirm: true,
      quantity: 2,
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/decrease/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("surfaces a Pax8 422 from the quantity update", async () => {
    fetchMock
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(jsonResponse(activeSubscription(2)))
      .mockResolvedValueOnce(
        jsonResponse({ message: "Invalid Subscription Update" }, 422)
      );

    await expect(
      handleSubscriptionTool("pax8_subscriptions_update", {
        subscriptionId: SUB_ID,
        confirm: true,
        increaseBy: 1,
      })
    ).rejects.toThrow(/PUT \/subscriptions\/.*\(422\)/);
  });
});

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

describe("planOrderCreate", () => {
  it("requires confirm unless the order is a mock validation", () => {
    const refused = planOrderCreate({
      companyId: COMPANY_ID,
      lineItems: [
        { productId: PRODUCT_ID, quantity: 1, billingTerm: "Monthly" },
      ],
    });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.message).toMatch(/confirm=true/);

    const mock = planOrderCreate({
      companyId: COMPANY_ID,
      isMock: true,
      lineItems: [
        { productId: PRODUCT_ID, quantity: 1, billingTerm: "Monthly" },
      ],
    });
    expect(mock.ok).toBe(true);
    if (mock.ok) expect(mock.order.isMock).toBe(true);
  });

  it("rejects an empty line list and a non-positive quantity", () => {
    expect(
      planOrderCreate({
        companyId: COMPANY_ID,
        confirm: true,
        lineItems: [],
      }).ok
    ).toBe(false);
    expect(
      planOrderCreate({
        companyId: COMPANY_ID,
        confirm: true,
        lineItems: [
          { productId: PRODUCT_ID, quantity: -1, billingTerm: "Monthly" },
        ],
      }).ok
    ).toBe(false);
  });
});

describe("pax8_orders_create", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    process.env.PAX8_CLIENT_ID = "client";
    process.env.PAX8_CLIENT_SECRET = "secret";
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.PAX8_CLIENT_ID;
    delete process.env.PAX8_CLIENT_SECRET;
  });

  it("posts a confirmed order with lineItemNumber and provisioning details", async () => {
    fetchMock
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        jsonResponse({ id: "order-1", companyId: COMPANY_ID, lineItems: [] })
      );

    const result = await handleOrderTool("pax8_orders_create", {
      companyId: COMPANY_ID,
      confirm: true,
      lineItems: [
        {
          productId: PRODUCT_ID,
          quantity: 2,
          billingTerm: "Monthly",
          provisioningDetails: { msDomain: "contoso" },
        },
      ],
    });

    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text).id).toBe("order-1");

    const postCall = fetchMock.mock.calls[1];
    expect(postCall[0]).toBe("https://api.pax8.com/v1/orders");
    expect(postCall[1].method).toBe("POST");
    expect(JSON.parse(postCall[1].body)).toEqual({
      companyId: COMPANY_ID,
      lineItems: [
        {
          productId: PRODUCT_ID,
          quantity: 2,
          billingTerm: "Monthly",
          lineItemNumber: 1,
          provisioningDetails: [{ key: "msDomain", values: ["contoso"] }],
        },
      ],
    });
  });

  it("validates with isMock and does not require confirm", async () => {
    fetchMock
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(jsonResponse({ id: "mock-order" }));

    const result = await handleOrderTool("pax8_orders_create", {
      companyId: COMPANY_ID,
      isMock: true,
      lineItems: [
        { productId: PRODUCT_ID, quantity: 1, billingTerm: "Annual" },
      ],
    });

    expect(result.isError).toBeUndefined();
    expect(fetchMock.mock.calls[1][0]).toBe(
      "https://api.pax8.com/v1/orders?isMock=true"
    );
  });

  it("does not call Pax8 when confirm is missing", async () => {
    const result = await handleOrderTool("pax8_orders_create", {
      companyId: COMPANY_ID,
      lineItems: [
        { productId: PRODUCT_ID, quantity: 1, billingTerm: "Monthly" },
      ],
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/confirm=true/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces a Pax8 422 from order creation", async () => {
    fetchMock
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(jsonResponse({ message: "Invalid order" }, 422));

    await expect(
      handleOrderTool("pax8_orders_create", {
        companyId: COMPANY_ID,
        confirm: true,
        lineItems: [
          { productId: PRODUCT_ID, quantity: 1, billingTerm: "Monthly" },
        ],
      })
    ).rejects.toThrow(/POST \/orders \(422\)/);
  });
});
