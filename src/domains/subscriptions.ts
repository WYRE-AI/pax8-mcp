/**
 * Subscriptions domain tools for Pax8 MCP Server
 */

import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { buildSubscriptionCard, SUBSCRIPTION_CARD_META } from "../card.builder.js";
import { getClient, getCredentials, isAbortError } from "../utils/client.js";
import { Pax8ApiError } from "../utils/errors.js";
import { assignParam, pageParams } from "../utils/paging.js";

/**
 * Subscription domain tool definitions
 */
export const subscriptionTools: Tool[] = [
  {
    name: "pax8_subscriptions_list",
    description:
      "List subscriptions in Pax8 with pagination. Optionally filter by company, status, or product. Returns subscription details including quantity, billing term, and status.",
    inputSchema: {
      type: "object",
      properties: {
        page: {
          type: "number",
          description: "Page number (0-indexed, default: 0)",
        },
        size: {
          type: "number",
          description: "Number of items per page (default: 50, max: 200)",
        },
        companyId: {
          type: "string",
          description: "Filter by company ID (UUID)",
        },
        productId: {
          type: "string",
          description: "Filter by product ID (UUID)",
        },
        status: {
          type: "string",
          enum: [
            "Active",
            "Cancelled",
            "PendingManual",
            "PendingAutomated",
            "PendingCancel",
            "WaitingForDetails",
            "Trial",
            "Converted",
            "PendingActivation",
            "Activated",
          ],
          description:
            "Filter by subscription status. PendingAutomatic is accepted and sent as PendingAutomated.",
        },
        billingTerm: {
          type: "string",
          enum: ["Monthly", "Annual", "2-Year", "3-Year", "One-Time", "Trial", "Activation"],
          description: "Filter by billing term",
        },
        sort: {
          type: "string",
          description:
            "Sort field and direction (e.g., 'createdDate,desc')",
        },
      },
    },
  },
  {
    name: "pax8_subscriptions_get",
    description:
      "Get detailed information about a specific subscription by its ID. Returns full subscription details including product, company, quantity, billing term, and pricing.",
    _meta: SUBSCRIPTION_CARD_META,
    inputSchema: {
      type: "object",
      properties: {
        subscriptionId: {
          type: "string",
          description: "The unique subscription ID (UUID)",
        },
      },
      required: ["subscriptionId"],
    },
  },
  {
    name: "pax8_subscriptions_update",
    description:
      "WRITE tool. Buys more seats on a subscription the company already has, via PUT https://api.pax8.com/v1/subscriptions/{subscriptionId}. This is the path for m365-provisioning-bot \"Purchased\": pass increaseBy=1, confirm=true, expectedQuantity set to the seat count observed before deciding to buy, and expectedCurrentSubscriptionId set to the currentSubscriptionId observed at the same time. The server reads the current quantity and sends quantity = current + increaseBy. Do not use pax8_orders_create to add a seat to an existing subscription. confirm must be boolean true or nothing is sent. A lower quantity is refused unless allowDecrease=true, and only when the user explicitly asked to remove seats. Quantity 0 is refused (this does not cancel). Pax8 does not support this call for subscriptions that have not started yet, or that are Cancelled or PendingCancel. increaseBy requires expectedQuantity; a retry whose freshly read quantity differs from expectedQuantity is refused. expectedQuantity, when given, is checked for every update, including billing-term, start-date, and price changes. At least one of increaseBy, quantity, billingTerm, startDate, or price is required. Price changes are also confirmed writes. Limits: Pax8 PUT sends an absolute quantity and has no ETag/If-Match precondition or idempotency key. Updates to one subscription are serialized only within a single server process; multi-replica deployments must route these writes through a single replica or an external lock, and writers outside this process are not serialized. If a queued update caller disconnects first, it is refused with error code aborted and nothing is sent. After a lost response or network timeout, re-read the subscription before retrying. A retry of the original request keeps the original expectedCurrentSubscriptionId, which no longer matches once the purchase committed, even if a later decrease restored the original count.",
    inputSchema: {
      type: "object",
      properties: {
        subscriptionId: {
          type: "string",
          description: "The subscription ID to update (UUID, required)",
        },
        confirm: {
          type: "boolean",
          description:
            "Must be true. Confirms this billed write. The call is refused when confirm is omitted or false.",
        },
        increaseBy: {
          type: "number",
          description:
            "Positive whole number of seats to add to the current quantity. Use 1 to buy one more seat. Do not also pass quantity.",
        },
        expectedQuantity: {
          type: "number",
          description:
            "Whole number of seats expected as the current quantity. Required with increaseBy. The update is refused when the freshly read quantity does not match, for any update shape.",
        },
        expectedCurrentSubscriptionId: {
          type: "string",
          description:
            "The currentSubscriptionId observed before deciding to buy (equals id when the subscription was never modified). Required with increaseBy. The update is refused when the current record differs, including after a committed purchase followed by a decrease.",
        },
        quantity: {
          type: "number",
          description:
            "Absolute new seat count (whole number >= 1). Refused when it is lower than the current quantity unless allowDecrease is true.",
        },
        allowDecrease: {
          type: "boolean",
          description:
            "Must be true to set a quantity below the current seat count. Never set this unless the user explicitly asked to remove seats.",
        },
        billingTerm: {
          type: "string",
          enum: ["Monthly", "Annual", "2-Year", "3-Year", "One-Time", "Trial", "Activation"],
          description: "New billing term",
        },
        startDate: {
          type: "string",
          description:
            "New start date for the subscription change (ISO 8601 format). Pax8 rejects updates when the subscription start is still in the future.",
        },
        price: {
          type: "number",
          description: "New unit price",
        },
      },
      required: ["subscriptionId", "confirm"],
    },
  },
  {
    name: "pax8_subscriptions_usage",
    description:
      "Get usage summary for a specific subscription. Returns consumption/usage data for usage-based subscriptions.",
    inputSchema: {
      type: "object",
      properties: {
        subscriptionId: {
          type: "string",
          description:
            "The subscription ID to get usage for (required)",
        },
        page: { type: "number", description: "Page number (0-indexed)" },
        size: { type: "number", description: "Page size (default 50, max 200)" },
      },
      required: ["subscriptionId"],
    },
  },
  {
    name: "pax8_subscriptions_history",
    description:
      "List every record in a subscription lineage, newest first (GET /subscriptions/{id}/history). Pass the original subscription id returned by list or get. Use this when quantity, price, or term changed and the current record is not enough.",
    inputSchema: {
      type: "object",
      properties: {
        subscriptionId: {
          type: "string",
          description: "Original subscription id for the lineage",
        },
      },
      required: ["subscriptionId"],
    },
  },
  {
    name: "pax8_subscriptions_cancel",
    description:
      "Cancel a subscription (DELETE /subscriptions/{id}). Requires confirm=true. This stops billing for that subscription at Pax8; it does not remove the customer from the vendor portal by itself.",
    inputSchema: {
      type: "object",
      properties: {
        subscriptionId: { type: "string" },
        confirm: {
          type: "boolean",
          description: "Must be true. Refuses to cancel otherwise.",
        },
      },
      required: ["subscriptionId", "confirm"],
    },
  },
  {
    name: "pax8_subscriptions_usage_lines",
    description:
      "List usage lines for one usage summary on one calendar day (GET /usage-summaries/{id}/usage-lines). usageDate is a single day, not a range. Includes quantity, currentCharges, partnerTotal, and currentProfit.",
    inputSchema: {
      type: "object",
      properties: {
        usageSummaryId: { type: "string" },
        usageDate: { type: "string", description: "yyyy-MM-dd" },
        productId: { type: "string" },
        page: { type: "number" },
        size: { type: "number" },
      },
      required: ["usageSummaryId", "usageDate"],
    },
  },
];

