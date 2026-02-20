# MCP Intacct Doc Server — Public API Contract

> This document describes every MCP tool, its inputs, outputs, error codes,
> and environment variables. It is the authoritative reference for clients.

---

## Connection

- **Transport (default):** stdio
- **Transport (optional):** HTTP — set `TRANSPORT=http`
- **Recommended launch:** `docker run -i ghcr.io/your-org/mcp-intacct-doc-server:latest`

---

## Tools

### `get-endpoint-docs`

Get complete documentation for a specific API endpoint.

**Input:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `method` | `"GET" \| "POST" \| "PATCH" \| "PUT" \| "DELETE"` | ✓ | HTTP method |
| `path` | string | ✓ | Full path, e.g. `/objects/general-ledger/account/{key}` |

**Output:** Markdown documentation including summary, description, parameters, request body schema, and response schemas.

**Errors:** `NOT_FOUND` if the endpoint doesn't exist.

---

### `search-endpoints`

Full-text fuzzy search across endpoint paths, operation IDs, summaries, and descriptions. Supports multi-word queries and typo tolerance via trigram matching.

**Input:**

| Field | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `query` | string | ✓ | — | Search terms; space-separated for multi-word |
| `limit` | number | — | 10 | Max results (1–100) |
| `spec` | string | — | all | Limit to a specific spec name |

**Output:** Ranked list of matching endpoints with relevance scores.

**Errors:** `INVALID_INPUT` if `query` is empty or `limit` is out of range.

---

### `get-schema`

Get detailed schema definition including all properties, types, constraints, and examples.

**Input:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `schemaName` | string | ✓ | Schema name, e.g. `general-ledger-account` |

**Output:** Markdown schema documentation.

**Errors:** `NOT_FOUND` if schema doesn't exist. Error message includes a sample of available schema names and a hint to use `list-schemas`.

---

### `list-schemas`

Browse available schema names, optionally filtered by prefix or spec.

**Input:**

| Field | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `prefix` | string | — | — | Case-insensitive name prefix filter |
| `limit` | number | — | 50 | Max results (1–500) |
| `spec` | string | — | all | Limit to a specific spec name |

**Output:** Markdown list of schema names with total count and truncation notice when more are available.

---

### `list-tags`

List all API tags/categories with endpoint counts.

**Input:**

| Field | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `spec` | string | — | all | Limit to a specific spec name |

**Output:** Alphabetically sorted list of tags with endpoint counts.

---

### `get-endpoints-by-tag`

Get all endpoints belonging to a specific tag. Use `list-tags` first to discover available tags.

**Input:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `tag` | string | ✓ | Exact tag name (case-sensitive) |

**Output:** List of endpoints (method, path, summary) under the tag. If the tag is unknown, returns a suggestion to use `list-tags`.

---

### `generate-example`

Generate a realistic example JSON request body for an endpoint, inferred from its OpenAPI schema.

**Input:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `method` | `"GET" \| "POST" \| "PATCH" \| "PUT" \| "DELETE"` | ✓ | HTTP method |
| `path` | string | ✓ | Endpoint path |

**Output:** JSON code block with a generated example payload.

**Errors:** `NOT_FOUND` if the endpoint doesn't exist. Returns an informational message if the endpoint has no request body.

**Example generation priority (per property):**
1. Explicit `example` field in the schema
2. `default` value
3. First `enum` value
4. Format-based inference: `date` → `2024-01-15`, `email` → `user@example.com`, `uuid`, `uri`, `ipv4`
5. Description keyword inference: `id`, `name`, `description`, `email`, `date`, `amount`, `currency`
6. Type-based fallback (`string`, `0`, `false`, `[]`, `{}`)

---

### `spec-quality-report`

Analyze OpenAPI documentation quality and return a score with a categorized issue list.

**Input:**

| Field | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `severity` | `"error" \| "warning" \| "info"` | — | `"warning"` | Minimum severity to include |
| `spec` | string | — | all | Limit to a specific spec |
| `limit` | number | — | 50 | Max issues to return (1–500) |

**Output:** Quality report including:
- Overall score (0–100)
- Summary table with counts per issue type
- Issue list with severity icon, location, rule name, and description

**Scoring:** Issues are weighted (error=3, warning=2, info=1).
`score = max(0, 100 − (weighted_issues / total_items × 10))`

**Rules checked:**

| Rule | Severity | Description |
|------|----------|-------------|
| `endpoint-summary` | warning | Endpoint missing `summary` |
| `endpoint-description` | info | Endpoint missing `description` |
| `response-example` | warning | Success response (200/201) missing example |
| `schema-description` | info | Schema missing `description` |
| `property-description` | info | Schema property missing `description` |

---

### `health`

Report server readiness and index statistics.

**Input:** none

**Output:** Plain text status including:
- Readiness flag
- Endpoint / schema / tag counts
- Loaded spec names
- Request and error totals
- Per-tool call counts
- Cache hit/miss counts
- Startup duration (ms)

---

## Error Response Format

All error responses use this shape:

```typescript
{
  content: [{ type: 'text', text: string }],
  isError: true,
  _meta: {
    errorCode: 'NOT_FOUND' | 'INVALID_INPUT' | 'NOT_READY' | 'INTERNAL_ERROR'
  }
}
```

| Code | Meaning | HTTP Status |
|------|---------|-------------|
| `NOT_FOUND` | Endpoint or schema not found | 404 |
| `INVALID_INPUT` | Missing or invalid required field | 400 |
| `NOT_READY` | Server still loading specs | 503 |
| `INTERNAL_ERROR` | Unexpected server error | 500 |

Clients that don't need error codes can ignore `_meta` — it is additive and backward compatible.

---

## Spec Filtering (`spec` parameter)

The `spec` parameter is supported on: `search-endpoints`, `list-tags`, `list-schemas`, `spec-quality-report`.

The spec name is derived from the filename: `intacct.openapi.yaml` → `intacct`, `general-ledger.openapi.yaml` → `general-ledger`.

When omitted, all loaded specs are searched.

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `TRANSPORT` | `stdio` | Transport: `stdio` or `http` |
| `HTTP_PORT` | `3000` | Port for HTTP transport |
| `SPEC_DIR` | `../data/sage-intacct-rest-api` | Directory containing `*.openapi.yaml` files |
| `MAX_RESPONSE_CHARS` | `12000` | Maximum characters in any tool response |
| `LOG_LEVEL` | `info` | `error`, `warn`, `info`, or `debug` |
| `CACHE_TTL_MS` | `300000` | HTTP response cache TTL in ms (5 minutes) |
| `CACHE_MAX_SIZE` | `100` | Maximum cached responses (LRU eviction) |

---

## HTTP Transport

When running with `TRANSPORT=http`:

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/tools` | List available tools |
| `GET` | `/health` | Health check (calls the `health` tool) |
| `POST` | `/call` | Execute a tool. Body: `{ "name": string, "arguments": object }` |

Successful tool responses → HTTP 200. Error responses → HTTP status derived from `_meta.errorCode`.

**Caching:** The HTTP transport caches successful responses in an in-memory LRU cache (keyed on tool name + arguments). The `health` tool is never cached. Cache behaviour is controlled by `CACHE_TTL_MS` and `CACHE_MAX_SIZE`.

---

## Backward Compatibility

- **Tool names** are stable and will not be renamed.
- **New optional parameters** (`spec`, `limit`, `prefix`) have defaults that preserve previous behaviour.
- **`_meta` on error responses** is additive — existing clients can ignore it.
- Spec filtering defaults to "all specs" when `spec` is omitted.
