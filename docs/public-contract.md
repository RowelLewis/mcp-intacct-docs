# Public MCP Contract

This document defines the stable MCP surface for the Intacct Docs server.

## Connection
- **Transport**: stdio
- **Recommended launch**: `docker run -i ghcr.io/your-org/mcp-intacct-doc-server:latest`
- **Config**: `SPEC_DIR` (directory of `*.openapi.yaml`), `MAX_RESPONSE_CHARS`, `LOG_LEVEL`

## Tools (names stable for 0.x → 1.0)
- `get-endpoint-docs` — Given `method` + `path`, returns full endpoint docs.
- `search-endpoints` — Keyword search across path/summary/description/operationId.
- `get-schema` — Returns a schema by name.
- `list-tags` — Lists tags with counts.
- `health` — Readiness + index stats + metrics.

### Tool schemas (high level)
- **get-endpoint-docs**
  - Input: `{ method: 'GET'|'POST'|'PATCH'|'PUT'|'DELETE', path: string }`
- **search-endpoints**
  - Input: `{ query: string, limit?: number }`
- **get-schema**
  - Input: `{ schemaName: string }`
- **list-tags**
  - Input: `{}`
- **health**
  - Input: `{}`

## Error shape (guidance)
- On missing resources, tools return a descriptive text message (MCP content response).
- On handler errors, responses include `isError: true` and `content` with the error message.
- Future enhancement: structured codes (e.g., `NOT_FOUND`, `INVALID_INPUT`) can be added without breaking clients.

## Backwards compatibility
- Current status: **0.x**. Breaking changes may occur before 1.0, but tool names are expected to remain stable.
- Once 1.0 is released, tool names and input schemas should be treated as stable; new capabilities should be additive.