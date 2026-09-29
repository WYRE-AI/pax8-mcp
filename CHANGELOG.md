# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- **MCP Registry publish rejected the server description** (422: `expected length <= 100`). Shortened the `server.json` description from 104 bytes to 92 so the `Publish to MCP Registry` release job passes validation. Same wording, no functional change.

### Added

- **Confirmed write tools for buying seats and placing orders.** `pax8_subscriptions_update` is the path for adding seats to an existing subscription (`PUT /v1/subscriptions/{id}`): pass `increaseBy` (use `1` to buy one more seat) and `confirm: true`. The server reads the current quantity and sends the new total. A lower quantity is refused unless `allowDecrease: true`. `pax8_orders_create` places a new product purchase (`POST /v1/orders`) and also requires `confirm: true`, except `isMock: true`, which only validates. Order lines include Pax8's required `lineItemNumber`. Neither tool changes price, and neither cancels a subscription.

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
