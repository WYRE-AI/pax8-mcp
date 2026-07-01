# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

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
