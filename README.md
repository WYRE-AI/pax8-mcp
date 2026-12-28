# Pax8 MCP Server

Model Context Protocol server for the [Pax8 Partner API](https://devx.pax8.com/). It covers companies, contacts, the product catalog (including partner buy rates), subscriptions, orders, invoices, and quotes.

Use this server through **Conduit**. Do not also paste Pax8's hosted MCP (`https://mcp.pax8.com/v1/mcp`) into Claude Desktop, Cursor, or another client for the same tenant. Two Pax8 connections fight over discovery and credentials. Conduit holds the partner client id and secret and injects them per request. The hosted server wants a legacy MCP token or a separate OAuth 2.0 login.

## Quick start

Node.js >= 22 (see `engines` in `package.json`). Create API credentials in the Pax8 Integrations Hub (client id and client secret). Partner calls use audience `https://api.pax8.com` against `POST https://api.pax8.com/v1/token`.

```bash
npm install
npm run build
PAX8_CLIENT_ID=your-client-id PAX8_CLIENT_SECRET=your-client-secret npm start
```

HTTP refuses to start until `CONDUIT_S2S_SECRET` is set. Health is `GET /health` (no auth). The container image binds `0.0.0.0` inside the container and defaults to `AUTH_MODE=gateway`; publish the port on loopback:

```bash
PAX8_CLIENT_ID=your-client-id PAX8_CLIENT_SECRET=your-client-secret \
  CONDUIT_S2S_SECRET="$CONDUIT_S2S_SECRET" MCP_TRANSPORT=http npm start
```

```bash
docker build -t pax8-mcp .
docker run -p 127.0.0.1:8080:8080 \
  -e CONDUIT_S2S_SECRET="$CONDUIT_S2S_SECRET" \
  pax8-mcp
```

The published image is `ghcr.io/wyre-ai/pax8-mcp`. For self-hosted use, generate the secret with `openssl rand -hex 32`. For Conduit, use the [Pax8-specific key provisioned by Conduit](docs/CONDUIT-HANDOFF.md). See [HTTP authentication](#http-authentication) for the `X-Gateway-S2S` header.

The official MCP Registry name for this server is `io.github.WYRE-AI/pax8-mcp`. Its [`server.json`](server.json) entry points at the OCI image `ghcr.io/wyre-ai/pax8-mcp`.

## Environment

| Variable | Required | Default | Description |
|---|---|---|---|
| `PAX8_CLIENT_ID` | Yes in env mode | — | OAuth2 client id |
| `PAX8_CLIENT_SECRET` | Yes in env mode | — | OAuth2 client secret |
| `PAX8_TOKEN_URL` | No | `https://api.pax8.com/v1/token` | Token endpoint. Set `https://login.pax8.com/oauth/token` only for a legacy tenant |
| `PAX8_AUDIENCE` | No | `https://api.pax8.com` | Partner audience. `api://p8p.client` is the legacy audience |
| `MCP_TRANSPORT` | No | `stdio` | `stdio` or `http` |
| `MCP_HTTP_PORT` | No | `8080` | HTTP port |
| `MCP_HTTP_HOST` | No | `127.0.0.1` | Bind address when `MCP_TRANSPORT=http`. A configured `CONDUIT_S2S_SECRET` honors this value. The container image sets `0.0.0.0`. Without a secret, `MCP_ALLOW_INSECURE_DEV=1` forces `127.0.0.1` |
| `AUTH_MODE` | No | `env` (image: `gateway`) | `env` or `gateway`. Gateway mode requires `X-Pax8-Client-ID` and `X-Pax8-Client-Secret` on each `/mcp` request and never falls back to `PAX8_*`. `env` uses those variables only after S2S auth succeeds |
| `CONDUIT_S2S_SECRET` | Yes for HTTP | empty | Service-to-service secret. The HTTP server logs an error and exits non-zero when this is empty or a known placeholder (`changeme`, `secret`, `your-s2s-secret`, `replace-me`, and similar). Compose will not start when it is unset. Never commit a real value. Leave it empty in `.env.example` |
| `MCP_ALLOW_INSECURE_DEV` | No | unset | Set to `1` only for local development to start HTTP without `CONDUIT_S2S_SECRET`. The process logs a warning, does not enforce `X-Gateway-S2S`, and listens on `127.0.0.1` only (a wider `MCP_HTTP_HOST` is overridden). During this bypass, `/mcp` requires a loopback `Host` and, if present, a loopback HTTP(S) `Origin`. A placeholder secret is still refused |

Copy [`.env.example`](.env.example). `/health` stays unauthenticated, does not read Pax8 credentials, and reports `s2sEnforced` as true or false, never the secret. The stdio transport does not use `CONDUIT_S2S_SECRET`.

### HTTP authentication

With `MCP_TRANSPORT=http` and `CONDUIT_S2S_SECRET` set, every `/mcp` request must include `X-Gateway-S2S`. The header value is:

```text
t=<unix seconds>,v1=<hex hmac-sha256>
```

`v1` is HMAC-SHA256 (hex, lowercase) of the ASCII string `t=<unix seconds>`, keyed with `CONDUIT_S2S_SECRET`. The timestamp must be within 300 seconds of the server clock. A missing or invalid header returns 401. The process never writes the secret to logs.

```text
X-Gateway-S2S: t=1710000000,v1=<hmac-sha256("t=1710000000")>
```

In `AUTH_MODE=gateway`, `/mcp` also requires `X-Pax8-Client-ID` and `X-Pax8-Client-Secret`. Those headers are the only credential source for that request. A request missing either header returns 401 and does not fall back to `PAX8_CLIENT_ID` / `PAX8_CLIENT_SECRET`. Credentials stay on that request (AsyncLocalStorage). They are not written to `process.env` and are not logged.

### Docker Compose

The checked-in Compose service is gateway mode. It does not set `PAX8_CLIENT_ID` or `PAX8_CLIENT_SECRET` and does not use `env_file`, so a project `.env` cannot inject static vendor credentials into the container. Compose reads `CONDUIT_S2S_SECRET` from the exported shell environment or, if unset, from the project `.env`. The image listens on `0.0.0.0` inside the container; the published port is loopback.

```bash
docker compose up
```

Compose refuses to start when `CONDUIT_S2S_SECRET` is unset or empty. Every `/mcp` request must carry `X-Gateway-S2S` (see above) plus the `X-Pax8-*` credential headers.

Single-tenant HTTP (`AUTH_MODE=env`) still requires the S2S secret, then uses `PAX8_CLIENT_ID` and `PAX8_CLIENT_SECRET`:

```bash
docker run \
  -e CONDUIT_S2S_SECRET="$CONDUIT_S2S_SECRET" \
  -e AUTH_MODE=env \
  -e PAX8_CLIENT_ID=your-client-id \
  -e PAX8_CLIENT_SECRET=your-client-secret \
  -p 127.0.0.1:8080:8080 \
  pax8-mcp
```

Local HTTP without a secret is development-only. It binds `127.0.0.1` and logs a warning. A non-loopback `MCP_HTTP_HOST` is overridden:

```bash
PAX8_CLIENT_ID=your-client-id PAX8_CLIENT_SECRET=your-client-secret \
  MCP_TRANSPORT=http MCP_ALLOW_INSECURE_DEV=1 npm start
```

## Conduit grant names

Conduit currently advertises seven hyphenated tools. This server lists those names and the canonical `pax8_*` tools together, so a grant intersection is not empty. Calling either name runs the same handler.

| Conduit grant | Canonical tool |
|---|---|
| `pax8-list-companies` | `pax8_companies_list` |
| `pax8-list-products` | `pax8_products_list` |
| `pax8-lookup-product` | `pax8_products_lookup` |
| `pax8-get-product-by-uuid` | `pax8_products_get` |
| `pax8-list-subscriptions` | `pax8_subscriptions_list` |
| `pax8-list-orders` | `pax8_orders_list` |
| `pax8-list-invoices` | `pax8_invoices_list` |

`pax8_navigate` only describes a domain. It does not hide the rest of the catalog. `pax8_back` is a no-op kept so older prompts do not fail.

If a Conduit session still cannot see Pax8 tools after this image is deployed, the vendor record is probably still pointed at `https://mcp.pax8.com/v1/mcp`. See [docs/CONDUIT-HANDOFF.md](docs/CONDUIT-HANDOFF.md).

## Tools

Page arguments are `page` (0-based) and `size` (default 50, maximum 200), except quotes, which use `limit`. Failures come back as JSON `{ "error": { "code", "message", "status?" } }` with `isError: true`. Codes: `auth`, `not_found`, `rate_limited`, `validation`, `upstream`, `network`, `config`.

### Companies

- `pax8_companies_list` — status, city, country, state, postal code, billing flags. `name` scans pages because the API has no name query.
- `pax8_companies_get`
- `pax8_companies_create` — pass primary Admin, Billing, and Technical contacts to create the company Active
- `pax8_companies_update`
- `pax8_companies_contacts_list`
- `pax8_companies_contacts_get`
- `pax8_companies_contacts_create`

### Products

- `pax8_products_list` — `search` matches name, vendor, SKU, and id. `name` is an alias of `search`.
- `pax8_products_lookup` — search is required
- `pax8_products_get`
- `pax8_products_pricing` — optional `companyId`; adds `buyRates`
- `pax8_products_buy_rates` — company-specific partner cost, suggested retail, and margin. Pass `quantity` to mark the matching band
- `pax8_products_provisioning` — `GET /products/{id}/provision-details`
- `pax8_products_dependencies` — commitment term to send on an order when `requiresCommitment` is true

### Subscriptions

- `pax8_subscriptions_list` — company, product, status, billing term
- `pax8_subscriptions_get` — also renders the MCP Apps subscription card where the host supports it
- `pax8_subscriptions_update` — **Write.** Requires `confirm: true`. Buy more seats on an existing subscription (`increaseBy`), or change quantity, billing term, or start date
- `pax8_subscriptions_history` — lineage, newest first
- `pax8_subscriptions_cancel` — requires `confirm: true`
- `pax8_subscriptions_usage` — usage summaries
- `pax8_subscriptions_usage_lines` — one summary, one calendar day (`usageDate`)

### Orders

- `pax8_orders_list` — optional `companyId`. Pax8 does not return future-dated orders here.
- `pax8_orders_get`
- `pax8_orders_create` — **Write.** Requires `confirm: true` to place a new product purchase (not a seat increase). Set `isMock: true` to validate without placing the order. Provisioning details may be `{key, values[]}` or a plain object.

### Invoices

- `pax8_invoices_list` — company, status, `invoiceDate`, `invoiceDateRangeStart` / `invoiceDateRangeEnd` (`invoiceDateStart` / `invoiceDateEnd` still work), due date, total, balance, carried balance
- `pax8_invoices_get`
- `pax8_invoices_items`
- `pax8_invoices_draft_items` — snapshot of the upcoming invoice (`monthOffset`), not the final bill, and not usage billed in arrears

### Quotes (API v2)

- `pax8_quotes_list`
- `pax8_quotes_get`
- `pax8_quotes_create` — draft only; does not email the customer
- `pax8_quotes_add_line_items` — does not send the quote

## Compared with Pax8's hosted MCP

Pax8 documents the hosted server at [devx.pax8.com/docs/mcp-server](https://devx.pax8.com/docs/mcp-server). It is a remote endpoint at `https://mcp.pax8.com/v1/mcp`. Clients authenticate with a legacy MCP token from the Integrations Hub or with OAuth 2.0. The public page lists categories only: companies and contacts, invoices, orders, products, quoting, and subscriptions. It does not publish tool schemas. The full list lives in the Integrations Hub.

| | Hosted `mcp.pax8.com` | This server |
|---|---|---|
| Who holds credentials | The AI client's config (legacy token or OAuth) | Conduit, injected per request. Local stdio can use env vars |
| Discovery | Whatever the hosted server returns for that token | Full catalog on the first `tools/list`, including the seven Conduit grant names |
| Catalog search | Not specified publicly | `search` on name, vendor, SKU, and id |
| Buy rate / margin | Pricing is a category, not a documented margin view | `pax8_products_buy_rates` returns partner cost, suggested retail, and margin for a company |
| Orders | Listed as a category | Create, get, list, and `isMock` validation |
| Subscription changes | Listed as a category | Update, history, cancel (explicit confirm), usage summaries, and per-day usage lines |
| Invoices | Listed as a category | List with the real date-range fields, line items, and draft items |
| Quotes | Listed as a category | List, get, create a draft, add line items |
| Errors | Not documented | Stable `code` plus HTTP status. Bodies are redacted |
| Multi-tenant | One connection per client config | Gateway headers, isolated per request |
| Gateway auth | None | `X-Gateway-S2S` (`t=<unix seconds>,v1=<hmac-sha256>`) on every `/mcp` request |

## Interactive subscription card

`pax8_subscriptions_get` renders a read-only card in MCP Apps hosts. Other hosts still get JSON. The card is neutral unless `MCP_BRAND_NAME`, `MCP_BRAND_LOGO_URL`, `MCP_BRAND_PRIMARY_COLOR`, `MCP_BRAND_ACCENT_COLOR`, `MCP_BRAND_BG`, or `MCP_BRAND_TEXT` is set.

## Development

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

Fleet notes: [docs/FLEET-AUDIT.md](docs/FLEET-AUDIT.md).

## Verifying the image

Release images on `ghcr.io/wyre-ai/pax8-mcp` are signed with
[cosign](https://docs.sigstore.dev/cosign/overview/) keyless signing (Sigstore,
GitHub OIDC) by the shared
[release workflow](https://github.com/WYRE-AI/reusable-workflows#verifying-the-image).
Releases published before signing was turned on are not signed.

**cosign v3 or later is required.** Images are signed with cosign v3, which uses
the new Sigstore bundle format; cosign v2 does not find the signature.

Resolve the tag to a digest, then verify the digest:

```bash
IMAGE=ghcr.io/wyre-ai/pax8-mcp
DIGEST=$(docker buildx imagetools inspect "$IMAGE:latest" --format '{{json .Manifest.Digest}}' | tr -d '"')

cosign verify "$IMAGE@$DIGEST" \
  --certificate-identity-regexp '^https://github\.com/WYRE-AI/reusable-workflows/\.github/workflows/mcp-server-release\.yml@.+$' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-github-workflow-repository WYRE-AI/pax8-mcp \
  --certificate-github-workflow-ref refs/heads/main \
  --certificate-github-workflow-trigger push
```

Deploy by the `@sha256:...` digest, not a tag. Each release's workflow summary
prints the digest and this command with the values filled in.

## Write tools

`pax8_subscriptions_update` and `pax8_orders_create` change what the partner is billed for. Both refuse to call Pax8 unless the caller passes `confirm: true` (boolean). `pax8_orders_create` with `isMock: true` only validates and does not require `confirm`.

Buy one more seat of a product the company already subscribes to with `pax8_subscriptions_update`:

- `subscriptionId` — from `pax8_subscriptions_list` / `pax8_subscriptions_get`
- `increaseBy: 1`
- `expectedQuantity` — the seat count observed before deciding to buy (required with `increaseBy`)
- `expectedCurrentSubscriptionId` — the `currentSubscriptionId` observed at the same time (`id` when the subscription was never modified) (required with `increaseBy`)
- `confirm: true`

That reads the current quantity and sends `PUT /v1/subscriptions/{subscriptionId}` with `quantity` set to current + `increaseBy`. This is the Pax8 call behind a "Purchased" action that should add a Microsoft 365 seat and then retry license assignment. Do not use `pax8_orders_create` for that case. Pax8's create-order line item does not take the existing subscription id as a quantity change; `POST /v1/orders` starts a new purchase.

`increaseBy` requires `expectedQuantity`. If the same confirmed request is repeated after Pax8 already applied it, the freshly read quantity no longer matches `expectedQuantity` and the retry is refused, so a lost response does not buy a second seat. `expectedQuantity` is also checked on quantity, billing-term, start-date, and price updates when it is supplied. Updates to the same subscription are serialized within one server process only. Operational constraints:

- **Single-process serialization only.** A deployment with more than one replica must route writes for a subscription through a single replica or an external lock.
- **External writers are not serialized.** Another replica, the Pax8 portal, or another integration can change the subscription between this server's read and its PUT.
- **No conditional write at Pax8.** `PUT /v1/subscriptions/{id}` sends an absolute quantity and offers no ETag/`If-Match` precondition and no idempotency key.
- **Disconnected callers.** If the caller that confirmed a queued update disconnects (the MCP request is cancelled) before the update starts, the update is refused with `{ "error": { "code": "aborted" } }` and nothing is sent to Pax8. Once the PUT has been dispatched, a cancellation does not abort it: the server waits for the Pax8 response, so the next queued update reads the outcome of this one. If the PUT fails after dispatch and the caller cancelled, the result is `{ "error": { "code": "unknown_outcome" } }`, and the subscription must be re-read before retrying. If Pax8 answered with a 4xx error, that vendor error is returned instead. A dispatched PUT is limited to 30 seconds; a timeout, network failure, or 5xx leaves the outcome unconfirmed. Later updates to that subscription by the same tenant are then refused with `unknown_outcome` until `pax8_subscriptions_get` successfully reads it. Only a read that started after the outcome became unconfirmed clears that block; a read that was already in flight does not. The block does not expire with time. If one tenant has 1,000 blocked subscriptions and another unconfirmed outcome cannot be recorded, that tenant's subscription updates are refused with `{ "error": { "code": "unconfirmed_write_tracking_overflow" } }` until the server restarts. Other tenants on the same server are not affected, and re-reading a subscription does not clear this overflow. A failure to obtain or refresh the access token happens before the PUT is sent, so it does not block later updates.
- **Stateless sidecar boundary.** The unconfirmed-write markers are held only in this server process's memory. They guard retries within one running process. They do not survive a restart or replacement, and they are not shared between replicas. Across restarts, protection relies on the `expectedQuantity` and `expectedCurrentSubscriptionId` preconditions, which are checked against the subscription as Pax8 returns it in the GET immediately before the PUT. Those checks reject a retry once the earlier change is visible in Pax8, but they cannot prove that an earlier PUT whose outcome is unknown is no longer pending. Durable write-intent tracking across restarts and replicas belongs in the Conduit gateway, not in this stateless sidecar. `subscriptionId` must be a UUID for `pax8_subscriptions_get` and `pax8_subscriptions_update`; surrounding whitespace and letter case are ignored, and any other form is refused before Pax8 is called.
- **Lost responses.** After a lost response or network timeout, re-read the subscription before retrying, and retry with the original `expectedCurrentSubscriptionId`. `expectedQuantity` is a count, not an operation id: if an intervening decrease restored the original count, the quantity matches again. Pax8 creates a new subscription record for every change, so `currentSubscriptionId` still differs after that decrease, and the retried `increaseBy` is refused.

Seat decreases are refused unless `allowDecrease: true`, and only when the user explicitly asked to remove seats. Quantity `0` is refused. This tool does not cancel a subscription. A price change is a confirmed write like the other fields and still requires `confirm: true`. Pax8 itself rejects updates to subscriptions that have not started yet; the tool also refuses `Cancelled` and `PendingCancel` records before the PUT.

`pax8_orders_create` is for a product the company does not already have. It sends `POST /v1/orders`. Pax8 requires `lineItemNumber` on each line (filled from the 1-based index when omitted), a positive whole-number `quantity`, and `billingTerm`. Pass `isMock: true` to validate without storing the order. Scheduled or future-dated orders are not supported by Pax8.

## Conduit

Conduit's Pax8 grant today is the read-only set `list-companies`, `list-products`, `lookup-product`, `get-product-by-uuid`, `list-subscriptions`, `list-orders`, and `list-invoices` (hyphenated `pax8-*` names in the gateway). Shipping this image does not by itself put the write tools in a session. Conduit still needs a grant/tier/tool-list change for:

- `pax8_subscriptions_update` (suggested grant alias `pax8-update-subscription`)
- `pax8_orders_create` (suggested grant alias `pax8-create-order`)

`tools/list` returns the full catalog, including these write tools, so a gateway grant decides whether a session can call them.

## License

Apache-2.0