/**
 * Handle subscription domain tool calls
 */
export async function handleSubscriptionTool(
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal
): Promise<{ content: { type: "text"; text: string }[]; isError?: boolean }> {
  const client = getClient();

  switch (name) {
    case "pax8_subscriptions_list": {
      const params = pageParams(
        (args as { page?: number }).page,
        (args as { size?: number }).size
      );
      const { companyId, productId, status, billingTerm, sort } = args as {
        companyId?: string;
        productId?: string;
        status?: string;
        billingTerm?: string;
        sort?: string;
      };
      assignParam(params, "companyId", companyId);
      assignParam(params, "productId", productId);
      assignParam(
        params,
        "status",
        status === "PendingAutomatic" ? "PendingAutomated" : status
      );
      assignParam(params, "billingTerm", billingTerm);
      assignParam(params, "sort", sort);

      const response = await client.get("subscriptions", params);
      return {
        content: [{ type: "text", text: JSON.stringify(response, null, 2) }],
      };
    }

    case "pax8_subscriptions_get": {
      const rawId = (args as { subscriptionId: unknown }).subscriptionId;
      const subscriptionId = canonicalSubscriptionId(rawId);
      if (subscriptionId === null) return toolError(INVALID_SUBSCRIPTION_ID);
      // Captured before the read starts: only a read that began after a marker
      // was set may clear it.
      const readEpoch = ++fenceEpoch;
      const subscription = await client.get(
        `subscriptions/${subscriptionId}`
      );
      // Only a well-formed subscription record reconciles an earlier update
      // whose outcome was unconfirmed. An empty, null, non-object, or
      // malformed 200 body (for example non-JSON text) does not prove the
      // subscription was read, so it leaves the marker in place.
      if (isSubscriptionRecord(subscription)) {
        clearUnconfirmedWrite(currentTenant(), subscriptionId, readEpoch);
        const lineageId = canonicalSubscriptionId(subscription.id);
        if (lineageId !== null) clearUnconfirmedWrite(currentTenant(), lineageId, readEpoch);
      }

      // MCP Apps: attach the normalized card payload the ui:// subscription
      // card renders from. Best-effort — any failure just means no UI
      // surface; the model-visible JSON is otherwise unchanged.
      let payload: unknown = subscription;
      if (subscription && typeof subscription === "object") {
        try {
          const withCard = { ...(subscription as Record<string, unknown>) };
          const card = await buildSubscriptionCard(withCard, client);
          if (card) {
            withCard._card = card;
            payload = withCard;
          }
        } catch {
          // Card building never fails the tool result.
        }
      }

      return {
        content: [
          { type: "text", text: JSON.stringify(payload, null, 2) },
        ],
      };
    }

    case "pax8_subscriptions_update": {
      const planned = planSubscriptionUpdate(args);
      if (!planned.ok) return toolError(planned.message);

      // A caller that disconnected before its turn must not start a billed
      // write later. Check before waiting and again once the lock is held.
      if (signal?.aborted) return abortedError();

      const tenantKey = getCredentials()?.clientId ?? "";
      return withSubscriptionLock(tenantKey + "\n" + planned.plan.subscriptionId, async () => {
        if (signal?.aborted) return abortedError();
        const tenant = currentTenant();
        const subscriptionId = planned.plan.subscriptionId;
        if (overflowedTenants.has(tenant)) return overflowError();
        if (unconfirmedWrites.get(tenant)?.has(subscriptionId)) return unreconciledError();
        const current = await client.get(
          `subscriptions/${planned.plan.subscriptionId}`
        );
        const update = subscriptionUpdateBody(current, planned.plan);
        if (!update.ok) return toolError(update.message);

        // The caller may have cancelled while the GET was in flight.
        if (signal?.aborted) return abortedError();

        let subscription: unknown;
        try {
          subscription = await client.put(
            `subscriptions/${planned.plan.subscriptionId}`,
            update.body,
            "v1",
            signal,
            PUT_TIMEOUT_MS
          );
        } catch (error) {
          // Only a refusal before dispatch means nothing was sent.
          if (isAbortError(error)) return abortedError();
          // A token-refresh failure happens before the PUT is dispatched.
          if (error instanceof Pax8ApiError && error.beforeDispatch) throw error;
          const status =
            error instanceof Pax8ApiError ? error.status : undefined;
          // A definitive 4xx from Pax8 means the write was rejected.
          if (status !== undefined && status >= 400 && status < 500) throw error;
          // Transport failure, timeout, 5xx, or an unreadable response: Pax8
          // may have applied the write. Fence later updates until a read.
          markUnconfirmedWrite(tenant, subscriptionId);
          if (signal?.aborted || status === undefined) return unknownOutcomeError();
          throw error;
        }
        unconfirmedWrites.get(tenant)?.delete(subscriptionId);
        return {
          content: [
            { type: "text", text: JSON.stringify(subscription, null, 2) },
          ],
        };
      });
    }

    case "pax8_subscriptions_usage": {
      const { subscriptionId, page, size } = args as {
        subscriptionId: string;
        page?: number;
        size?: number;
      };
      const usage = await client.get(
        `subscriptions/${subscriptionId}/usage-summaries`,
        pageParams(page, size)
      );
      return {
        content: [{ type: "text", text: JSON.stringify(usage, null, 2) }],
      };
    }

    case "pax8_subscriptions_history": {
      const { subscriptionId } = args as { subscriptionId: string };
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              await client.get(`subscriptions/${subscriptionId}/history`),
              null,
              2
            ),
          },
        ],
      };
    }

    case "pax8_subscriptions_cancel": {
      const { subscriptionId, confirm } = args as {
        subscriptionId: string;
        confirm?: boolean;
      };
      if (confirm !== true) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                error: {
                  code: "validation",
                  message:
                    "Refusing to cancel. Pass confirm=true after the user explicitly asked to cancel this subscription.",
                },
              }),
            },
          ],
          isError: true,
        };
      }
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              await client.delete(`subscriptions/${subscriptionId}`),
              null,
              2
            ),
          },
        ],
      };
    }

    case "pax8_subscriptions_usage_lines": {
      const { usageSummaryId, usageDate, productId, page, size } = args as {
        usageSummaryId: string;
        usageDate: string;
        productId?: string;
        page?: number;
        size?: number;
      };
      const params = pageParams(page, size);
      assignParam(params, "usageDate", usageDate);
      assignParam(params, "productId", productId);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              await client.get(
                `usage-summaries/${usageSummaryId}/usage-lines`,
                params
              ),
              null,
              2
            ),
          },
        ],
      };
    }

    default:
      return {
        content: [
          { type: "text", text: `Unknown subscription tool: ${name}` },
        ],
        isError: true,
      };
  }
}

