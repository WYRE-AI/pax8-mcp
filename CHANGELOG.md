# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Security

- **Fail-closed S2S authentication for HTTP `/mcp` (CWE-306).** HTTP startup refuses an empty or placeholder `CONDUIT_S2S_SECRET`. `MCP_ALLOW_INSECURE_DEV=1` permits only an empty secret as an exception and never bypasses placeholders. In that bypass, `/mcp` requires a loopback `Host` and, if present, a loopback HTTP(S) `Origin`.
- Upgrade busybox in the container image to 1.38.0-r13 or later (`apk upgrade --no-cache busybox busybox-binsh` in the runtime stage). This clears CVE-2026-124747 (high), CVE-2026-38753 and CVE-2026-38755 (medium), and CVE-2025-60876 (low), which the `node:26-alpine` base still ships as busybox 1.38.0-r9.

### Added

- `docker-compose.yml` publishes the `pax8-mcp` service on loopback with a health check. `/health` reports whether S2S enforcement is active via `s2sEnforced`.
- **Fleet HTTP and CI alignment.** `POST /mcp` verifies `X-Gateway-S2S` when `CONDUIT_S2S_SECRET` is set (see Security above for empty secrets). `.github/workflows/ci.yml` typechecks, lints, tests, and builds on Node 20 and 22. The release workflow calls `WYRE-AI/reusable-workflows` and publishes `ghcr.io/wyre-ai/pax8-mcp`. Container App deploy stays disabled, matching the rest of the fleet. Image labels and `server.json` now point at `WYRE-AI`.
- **Full tool catalog plus Conduit grant aliases.** `tools/list` returns every tool. The seven hyphenated grant names (`pax8-list-companies`, `pax8-list-products`, `pax8-lookup-product`, `pax8-get-product-by-uuid`, `pax8-list-subscriptions`, `pax8-list-orders`, `pax8-list-invoices`) call the same handlers as the `pax8_*` tools.
- **Partner API coverage beyond list/get.** Company filters and name scan, contact create, company update, product dependencies, company-specific buy rates (partner cost, suggested retail, margin), subscription history and confirmed cancel, per-day usage lines, order `isMock` validation, invoice draft items, and v2 quote list/get/create/line-items. API failures use a stable `code` (`auth`, `not_found`, `rate_limited`, `validation`, `upstream`, `network`, `config`) and redacted messages.

### Fixed

- **The HTTP transport no longer exits on a malformed request (WYREAI-741).** The request
  target was parsed against the client-supplied `Host` header, and a value that does not parse
  (or a target such as `//`) threw inside the request listener before authentication. The
  target is now parsed against a fixed base, so `Host` is no longer consulted, and a target
  that still cannot be parsed gets a `400` JSON response while the server keeps running.

- **Sessions could not see granted Pax8 tools.** `tools/list` previously returned only `pax8_navigate` until a domain was chosen, and that choice lived in module state shared by every HTTP request. Remote clients that do not apply `tools/list_changed` (including Conduit) therefore saw none of the granted tools.
- **Wrong Partner API paths and query names.** Provisioning details now call `/products/{id}/provision-details`. Product search uses `search` (the old `name` argument is mapped). Invoice date filters use `invoiceDateRangeStart` / `invoiceDateRangeEnd`. List calls send `page` and `size` (default 50, max 200). Subscription status `PendingAutomatic` is sent as `PendingAutomated`.
- **Token request matches current partner docs.** Default token URL is `https://api.pax8.com/v1/token` with audience `https://api.pax8.com`. Override with `PAX8_TOKEN_URL` and `PAX8_AUDIENCE` for a legacy login host.
- **MCP Registry publish rejected the server description** (422: `expected length <= 100`). Shortened the `server.json` description from 104 bytes to 92 so the `Publish to MCP Registry` release job passes validation. Same wording, no functional change.

### Added

- **Confirmed write tools for buying seats and placing orders.** `pax8_subscriptions_update` is the path for adding seats to an existing subscription (`PUT /v1/subscriptions/{id}`): pass `increaseBy` (use `1` to buy one more seat), `confirm: true`, `expectedQuantity` set to the seat count observed before deciding to buy, and `expectedCurrentSubscriptionId` set to the `currentSubscriptionId` observed at the same time. The record id changes on every Pax8 modification, so a retry after a committed purchase is refused even if a later decrease restored the original quantity. Subscription updates are serialized per tenant and subscription within one server process, and a cancelled caller's update is not sent, including when the cancellation arrives during the read or the token refresh. The server reads the current quantity and sends the new total. `increaseBy` requires `expectedQuantity`, and a supplied `expectedQuantity` is checked for every update shape, including billing-term, start-date, and price changes. Updates to the same subscription are serialized within one server process. A lower quantity is refused unless `allowDecrease: true`. `pax8_orders_create` places a new product purchase (`POST /v1/orders`) and also requires `confirm: true`, except `isMock: true`, which only validates. Order lines include Pax8's required `lineItemNumber`. A price change through `pax8_subscriptions_update` stays available and now requires `confirm: true`. Neither tool cancels a subscription.

