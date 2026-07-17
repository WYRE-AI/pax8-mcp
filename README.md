# Pax8 MCP Server

Model Context Protocol (MCP) server for the [Pax8 Cloud Marketplace API](https://docs.pax8.com/). Enables Claude and other MCP-compatible clients to manage Pax8 companies, products, subscriptions, orders, and invoices.

## Quick Start

### Prerequisites

- Node.js >= 20
- Pax8 API credentials (Client ID and Client Secret from the Pax8 partner portal)

### Install and Build

```bash
npm install
npm run build
```

### Run (stdio mode)

```bash
PAX8_CLIENT_ID=your-client-id PAX8_CLIENT_SECRET=your-client-secret npm start
```

### Run (HTTP mode)

```bash
MCP_TRANSPORT=http PAX8_CLIENT_ID=your-client-id PAX8_CLIENT_SECRET=your-client-secret npm start
```

The server listens on `http://0.0.0.0:8080/mcp` by default.

### Docker

```bash
docker build -t pax8-mcp .
docker run -p 8080:8080 \
  -e MCP_TRANSPORT=http \
  -e PAX8_CLIENT_ID=your-client-id \
  -e PAX8_CLIENT_SECRET=your-client-secret \
  pax8-mcp
```

## Environment Variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `PAX8_CLIENT_ID` | Yes (env mode) | — | Pax8 OAuth2 client ID |
| `PAX8_CLIENT_SECRET` | Yes (env mode) | — | Pax8 OAuth2 client secret |
| `MCP_TRANSPORT` | No | `stdio` | Transport type: `stdio` or `http` |
| `MCP_HTTP_PORT` | No | `8080` | HTTP server port |
| `MCP_HTTP_HOST` | No | `0.0.0.0` | HTTP server bind address |
| `AUTH_MODE` | No | `env` | Auth mode: `env` or `gateway` |

## Gateway Mode

When `AUTH_MODE=gateway`, credentials are passed per-request via HTTP headers instead of environment variables:

- `X-Pax8-Client-ID` — OAuth2 client ID
- `X-Pax8-Client-Secret` — OAuth2 client secret

This allows a gateway/proxy to manage multi-tenant credentials.

## Interactive Subscription Card (MCP Apps)

- `pax8_subscriptions_get` renders as an interactive, read-only card in MCP
  Apps hosts (Claude Desktop/web) with the product and company resolved to
  display names; plain-JSON behavior is unchanged in other hosts. The card is
  neutral by default and brandable via `window.__BRAND__` injection or
  `MCP_BRAND_*` env vars (`MCP_BRAND_NAME`, `MCP_BRAND_LOGO_URL`,
  `MCP_BRAND_PRIMARY_COLOR`, `MCP_BRAND_ACCENT_COLOR`, `MCP_BRAND_BG`,
  `MCP_BRAND_TEXT`) — no rebuild needed.

## Available Tools

Tools are organized into domains. Use `pax8_navigate` to select a domain, then use the domain-specific tools.

### Navigation

- `pax8_navigate` — Select a domain (companies, products, subscriptions, orders, invoices)
- `pax8_back` — Return to domain selection

### Companies

- `pax8_companies_list` — List companies with optional name filter
- `pax8_companies_get` — Get company by ID
- `pax8_companies_create` — Create a new company
- `pax8_companies_contacts_list` — List contacts for a company

### Products

- `pax8_products_list` — List products with optional vendor/name filter
- `pax8_products_get` — Get product by ID
- `pax8_products_pricing` — Get pricing for a product
- `pax8_products_provisioning` — Get provisioning details for a product

### Subscriptions

- `pax8_subscriptions_list` — List subscriptions with filters
- `pax8_subscriptions_get` — Get subscription by ID
- `pax8_subscriptions_update` — Update subscription quantity or billing term
- `pax8_subscriptions_usage` — Get usage summary

### Orders

- `pax8_orders_list` — List orders with optional company filter
- `pax8_orders_get` — Get order by ID
- `pax8_orders_create` — Create a new order with line items

### Invoices

- `pax8_invoices_list` — List invoices with date range and status filters
- `pax8_invoices_get` — Get invoice by ID
- `pax8_invoices_items` — Get line items for an invoice

## License

Apache-2.0