const BILLING_TERMS = new Set([
  "Monthly",
  "Annual",
  "2-Year",
  "3-Year",
  "One-Time",
  "Trial",
  "Activation",
]);

/**
 * Per-subscription queue so two updates to the same subscription handled by
 * this process cannot both read the same quantity and write the same total.
 * Calls for different subscriptions run independently. This does not
 * coordinate across separate server processes.
 */
const subscriptionQueues = new Map<string, Promise<unknown>>();

/** Bound on a dispatched subscription PUT, well under Node's 300 s default. */
const PUT_TIMEOUT_MS = 30_000;

/**
 * Per tenant (Pax8 client id), the subscription ids whose last dispatched PUT
 * ended without a confirmed outcome (transport failure, timeout, 5xx). The
 * value is the fence epoch at which the marker was set. Updates for such a
 * subscription fail closed with unknown_outcome until a successful
 * pax8_subscriptions_get that started after the marker was set reconciles
 * it. Markers never expire and are never evicted. Each tenant has its own
 * map capped at UNCONFIRMED_MAX_PER_TENANT entries. If a tenant's map is full
 * and a new marker cannot be recorded, that tenant is added to
 * overflowedTenants, which blocks only that tenant's updates until the
 * process restarts. Other tenants are unaffected.
 *
 * These markers live only in this process. They guard retries within one
 * running sidecar; they are not durable across restarts or replicas.
 */