- **Interactive subscription card via MCP Apps (SEP-1865).** `pax8_subscriptions_get`
  results now render as an interactive card in MCP Apps hosts (Claude
  Desktop/web, and other hosts advertising the `io.modelcontextprotocol/ui`
  extension), instead of a wall of JSON. The card shows the product and company
  as human-readable names (resolved server-side from the `productId` /
  `companyId` UUIDs via the same single-entity GETs the products/companies
  domains already use), plus status, quantity, unit price, billing term,
  commitment, and key dates. The card is read-only — it never calls tools back.
  Non-App hosts are unaffected: the tool's JSON payload is unchanged apart from
  a new `_card` field.
  - The renderable tool advertises the UI via `_meta` (`ui/resourceUri`, plus
    the nested `ui.resourceUri` form) pointing at a new
    `ui://pax8/subscription-card.html` resource served as
    `text/html;profile=mcp-app`. The card HTML is a self-contained vite
    single-file bundle embedded at build time
    (`src/generated/subscription-card-html.ts`, committed), so it serves
    identically from stdio and Node HTTP with no filesystem access. The server
    now declares the `resources` capability and answers `resources/list` /
    `resources/read` (`src/resources.ts`).
  - The card is neutral by default (system fonts, no vendor identity, no
    external fetches) and brandable via `window.__BRAND__` injection or
    `MCP_BRAND_*` env vars (`MCP_BRAND_NAME`, `MCP_BRAND_LOGO_URL`,
    `MCP_BRAND_PRIMARY_COLOR`, `MCP_BRAND_ACCENT_COLOR`, `MCP_BRAND_BG`,
    `MCP_BRAND_TEXT`): at serve time the server replaces the card's
    BRAND_INJECT marker with an inline, `<`-escaped `window.__BRAND__` script,
    so self-hosters can theme the card without rebuilding. No brand configured
    = HTML served unchanged.
  - The card payload builder is best-effort: a failed name lookup degrades the
    card to raw ids, and any other failure drops the card without affecting the
    tool result. 15 new contract tests in `src/__tests__/mcp-apps.test.ts` pin
    the `_meta` advertisement, the `ui://` resource wire shape, the
    neutral-default/brand-injection behavior, and the card normalization.

- **Fleet-standard CI, release, and deploy pipeline.** Added
  `.github/workflows/release.yml` (thin caller for the reusable
  `wyre-technology/.github` release → Docker buildx/GHCR push → MCP Registry
  publish → deploy chain) and `.github/workflows/mcp-assert.yml` (tools-list
  canary via `pax8_companies_list`). Added `.releaserc.json`
  (semantic-release, `npmPublish: false`), `server.json` (MCP Registry
  manifest), `.github/CODEOWNERS`, the semantic-release toolchain devDeps, and
  an `io.modelcontextprotocol.server.name` OCI image label. The repository
  previously had no workflows at all — no CI checks, release, or deploy.

### Fixed

- **Release workflow crashed in the `success` step, skipping the Docker build.**
  The first Release run cut the `v1.0.0` tag and GitHub Release, then threw
  `AggregateError: Resource not accessible by integration` (GraphQL `FORBIDDEN`)
  when `@semantic-release/github`'s `success` step ran its
  `associatedPullRequests` read to comment on the merged PRs swept into the
  release. The reusable release workflow runs `semantic-release` with a
  `GITHUB_TOKEN` scoped to `contents:write` + `issues:write` only (no
  `pull-requests`), so that read is forbidden. The non-zero exit skipped the
  `docker` job, leaving no image in GHCR. Disabled the PR/issue commenting that
  triggers the read by setting `successComment: false` and `failComment: false`
  on `@semantic-release/github` in `.releaserc.json`; the GitHub Release itself
  is still published. Release now exits 0 and proceeds to Docker build + push.

- **Toolchain alignment with the fleet standard.** Dependabot dev-tooling bumps
  (`@types/node@26`, `typescript@6`, `eslint@10`) had left `main` red: `build`
  and `typecheck` failed with ~35 `TS2304` "Cannot find name" errors, and `lint`
  failed because ESLint 9+ requires a flat config the repo lacked. Added
  `"types": ["node"]` + `"ignoreDeprecations": "6.0"` to `tsconfig.json`, added
  the fleet `eslint.config.mjs` flat config with `eslint@9` +
  `typescript-eslint` + `@eslint/js` + `globals` (replacing `eslint@10` and the
  split `@typescript-eslint/*` packages), switched the `lint` script to
  `eslint src`, and switched `test` to `vitest run --passWithNoTests`.

- **Multi-client HTTP transport ("0 tools" behind the gateway).** The HTTP
  (StreamableHTTP) transport created one shared `Server` and one shared,
  stateful `StreamableHTTPServerTransport` (`sessionIdGenerator` set) at startup
  and reused them for every `/mcp` request. Because a stateful transport only
  accepts a single `initialize`, the second and all subsequent clients received
  `-32600 "Server already initialized"` and saw zero tools. Behind the
  multi-user gateway this meant only the first user since container start got
  tools; everyone else got nothing until a restart. The HTTP path now builds a
  fresh `Server` + stateless `StreamableHTTPServerTransport`
  (`sessionIdGenerator: undefined`) per request and disposes both when the
  response closes, so every client initializes independently. stdio mode is
  unchanged (it keeps a single shared server).

### Added

- Per-request error hardening for the HTTP transport: the request lifecycle is
  wrapped in try/catch and responds with a JSON-RPC `-32603 "Internal error"`
  (HTTP 500) instead of rethrowing, so a single failing request can no longer
  crash the container via the global `unhandledRejection` handler. Non-`POST`
  requests to `/mcp` now return HTTP 405 (stateless mode is POST-only).

### Changed

- The image now defaults to `AUTH_MODE=gateway`. Gateway mode returns 401 when either Pax8 credential header is missing and no longer falls back to `PAX8_*` environment variables.
- HTTP honors `MCP_HTTP_HOST` only with a configured secret. Without one, `MCP_ALLOW_INSECURE_DEV=1` forces the bind address to `127.0.0.1`.
- `startHttpTransport` now returns the `HttpServer`.
- Release images are now signed with cosign keyless signing (Sigstore, GitHub OIDC), by digest. The release workflow pin moves to `WYRE-AI/reusable-workflows@4c8ca03`, and the caller grants `actions: read` where it was missing. See "Verifying the image" in the README.

