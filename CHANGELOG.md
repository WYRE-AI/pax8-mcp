# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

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