const unconfirmedWrites = new Map<string, Map<string, number>>();
const UNCONFIRMED_MAX_PER_TENANT = 1000;
const overflowedTenants = new Set<string>();
/** Monotonic counter ordering reads and markers within this process. */
let fenceEpoch = 0;

const INVALID_SUBSCRIPTION_ID =
  "subscriptionId must be a UUID. Nothing was changed.";

/**
 * Canonical form of a subscription id: trimmed and lowercased UUID. Returns
 * null for anything else, so variants such as a URL fragment, surrounding
 * whitespace, or upper-case hex cannot produce a different queue or marker
 * key for the same Pax8 subscription.
 */
export function canonicalSubscriptionId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim().toLowerCase();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)
    ? id
    : null;
}

/**
 * True when a GET response is a subscription record: a non-null, non-array
 * object whose id is a canonical subscription UUID.
 */
function isSubscriptionRecord(
  value: unknown
): value is Record<string, unknown> & { id: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return canonicalSubscriptionId((value as Record<string, unknown>).id) !== null;
}

function currentTenant(): string {
  return getCredentials()?.clientId ?? "";
}

function markUnconfirmedWrite(tenant: string, subscriptionId: string): void {
  let markers = unconfirmedWrites.get(tenant);
  if (!markers) {
    markers = new Map<string, number>();
    unconfirmedWrites.set(tenant, markers);
  }
  if (!markers.has(subscriptionId) && markers.size >= UNCONFIRMED_MAX_PER_TENANT) {
    overflowedTenants.add(tenant);
    return;
  }
  fenceEpoch += 1;
  markers.set(subscriptionId, fenceEpoch);
}

