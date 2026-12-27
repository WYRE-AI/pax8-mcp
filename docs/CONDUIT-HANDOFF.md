# Conduit handoff — Pax8 sidecar

Related: WYREAI-385 (tools granted, session cannot load them) and WYREAI-387 (this uplift).

## What this repo fixes

`tools/list` used to return only `pax8_navigate` until a domain was selected, and the only names were `pax8_*` underscores. Conduit's Pax8 grant advertises seven hyphenated tools:

- `pax8-list-products`
- `pax8-lookup-product`
- `pax8-get-product-by-uuid`
- `pax8-list-subscriptions`
- `pax8-list-companies`
- `pax8-list-orders`
- `pax8-list-invoices`

A session whose tool index is the intersection of that grant and `tools/list` saw nothing. This server now lists every tool on the first `tools/list`, and registers those seven names as aliases of the canonical `pax8_*` tools.

Module-level navigation state is gone. It was shared across HTTP requests, so one tenant's `pax8_navigate` changed the tools another tenant was offered.

## What still has to change in Conduit

This repository does not change the gateway. If the Pax8 vendor record still points `containerUrl` at Pax8's hosted MCP (`https://mcp.pax8.com/v1/mcp`) instead of this sidecar, the session keeps using the hosted path (legacy MCP token or OAuth 2.0) and will not pick up this image.

Self-hosters can generate their own key. For Conduit, configure the sidecar with the Pax8-specific `CONDUIT_S2S_SECRET` that Conduit already provisions. A mismatched key still lets the sidecar start and return 200 on `/health`, but every Conduit request to `/mcp` returns 401.

Before switching the Pax8 vendor `containerUrl`, verify that a `tools/list` request to `POST /mcp` succeeds with both Pax8 credential headers and a valid `X-Gateway-S2S` signed with the Conduit-provisioned key.

Swap the Pax8 vendor `containerUrl` to this sidecar's Container App URL (the `/mcp` path this image serves). Credential injection stays the gateway's job:

- `X-Pax8-Client-ID`
- `X-Pax8-Client-Secret`
- `X-Gateway-S2S` signed with this vendor's `CONDUIT_S2S_SECRET` (`t=<unix seconds>,v1=<hex hmac-sha256 of t=...>`). The HTTP server refuses to start when that secret is empty or a known placeholder

Customers who already use Pax8 through Conduit should use Conduit only. Do not also paste the Pax8 Claude Desktop config for `https://mcp.pax8.com/v1/mcp`.

Deploy of this image to the Container App is still disabled in `.github/workflows/release.yml`, same as the rest of the fleet after the org migration. Publishing to `ghcr.io/wyre-ai/pax8-mcp` is the release path; pointing Conduit at that image is a separate gateway change.
