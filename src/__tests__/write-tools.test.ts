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
import { runWithCredentials } from "../utils/client.js";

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
    currentSubscriptionId: SUB_ID,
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

  it("keeps confirmed price changes from main and rejects an invalid price", () => {
    const planned = planSubscriptionUpdate({
      subscriptionId: SUB_ID,
      confirm: true,
      price: 10,
    });
    expect(planned.ok).toBe(true);
    if (planned.ok) expect(planned.plan.extra).toEqual({ price: 10 });
    expect(
      planSubscriptionUpdate({
        subscriptionId: SUB_ID,
        confirm: true,
        price: -1,
      }).ok
    ).toBe(false);
    expect(
      planSubscriptionUpdate({ subscriptionId: SUB_ID, price: 10 }).ok
    ).toBe(false);
  });

  it("requires expectedQuantity when increaseBy is used", () => {
    const refused = planSubscriptionUpdate({
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
    });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.message).toMatch(/expectedQuantity/);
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
        expectedCurrentSubscriptionId: SUB_ID,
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
    const args: Record<string, unknown> = {
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      ...overrides,
    };
    if (args.increaseBy !== undefined && args.expectedQuantity === undefined) {
      args.expectedQuantity = 4;
    }
    if (
      args.increaseBy !== undefined &&
      args.expectedCurrentSubscriptionId === undefined
    ) {
      args.expectedCurrentSubscriptionId = SUB_ID;
    }
    const planned = planSubscriptionUpdate(args);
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

  it("checks expectedQuantity on a term-only update", () => {
    const mismatch = subscriptionUpdateBody(
      activeSubscription(5),
      plan({ increaseBy: undefined, billingTerm: "Annual", expectedQuantity: 4 })
    );
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) {
      expect(mismatch.message).toMatch(/Current quantity is 5, not the expected 4/);
    }

    const match = subscriptionUpdateBody(
      activeSubscription(4),
      plan({ increaseBy: undefined, billingTerm: "Annual", expectedQuantity: 4 })
    );
    expect(match).toEqual({ ok: true, body: { billingTerm: "Annual" } });

    const missing = subscriptionUpdateBody(
      { id: SUB_ID, status: "Active", startDate: "2020-01-01T00:00:00.000Z" },
      plan({ increaseBy: undefined, startDate: "2027-01-01", expectedQuantity: 4 })
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.message).toMatch(/missing or not a number/);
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
      expectedQuantity: 4,
      expectedCurrentSubscriptionId: SUB_ID,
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
        expectedCurrentSubscriptionId: SUB_ID,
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
        expectedQuantity: 2,
        expectedCurrentSubscriptionId: SUB_ID,
      })
    ).rejects.toThrow(/PUT \/subscriptions\/.*\(422\)/);
  });

  it("does not PUT a term-only update when expectedQuantity differs", async () => {
    fetchMock
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(jsonResponse(activeSubscription(5)));

    const result = await handleSubscriptionTool("pax8_subscriptions_update", {
      subscriptionId: SUB_ID,
      confirm: true,
      billingTerm: "Annual",
      expectedQuantity: 4,
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(
      /Current quantity is 5, not the expected 4/
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("refuses a retried increaseBy after the first purchase committed", async () => {
    fetchMock
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(jsonResponse(activeSubscription(5)));

    const result = await handleSubscriptionTool("pax8_subscriptions_update", {
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      expectedQuantity: 4,
      expectedCurrentSubscriptionId: SUB_ID,
    });

    expect(result.isError).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("serializes concurrent increases on the same subscription", async () => {
    let quantity = 4;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) return tokenResponse();
      if (init?.method === "PUT") {
        quantity = JSON.parse(String(init.body)).quantity;
        return jsonResponse(activeSubscription(quantity));
      }
      const seen = quantity;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return jsonResponse(activeSubscription(seen));
    });

    await Promise.all([
      handleSubscriptionTool("pax8_subscriptions_update", {
        subscriptionId: SUB_ID,
        confirm: true,
        increaseBy: 1,
        expectedQuantity: 4,
        expectedCurrentSubscriptionId: SUB_ID,
      }),
      handleSubscriptionTool("pax8_subscriptions_update", {
        subscriptionId: SUB_ID,
        confirm: true,
        increaseBy: 1,
        expectedQuantity: 4,
        expectedCurrentSubscriptionId: SUB_ID,
      }),
    ]);

    const puts = fetchMock.mock.calls.filter((c) => c[1]?.method === "PUT");
    expect(puts).toHaveLength(1);
    expect(quantity).toBe(5);
  });

  it("does not call Pax8 when the caller already cancelled", async () => {
    const controller = new AbortController();
    controller.abort();

    const result = await handleSubscriptionTool(
      "pax8_subscriptions_update",
      {
        subscriptionId: SUB_ID,
        confirm: true,
        increaseBy: 1,
        expectedQuantity: 4,
        expectedCurrentSubscriptionId: SUB_ID,
      },
      controller.signal
    );

    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text).error.code).toBe("aborted");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not call Pax8 when a queued caller cancels while waiting", async () => {
    let releaseGet: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseGet = resolve;
    });
    let quantity = 4;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) return tokenResponse();
      if (init?.method === "PUT") {
        quantity = JSON.parse(String(init.body)).quantity;
        return jsonResponse(activeSubscription(quantity));
      }
      await gate;
      return jsonResponse(activeSubscription(quantity));
    });

    const first = handleSubscriptionTool("pax8_subscriptions_update", {
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      expectedQuantity: 4,
      expectedCurrentSubscriptionId: SUB_ID,
    });
    const controller = new AbortController();
    const queued = handleSubscriptionTool(
      "pax8_subscriptions_update",
      {
        subscriptionId: SUB_ID,
        confirm: true,
        increaseBy: 1,
        expectedQuantity: 4,
        expectedCurrentSubscriptionId: SUB_ID,
      },
      controller.signal
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    controller.abort();
    releaseGet();

    const [firstResult, queuedResult] = await Promise.all([first, queued]);
    expect(firstResult.isError).toBeUndefined();
    expect(queuedResult.isError).toBe(true);
    expect(JSON.parse(queuedResult.content[0].text).error.code).toBe("aborted");
    const puts = fetchMock.mock.calls.filter((c) => c[1]?.method === "PUT");
    expect(puts).toHaveLength(1);
    expect(quantity).toBe(5);
  });

  it("does not PUT when the caller cancels while the GET is in flight", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) return tokenResponse();
      if (init?.method === "PUT") return jsonResponse(activeSubscription(5));
      controller.abort();
      return jsonResponse(activeSubscription(4));
    });

    const result = await handleSubscriptionTool(
      "pax8_subscriptions_update",
      {
        subscriptionId: SUB_ID,
        confirm: true,
        increaseBy: 1,
        expectedQuantity: 4,
        expectedCurrentSubscriptionId: SUB_ID,
      },
      controller.signal
    );

    expect(result.isError).toBe(true);
    const error = JSON.parse(result.content[0].text).error;
    expect(error.code).toBe("aborted");
    expect(typeof error.message).toBe("string");
    expect(fetchMock.mock.calls.some((c) => c[1]?.method === "GET")).toBe(true);
    expect(fetchMock.mock.calls.filter((c) => c[1]?.method === "PUT")).toHaveLength(0);
  });

  it("refuses a retried increaseBy after the purchase committed and a decrease restored the count", async () => {
    // Purchase moved the lineage to a new record; a later decrease restored
    // quantity 4 but created yet another record.
    fetchMock
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        jsonResponse(activeSubscription(4, { currentSubscriptionId: "rec-after-decrease" }))
      );

    const result = await handleSubscriptionTool("pax8_subscriptions_update", {
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      expectedQuantity: 4,
      expectedCurrentSubscriptionId: SUB_ID,
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/not the expected/);
    expect(fetchMock.mock.calls.filter((c) => c[1]?.method === "PUT")).toHaveLength(0);
  });

  it("requires expectedCurrentSubscriptionId when increaseBy is used", () => {
    const refused = planSubscriptionUpdate({
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      expectedQuantity: 4,
    });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.message).toMatch(/expectedCurrentSubscriptionId/);
  });

  it("does not PUT when the caller cancels while the token is refreshed before the PUT", async () => {
    const controller = new AbortController();
    let tokenCalls = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) {
        tokenCalls += 1;
        if (tokenCalls === 2) {
          // The PUT needs a fresh token; the caller cancels during that refresh.
          controller.abort();
        }
        // expires_in 0 makes the cached token expire immediately, so the PUT
        // has to refresh it.
        return jsonResponse({
          access_token: "test-token",
          expires_in: 0,
          token_type: "Bearer",
        });
      }
      if (init?.method === "PUT") return jsonResponse(activeSubscription(5));
      return jsonResponse(activeSubscription(4));
    });

    const result = await handleSubscriptionTool(
      "pax8_subscriptions_update",
      {
        subscriptionId: SUB_ID,
        confirm: true,
        increaseBy: 1,
        expectedQuantity: 4,
        expectedCurrentSubscriptionId: SUB_ID,
      },
      controller.signal
    );

    expect(tokenCalls).toBe(2);
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text).error.code).toBe("aborted");
    expect(fetchMock.mock.calls.filter((c) => c[1]?.method === "PUT")).toHaveLength(0);
  });

  it("does not let one tenant's stalled update delay another tenant's update", async () => {
    let releaseStalled: () => void = () => undefined;
    const stalled = new Promise<void>((resolve) => {
      releaseStalled = resolve;
    });
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        if (body.client_id === "tenant-a") await stalled;
        return tokenResponse();
      }
      if (init?.method === "PUT") return jsonResponse(activeSubscription(5));
      return jsonResponse(activeSubscription(4));
    });
    const args = {
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      expectedQuantity: 4,
      expectedCurrentSubscriptionId: SUB_ID,
    };

    const tenantA = runWithCredentials(
      { clientId: "tenant-a", clientSecret: "a" },
      () => handleSubscriptionTool("pax8_subscriptions_update", args)
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    const tenantB = runWithCredentials(
      { clientId: "tenant-b", clientSecret: "b" },
      () => handleSubscriptionTool("pax8_subscriptions_update", args)
    );
    const bResult = await Promise.race([
      tenantB,
      new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), 1000)),
    ]);
    releaseStalled();
    await tenantA;

    expect(bResult).not.toBe("timeout");
    expect((bResult as { isError?: boolean }).isError).toBeUndefined();
  });

  it("reports an unknown outcome when the PUT fails after dispatch and the caller cancelled", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) return tokenResponse();
      if (init?.method === "PUT") {
        // The PUT was dispatched; the caller cancels and the response is lost.
        expect(init.signal ?? null).toBeNull();
        controller.abort();
        throw new TypeError("terminated");
      }
      return jsonResponse(activeSubscription(4));
    });

    const result = await handleSubscriptionTool(
      "pax8_subscriptions_update",
      {
        subscriptionId: SUB_ID,
        confirm: true,
        increaseBy: 1,
        expectedQuantity: 4,
        expectedCurrentSubscriptionId: SUB_ID,
      },
      controller.signal
    );

    expect(result.isError).toBe(true);
    const error = JSON.parse(result.content[0].text).error;
    expect(error.code).toBe("unknown_outcome");
    expect(error.message).toMatch(/Re-read the subscription before retrying/);
    expect(result.content[0].text).not.toMatch(/Nothing was changed/);
    await handleSubscriptionTool("pax8_subscriptions_get", { subscriptionId: SUB_ID });
  });

  it("holds the queue until a dispatched PUT settles even if the caller cancelled", async () => {
    const controller = new AbortController();
    let releasePut: () => void = () => undefined;
    const putGate = new Promise<void>((resolve) => {
      releasePut = resolve;
    });
    let putStarted = false;
    let secondGetBeforePutSettled = false;
    let putSettled = false;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) return tokenResponse();
      if (init?.method === "PUT") {
        putStarted = true;
        await putGate;
        putSettled = true;
        return jsonResponse(activeSubscription(5));
      }
      if (putStarted && !putSettled) secondGetBeforePutSettled = true;
      return jsonResponse(activeSubscription(putSettled ? 5 : 4));
    });
    const args = {
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      expectedQuantity: 4,
      expectedCurrentSubscriptionId: SUB_ID,
    };

    const first = handleSubscriptionTool("pax8_subscriptions_update", args, controller.signal);
    for (let i = 0; i < 2000 && !putStarted; i++)
      await new Promise((resolve) => setTimeout(resolve, 1));
    expect(putStarted).toBe(true);
    controller.abort();
    const second = handleSubscriptionTool("pax8_subscriptions_update", args);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(secondGetBeforePutSettled).toBe(false);
    releasePut();
    const [firstResult] = await Promise.all([first, second]);
    expect(firstResult.isError).toBeUndefined();
    expect(secondGetBeforePutSettled).toBe(false);
  });

  it("fences later updates after a PUT transport failure until the subscription is read", async () => {
    let putCalls = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) return tokenResponse();
      if (init?.method === "PUT") {
        putCalls += 1;
        if (putCalls === 1) throw new TypeError("socket hang up");
        return jsonResponse(activeSubscription(5));
      }
      return jsonResponse(activeSubscription(4));
    });
    const args = {
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      expectedQuantity: 4,
      expectedCurrentSubscriptionId: SUB_ID,
    };

    const first = handleSubscriptionTool("pax8_subscriptions_update", args);
    const second = handleSubscriptionTool("pax8_subscriptions_update", args);
    const firstResult = await first;
    const secondResult = await second;

    expect(firstResult.isError).toBe(true);
    expect(JSON.parse(firstResult.content[0].text).error.code).toBe("unknown_outcome");
    expect(secondResult.isError).toBe(true);
    expect(JSON.parse(secondResult.content[0].text).error.code).toBe("unknown_outcome");
    expect(putCalls).toBe(1);

    const read = await handleSubscriptionTool("pax8_subscriptions_get", {
      subscriptionId: SUB_ID,
    });
    expect(read.isError).toBeUndefined();

    const third = await handleSubscriptionTool("pax8_subscriptions_update", args);
    expect(third.isError).toBeUndefined();
    expect(putCalls).toBe(2);
  });

  it("returns the Pax8 422 when the caller cancelled while the PUT was in flight", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) return tokenResponse();
      if (init?.method === "PUT") {
        controller.abort();
        return jsonResponse({ message: "Invalid Subscription Update" }, 422);
      }
      return jsonResponse(activeSubscription(4));
    });

    await expect(
      handleSubscriptionTool(
        "pax8_subscriptions_update",
        {
          subscriptionId: SUB_ID,
          confirm: true,
          increaseBy: 1,
          expectedQuantity: 4,
          expectedCurrentSubscriptionId: SUB_ID,
        },
        controller.signal
      )
    ).rejects.toThrow(/PUT \/subscriptions\/.*\(422\)/);

    // A definitive rejection does not fence later updates.
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) return tokenResponse();
      if (init?.method === "PUT") return jsonResponse(activeSubscription(5));
      return jsonResponse(activeSubscription(4));
    });
    const next = await handleSubscriptionTool("pax8_subscriptions_update", {
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      expectedQuantity: 4,
      expectedCurrentSubscriptionId: SUB_ID,
    });
    expect(next.isError).toBeUndefined();
  });

  it("bounds the dispatched PUT with a timeout that is reported as unknown_outcome", async () => {
    let putSignal: AbortSignal | null | undefined;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) return tokenResponse();
      if (init?.method === "PUT") {
        putSignal = init.signal;
        throw new DOMException("The operation timed out.", "TimeoutError");
      }
      return jsonResponse(activeSubscription(4));
    });

    const result = await handleSubscriptionTool("pax8_subscriptions_update", {
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      expectedQuantity: 4,
      expectedCurrentSubscriptionId: SUB_ID,
    });
    expect(putSignal).toBeInstanceOf(AbortSignal);
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text).error.code).toBe("unknown_outcome");
    await handleSubscriptionTool("pax8_subscriptions_get", { subscriptionId: SUB_ID });
  });

  it("does not let a GET that started before an unconfirmed PUT clear its marker", async () => {
    let releaseGet: () => void = () => undefined;
    const getGate = new Promise<void>((resolve) => {
      releaseGet = resolve;
    });
    let holdNextGet = true;
    let getStarted = false;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) return tokenResponse();
      if (init?.method === "PUT") throw new TypeError("socket hang up");
      if (holdNextGet) {
        holdNextGet = false;
        getStarted = true;
        await getGate;
      }
      return jsonResponse(activeSubscription(4));
    });
    const args = {
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      expectedQuantity: 4,
      expectedCurrentSubscriptionId: SUB_ID,
    };

    const earlyGet = handleSubscriptionTool("pax8_subscriptions_get", { subscriptionId: SUB_ID });
    for (let i = 0; i < 2000 && !getStarted; i++)
      await new Promise((resolve) => setTimeout(resolve, 1));
    expect(getStarted).toBe(true);

    const failed = await handleSubscriptionTool("pax8_subscriptions_update", args);
    expect(JSON.parse(failed.content[0].text).error.code).toBe("unknown_outcome");

    releaseGet();
    await earlyGet;

    const blocked = await handleSubscriptionTool("pax8_subscriptions_update", args);
    expect(blocked.isError).toBe(true);
    expect(JSON.parse(blocked.content[0].text).error.code).toBe("unknown_outcome");

    await handleSubscriptionTool("pax8_subscriptions_get", { subscriptionId: SUB_ID });
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) return tokenResponse();
      if (init?.method === "PUT") return jsonResponse(activeSubscription(5));
      return jsonResponse(activeSubscription(4));
    });
    const after = await handleSubscriptionTool("pax8_subscriptions_update", args);
    expect(after.isError).toBeUndefined();
  });

  it("treats subscription id variants as the same subscription", async () => {
    let putCalls = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) return tokenResponse();
      if (init?.method === "PUT") {
        putCalls += 1;
        throw new TypeError("socket hang up");
      }
      return jsonResponse(activeSubscription(4));
    });
    const base = {
      confirm: true,
      increaseBy: 1,
      expectedQuantity: 4,
      expectedCurrentSubscriptionId: SUB_ID,
    };
    const failed = await handleSubscriptionTool("pax8_subscriptions_update", {
      ...base,
      subscriptionId: SUB_ID,
    });
    expect(JSON.parse(failed.content[0].text).error.code).toBe("unknown_outcome");

    const variant = await handleSubscriptionTool("pax8_subscriptions_update", {
      ...base,
      subscriptionId: "  " + SUB_ID.toUpperCase() + "  ",
    });
    expect(JSON.parse(variant.content[0].text).error.code).toBe("unknown_outcome");
    expect(putCalls).toBe(1);

    const fragment = await handleSubscriptionTool("pax8_subscriptions_update", {
      ...base,
      subscriptionId: SUB_ID + "#x",
    });
    expect(fragment.isError).toBe(true);
    expect(fragment.content[0].text).toMatch(/must be a UUID/);
    expect(putCalls).toBe(1);

    await handleSubscriptionTool("pax8_subscriptions_get", {
      subscriptionId: SUB_ID.toUpperCase(),
    });
  });

  it("does not fence a subscription when token refresh fails before the PUT is dispatched", async () => {
    let failSecondToken = false;
    let tokenCalls = 0;
    let putCalls = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) {
        tokenCalls += 1;
        if (failSecondToken && tokenCalls === 2) throw new TypeError("token endpoint unreachable");
        // Expire immediately so the PUT must refresh the token.
        return jsonResponse({ access_token: "test-token", expires_in: 0, token_type: "Bearer" });
      }
      if (init?.method === "PUT") {
        putCalls += 1;
        return jsonResponse(activeSubscription(5));
      }
      return jsonResponse(activeSubscription(4));
    });
    const args = {
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      expectedQuantity: 4,
      expectedCurrentSubscriptionId: SUB_ID,
    };

    failSecondToken = true;
    await expect(handleSubscriptionTool("pax8_subscriptions_update", args)).rejects.toThrow(
      /authentication failed/
    );
    expect(putCalls).toBe(0);
    // The pre-PUT GET authenticated; the failure was the refresh before the PUT.
    expect(tokenCalls).toBe(2);

    failSecondToken = false;
    const retry = await handleSubscriptionTool("pax8_subscriptions_update", args);
    expect(retry.isError).toBeUndefined();
    expect(putCalls).toBe(1);
  });

  it("scopes tracking overflow to the tenant that overflowed and returns a distinct error", async () => {
    const failing = new Set<string>();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) return tokenResponse();
      const id = String(url).split("/subscriptions/")[1] ?? "";
      if (init?.method === "PUT" && failing.has(id)) throw new TypeError("socket hang up");
      return jsonResponse(activeSubscription(init?.method === "PUT" ? 5 : 4, { id, currentSubscriptionId: id }));
    });
    const argsFor = (id: string) => ({
      subscriptionId: id,
      confirm: true,
      increaseBy: 1,
      expectedQuantity: 4,
      expectedCurrentSubscriptionId: id,
    });
    const idFor = (n: number) => "aaaaaaaa-0000-4000-8000-" + n.toString(16).padStart(12, "0");
    const asTenant = <T,>(tenant: string, fn: () => Promise<T>) =>
      runWithCredentials({ clientId: tenant, clientSecret: "s" }, fn);

    // 1,000 marked subscriptions fill tenant A's capacity; the 1,001st overflows it.
    for (let n = 0; n <= 1000; n++) {
      const id = idFor(n);
      failing.add(id);
      const result = await asTenant("overflow-a", () =>
        handleSubscriptionTool("pax8_subscriptions_update", argsFor(id))
      );
      expect(JSON.parse(result.content[0].text).error.code).toBe("unknown_outcome");
    }

    const blockedA = await asTenant("overflow-a", () =>
      handleSubscriptionTool("pax8_subscriptions_update", argsFor(idFor(5000)))
    );
    expect(blockedA.isError).toBe(true);
    const overflow = JSON.parse(blockedA.content[0].text).error;
    expect(overflow.code).toBe("unconfirmed_write_tracking_overflow");
    expect(overflow.message).toMatch(/restart the MCP server process/);

    const okB = await asTenant("overflow-b", () =>
      handleSubscriptionTool("pax8_subscriptions_update", argsFor(idFor(5000)))
    );
    expect(okB.isError).toBeUndefined();
  });


  it("does not clear an unconfirmed-write marker when the GET returns an empty or malformed body", async () => {
    let putCalls = 0;
    let getBody: "empty" | "text" | "no-id" | "ok" = "ok";
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) return tokenResponse();
      if (init?.method === "PUT") {
        putCalls += 1;
        if (putCalls === 1) throw new TypeError("socket hang up");
        return jsonResponse(activeSubscription(5));
      }
      if (String(url).includes("/subscriptions/" + SUB_ID) && getBody !== "ok") {
        if (getBody === "empty") return new Response(null, { status: 204 });
        if (getBody === "text") return new Response("<html>oops</html>", { status: 200 });
        return jsonResponse({ quantity: 4, status: "Active" });
      }
      return jsonResponse(activeSubscription(4));
    });
    const args = {
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      expectedQuantity: 4,
      expectedCurrentSubscriptionId: SUB_ID,
    };

    const failed = await handleSubscriptionTool("pax8_subscriptions_update", args);
    expect(JSON.parse(failed.content[0].text).error.code).toBe("unknown_outcome");

    for (const body of ["empty", "text", "no-id"] as const) {
      getBody = body;
      const read = await handleSubscriptionTool("pax8_subscriptions_get", { subscriptionId: SUB_ID });
      expect(read.isError).toBeUndefined();
      const payload = JSON.parse(read.content[0].text);
      if (body === "empty") expect(payload).toBeNull();
      else if (body === "text") expect(payload).toBe("<html>oops</html>");
      else expect(payload).toEqual({ quantity: 4, status: "Active" });
      const blocked = await handleSubscriptionTool("pax8_subscriptions_update", args);
      expect(blocked.isError).toBe(true);
      expect(JSON.parse(blocked.content[0].text).error.code).toBe("unknown_outcome");
    }
    expect(putCalls).toBe(1);

    getBody = "ok";
    await handleSubscriptionTool("pax8_subscriptions_get", { subscriptionId: SUB_ID });
    const after = await handleSubscriptionTool("pax8_subscriptions_update", args);
    expect(after.isError).toBeUndefined();
    expect(putCalls).toBe(2);
  });

  it("does not fence a subscription when the token endpoint returns malformed JSON before the PUT", async () => {
    let malformedSecondToken = false;
    let tokenCalls = 0;
    let putCalls = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/token")) {
        tokenCalls += 1;
        if (malformedSecondToken && tokenCalls === 2) {
          return new Response("{not json", { status: 200, headers: { "Content-Type": "application/json" } });
        }
        return jsonResponse({ access_token: "test-token", expires_in: 0, token_type: "Bearer" });
      }
      if (init?.method === "PUT") {
        putCalls += 1;
        return jsonResponse(activeSubscription(5));
      }
      return jsonResponse(activeSubscription(4));
    });
    const args = {
      subscriptionId: SUB_ID,
      confirm: true,
      increaseBy: 1,
      expectedQuantity: 4,
      expectedCurrentSubscriptionId: SUB_ID,
    };

    malformedSecondToken = true;
    await expect(handleSubscriptionTool("pax8_subscriptions_update", args)).rejects.toThrow(
      /malformed token response/
    );
    expect(tokenCalls).toBe(2);
    expect(putCalls).toBe(0);

    malformedSecondToken = false;
    const retry = await handleSubscriptionTool("pax8_subscriptions_update", args);
    expect(retry.isError).toBeUndefined();
    expect(putCalls).toBe(1);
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