function clearUnconfirmedWrite(
  tenant: string,
  subscriptionId: string,
  readEpoch: number
): void {
  const markers = unconfirmedWrites.get(tenant);
  const markedEpoch = markers?.get(subscriptionId);
  if (markers && markedEpoch !== undefined && readEpoch > markedEpoch) {
    markers.delete(subscriptionId);
  }
}

/**
 * Run `fn` after any earlier call for the same `lockKey` has settled,
 * so the read, precondition check, and PUT of one update cannot interleave
 * with another update to that subscription. Calls for different
 * subscriptions run independently, and a failed call does not block the
 * next one. The queue lives in this process only: separate server
 * processes are not coordinated.
 *
 * Operational constraints:
 * - Single-process serialization only. A deployment with more than one
 *   replica must route writes for a subscription through a single replica
 *   or an external lock.
 * - External writers outside this process (another replica, the Pax8
 *   portal, or another integration) are not serialized by this lock.
 * - Pax8's `PUT /v1/subscriptions/{id}` accepts an absolute quantity and
 *   offers no ETag/`If-Match` precondition and no idempotency key, so a
 *   write from an external writer between this process's GET and PUT can
 *   be overwritten.
 * - After a lost response or network timeout, re-read the subscription
 *   before retrying. `increaseBy` also requires
 *   `expectedCurrentSubscriptionId`, the `currentSubscriptionId` observed
 *   before deciding to buy. Pax8 creates a new record for each change, so a
 *   committed purchase followed by a decrease still changes
 *   `currentSubscriptionId`, and the retry is refused.
 *
 * The lock key is the tenant Pax8 client id plus the subscription id, so a
 * stalled update from one tenant cannot delay another tenant that names the
 * same subscription id.
 */
export async function withSubscriptionLock<T>(
  subscriptionId: string,
  fn: () => Promise<T>
): Promise<T> {
  const previous = subscriptionQueues.get(subscriptionId) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  const settled = run.then(
    () => undefined,
    () => undefined
  );
  subscriptionQueues.set(subscriptionId, settled);
  try {
    return await run;
  } finally {
    if (subscriptionQueues.get(subscriptionId) === settled) {
      subscriptionQueues.delete(subscriptionId);
    }
  }
}

