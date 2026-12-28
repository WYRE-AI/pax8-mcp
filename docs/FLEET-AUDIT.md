# Fleet audit — pax8-mcp

Compared with `salesforce-mcp`, `huntress-mcp`, and `connectwise-automate-mcp` on `WYRE-AI` as of this change. "Before" is `main` at the start of the uplift.

| Check | Before | After |
|---|---|---|
| Node/TS build (`tsc`) | Pass | Pass |
| vitest | Pass (`--passWithNoTests` plus existing tests) | Pass, with S2S, catalog, pricing, and error tests |
| typecheck script | Pass | Pass |
| PR CI (lint, typecheck, test, build on Node 20 and 22) | Fail — no `ci.yml` | Pass — `.github/workflows/ci.yml` |
| semantic-release + reusable release workflow | Fail — caller still targeted `wyre-technology/.github` and `ghcr.io/wyre-technology/pax8-mcp`, and deploy was enabled | Pass — `WYRE-AI/reusable-workflows` pin `2b0b056`, image `ghcr.io/wyre-ai/pax8-mcp`, deploy commented out like peers |
| mcp-assert reusable | Pass — same `wyre-technology/.github` pin and canary style as `connectwise-automate-mcp` | Pass (unchanged pin; canary remains `pax8_companies_list`) |
| Dependabot (grouped npm, actions, docker; TS majors ignored) | Pass | Pass |
| Conduit S2S on `/mcp`, fail closed when `CONDUIT_S2S_SECRET` is empty or a placeholder | Fail | Pass — HTTP startup refuses to listen; `MCP_ALLOW_INSECURE_DEV=1` binds `127.0.0.1` only |
| No secret material in logs or tool errors | Fail — auth and API errors included raw bodies | Pass — redacted `Pax8ApiError`; logs record code and status only |
| `/mcp` + `/health` | Pass | Pass (`/health` adds `s2sEnforced`, not the secret) |
| Per-request gateway credentials | Pass — ALS, `X-Pax8-Client-ID` / `X-Pax8-Client-Secret` | Pass |
| Tools visible without a navigation round-trip | Fail — decision tree plus shared module state | Pass — full `tools/list` |
| Grant names `pax8-list-*` | Fail — only `pax8_*` | Pass — aliases in `src/catalog.ts` |
| README: auth, tools, Conduit vs first-party | Fail — no Conduit-vs-hosted guidance | Pass |
| Dockerfile + GHCR metadata | Partial — image existed, labels still `wyre-technology` | Pass — `ghcr.io/wyre-ai` labels, `.dockerignore` added |
| Typed API errors | Fail — string `Error` | Pass — `auth`, `not_found`, `rate_limited`, `validation`, `upstream`, `network`, `config` |
| Pagination | Partial — callers could omit size (API default 10) and some query names were wrong | Pass — size clamped to 1–200, default 50; invoice and product query names match the Partner API |