const NON_UPDATABLE_STATUSES = new Set(["Cancelled", "PendingCancel"]);

function toolError(message: string): {
  content: { type: "text"; text: string }[];
  isError: true;
} {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify({ error: { code: "validation", message } }),
      },
    ],
    isError: true,
  };
}

function abortedError(): {
  content: { type: "text"; text: string }[];
  isError: true;
} {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify({
          error: {
            code: "aborted",
            message:
              "The caller cancelled this request before the subscription update started. Nothing was changed.",
          },
        }),
      },
    ],
    isError: true,
  };
}

function unknownOutcomeError(): {
  content: { type: "text"; text: string }[];
  isError: true;
} {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify({
          error: {
            code: "unknown_outcome",
            message:
              "The caller cancelled this request after the subscription update was sent, and the result could not be read. Pax8 may have applied the update. Re-read the subscription before retrying.",
          },
        }),
      },
    ],
    isError: true,
  };
}

function overflowError(): {
  content: { type: "text"; text: string }[];
  isError: true;
} {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify({
          error: {
            code: "unconfirmed_write_tracking_overflow",
            message:
              "This tenant has too many subscription updates with an unconfirmed result to track safely, so subscription updates for this tenant are refused. Re-reading a subscription cannot clear this. An operator must restart the MCP server process to reset tracking capacity. Nothing was changed by this call.",
          },
        }),
      },
    ],
    isError: true,
  };
}

function unreconciledError(): {
  content: { type: "text"; text: string }[];
  isError: true;
} {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify({
          error: {
            code: "unknown_outcome",
            message:
              "An earlier update to this subscription ended without a confirmed result, and Pax8 may have applied it. Read the subscription with pax8_subscriptions_get, then decide whether to update. Nothing was changed by this call.",
          },
        }),
      },
    ],
    isError: true,
  };
}

function isWholeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value);
}

/**
 * A subscription update that passed validation before any Pax8 call:
 * `confirm` was boolean true, `subscriptionId` was a non-empty string, at
 * most one of `increaseBy` or `quantity` was given, `increaseBy` came with
 * `expectedQuantity`, every quantity field (`increaseBy`, `quantity`,
 * `expectedQuantity`) was a valid whole number, and `price`, when given,
 * was a finite nonnegative number (it may be fractional).
 * Checks that need the current subscription (status, future start date,
 * `expectedQuantity` match, and decreases) happen later in
 * `subscriptionUpdateBody`.
 */
export interface SubscriptionUpdatePlan {
  subscriptionId: string;
  increaseBy?: number;
  absoluteQuantity?: number;
  expectedQuantity?: number;
  expectedCurrentSubscriptionId?: string;
  allowDecrease: boolean;
  extra: Record<string, unknown>;
}

/**
 * Validate a subscription write before any Pax8 call.
 * Quantity math that needs the current record happens in subscriptionUpdateBody.
 */
export function planSubscriptionUpdate(
  args: Record<string, unknown>
): { ok: true; plan: SubscriptionUpdatePlan } | { ok: false; message: string } {
  if (typeof args.subscriptionId !== "string" || args.subscriptionId.trim() === "") {
    return { ok: false, message: "subscriptionId is required." };
  }
  const subscriptionId = canonicalSubscriptionId(args.subscriptionId);
  if (subscriptionId === null) {
    return { ok: false, message: INVALID_SUBSCRIPTION_ID };
  }
  if (args.confirm !== true) {
    return {
      ok: false,
      message:
        "Refusing to update a subscription. pax8_subscriptions_update is a write tool and changes billed seats. Pass confirm=true only after the user explicitly asked to buy or change this subscription.",
    };
  }

  const hasIncrease = args.increaseBy !== undefined;
  const hasQuantity = args.quantity !== undefined;
  if (hasIncrease && hasQuantity) {
    return {
      ok: false,
      message:
        "Pass increaseBy or quantity, not both. increaseBy adds seats to the current quantity (use 1 to buy one more seat). quantity sets the absolute seat count.",
    };
  }

  let increaseBy: number | undefined;
  if (hasIncrease) {
    if (!isWholeNumber(args.increaseBy) || args.increaseBy < 1) {
      return {
        ok: false,
        message: "increaseBy must be a positive whole number of seats to add.",
      };
    }
    increaseBy = args.increaseBy;
  }

  let absoluteQuantity: number | undefined;
  if (hasQuantity) {
    if (!isWholeNumber(args.quantity) || args.quantity < 1) {
      return {
        ok: false,
        message:
          "quantity must be a whole number of at least 1. This tool does not cancel a subscription or set quantity to 0.",
      };
    }
    absoluteQuantity = args.quantity;
  }

  let expectedQuantity: number | undefined;
  if (hasIncrease && args.expectedQuantity === undefined) {
    return {
      ok: false,
      message:
        "increaseBy requires expectedQuantity: the seat count you observed before deciding to buy. A repeated increaseBy call would otherwise buy another billed seat. Nothing was changed.",
    };
  }
  if (args.expectedQuantity !== undefined) {
    if (!isWholeNumber(args.expectedQuantity) || args.expectedQuantity < 0) {
      return {
        ok: false,
        message: "expectedQuantity must be a whole number of at least 0.",
      };
    }
    expectedQuantity = args.expectedQuantity;
  }

  let expectedCurrentSubscriptionId: string | undefined;
  if (args.expectedCurrentSubscriptionId !== undefined) {
    if (
      typeof args.expectedCurrentSubscriptionId !== "string" ||
      args.expectedCurrentSubscriptionId.trim() === ""
    ) {
      return {
        ok: false,
        message: "expectedCurrentSubscriptionId must be a non-empty string.",
      };
    }
    expectedCurrentSubscriptionId = args.expectedCurrentSubscriptionId;
  }
  if (hasIncrease && expectedCurrentSubscriptionId === undefined) {
    return {
      ok: false,
      message:
        "increaseBy requires expectedCurrentSubscriptionId: the currentSubscriptionId (or id, when the subscription was never modified) you observed before deciding to buy. It identifies the subscription record, so a retry after a committed purchase is refused even if a later decrease restored the original quantity. Nothing was changed.",
    };
  }

  const extra: Record<string, unknown> = {};
  if (args.billingTerm !== undefined) {
    if (typeof args.billingTerm !== "string" || !BILLING_TERMS.has(args.billingTerm)) {
      return {
        ok: false,
        message:
          "billingTerm must be one of Monthly, Annual, 2-Year, 3-Year, One-Time, Trial, Activation.",
      };
    }
    extra.billingTerm = args.billingTerm;
  }
  if (args.price !== undefined) {
    if (
      typeof args.price !== "number" ||
      !Number.isFinite(args.price) ||
      args.price < 0
    ) {
      return { ok: false, message: "price must be a number of at least 0." };
    }
    extra.price = args.price;
  }
  if (args.startDate !== undefined) {
    if (typeof args.startDate !== "string" || args.startDate.trim() === "") {
      return {
        ok: false,
        message: "startDate must be an ISO 8601 date-time string.",
      };
    }
    extra.startDate = args.startDate;
  }

  if (
    increaseBy === undefined &&
    absoluteQuantity === undefined &&
    Object.keys(extra).length === 0
  ) {
    return {
      ok: false,
      message:
        "Nothing to update. Pass increaseBy (preferred when buying seats), quantity, billingTerm, startDate, or price.",
    };
  }

  return {
    ok: true,
    plan: {
      subscriptionId,
      increaseBy,
      absoluteQuantity,
      expectedQuantity,
      expectedCurrentSubscriptionId,
      allowDecrease: args.allowDecrease === true,
      extra,
    },
  };
}

/**
 * Turn a planned write plus the current subscription into the PUT body.
 * Refuses decreases, future-dated subscriptions, and cancelled records.
 */
export function subscriptionUpdateBody(
  subscription: unknown,
  plan: SubscriptionUpdatePlan,
  now: Date = new Date()
): { ok: true; body: Record<string, unknown> } | { ok: false; message: string } {
  if (!subscription || typeof subscription !== "object") {
    return {
      ok: false,
      message: "Pax8 did not return a subscription object to update.",
    };
  }
  const record = subscription as Record<string, unknown>;

  const status = record.status;
  if (typeof status === "string" && NON_UPDATABLE_STATUSES.has(status)) {
    return {
      ok: false,
      message: `Refusing to update a subscription with status ${status}. Buy seats on an active subscription, or create a new order with pax8_orders_create if this product must be purchased again.`,
    };
  }

  if (typeof record.startDate === "string") {
    const start = new Date(record.startDate);
    if (!Number.isNaN(start.getTime()) && start.getTime() > now.getTime()) {
      return {
        ok: false,
        message:
          "Pax8 does not support updates to subscriptions whose start date is still in the future. Nothing was changed.",
      };
    }
  }

  const body: Record<string, unknown> = { ...plan.extra };

  // expectedQuantity is a precondition on every update shape, including
  // billing-term, start-date, and price changes that do not touch seats.
  if (plan.expectedQuantity !== undefined) {
    const observed = record.quantity;
    if (typeof observed !== "number" || !Number.isFinite(observed)) {
      return {
        ok: false,
        message:
          "Cannot check expectedQuantity because the current subscription quantity is missing or not a number. Nothing was changed.",
      };
    }
    if (observed !== plan.expectedQuantity) {
      return {
        ok: false,
        message: `Current quantity is ${observed}, not the expected ${plan.expectedQuantity}. The seat may already have been bought. Nothing was changed.`,
      };
    }
  }

  if (plan.expectedCurrentSubscriptionId !== undefined) {
    const version = record.currentSubscriptionId ?? record.id;
    if (typeof version !== "string" || version === "") {
      return {
        ok: false,
        message:
          "Cannot check expectedCurrentSubscriptionId because Pax8 returned no subscription record id. Nothing was changed.",
      };
    }
    if (version !== plan.expectedCurrentSubscriptionId) {
      return {
        ok: false,
        message: `The subscription record is now ${version}, not the expected ${plan.expectedCurrentSubscriptionId}. The subscription changed since it was read, and the seat may already have been bought. Nothing was changed.`,
      };
    }
  }

  if (plan.increaseBy !== undefined || plan.absoluteQuantity !== undefined) {
    const current = record.quantity;
    if (typeof current !== "number" || !Number.isFinite(current)) {
      return {
        ok: false,
        message:
          "Cannot change quantity because the current subscription quantity is missing or not a number. Nothing was changed.",
      };
    }

    const next =
      plan.increaseBy !== undefined
        ? current + plan.increaseBy
        : plan.absoluteQuantity!;
    if (!Number.isInteger(next)) {
      return {
        ok: false,
        message: `Refusing non-whole quantity ${next}. Nothing was changed.`,
      };
    }
    if (next < current && !plan.allowDecrease) {
      return {
        ok: false,
        message: `Refusing to decrease quantity from ${current} to ${next}. Seat decreases are not the default. Pass allowDecrease=true only when the user explicitly asked to remove seats.`,
      };
    }
    if (next < 1) {
      return {
        ok: false,
        message:
          "Refusing to set quantity below 1. This tool does not cancel a subscription.",
      };
    }
    if (next !== current) {
      body.quantity = next;
    }
  }

  if (Object.keys(body).length === 0) {
    const current = record.quantity;
    return {
      ok: false,
      message:
        typeof current === "number"
          ? `Quantity is already ${current}. Nothing was changed.`
          : "No subscription change to apply. Nothing was changed.",
    };
  }

  return { ok: true, body };
}
