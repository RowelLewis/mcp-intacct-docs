# Security Audit Plan — mcp-intacct-doc-server-2

## Audit Summary

The codebase is a read-only MCP documentation server with two transports (stdio, HTTP). No secrets, no auth, no outbound API calls at runtime. The attack surface is narrow but there are actionable findings, especially in HTTP mode.

---

## Findings & Remediation Steps (ordered by severity)

### 1. HIGH — Vulnerable `@modelcontextprotocol/sdk` dependency
- **Risk:** CVE GHSA-345p-7cg4-v4c7 — cross-client data leak via shared transport (CVSS 7.1). The HTTP transport uses a single shared `Server` instance, making this exploitable under concurrent requests.
- **Fix:** Bump `@modelcontextprotocol/sdk` to >=1.25.3 in `package.json` and run `npm install`.

### 2. MEDIUM — No HTTP request body size limit
- **Risk:** `parseJsonBody` in `src/transport/http-server.ts` reads unlimited data into memory. A malicious client can send a multi-GB body to OOM the process.
- **Fix:** Add a byte counter in the `data` handler; reject with 413 once a threshold is exceeded (e.g., 1 MB).
- **File:** `src/transport/http-server.ts` — `parseJsonBody` function

### 3. MEDIUM — No rate limiting on HTTP transport
- **Risk:** Unbounded requests to `POST /call`; fuzzy search is O(n) per query with trigram computation. Easy to CPU-starve the server.
- **Fix:** Add a simple in-memory rate limiter (token bucket or sliding window) per IP. Configurable via env var (e.g., `RATE_LIMIT_RPM=60`).
- **File:** `src/transport/http-server.ts`

### 4. MEDIUM — `SPEC_DIR` allows arbitrary filesystem path + SwaggerParser SSRF
- **Risk:** `SPEC_DIR` env var is used unsanitized as a directory to load specs from. `SwaggerParser.dereference()` follows `$ref` URIs including `http://` and `file://`, enabling SSRF or local file read if specs are untrusted.
- **Fix:**
  - Validate `SPEC_DIR` resolves to an expected parent directory (or at minimum, exists and is a directory).
  - Consider passing `{ resolve: { http: false, file: false } }` options to SwaggerParser to disable external `$ref` resolution.
- **Files:** `src/config.ts`, `src/core/indexer.ts` (spec loading)

### 5. LOW — Error messages leak filesystem paths
- **Risk:** `error.message` is returned verbatim to callers in `app.ts`. Node.js errors like `ENOENT` include full filesystem paths, exposing internal directory structure.
- **Fix:** Sanitize error messages before returning — replace the raw message with a generic "Internal error" for non-`ValidationError` exceptions, and log the original message server-side only.
- **File:** `src/app.ts` — catch block (~line 415)

### 6. LOW — HTTP server binds to all interfaces (`0.0.0.0`)
- **Risk:** `server.listen(port)` without a hostname binds to all network interfaces by default.
- **Fix:** Add `HTTP_HOST` env var (default `127.0.0.1`) and pass it to `server.listen(port, host)`.
- **Files:** `src/config.ts`, `src/transport/http-server.ts`

### 7. LOW — No upper bounds on `CACHE_MAX_SIZE` / `CACHE_TTL_MS`
- **Risk:** Misconfigured env vars can cause unbounded memory growth or effectively-permanent cache entries.
- **Fix:** Add upper-bound clamps in `src/config.ts` (e.g., max 10000 entries, max 1 hour TTL).
- **File:** `src/config.ts`

### 8. LOW — Cache thrashing via unique queries
- **Risk:** `search-endpoints` accepts free-text `query`, so each unique string creates a cache entry. 100 unique queries evict all other cache entries.
- **Fix:** Consider per-tool cache partitions or a larger default cache size. Alternatively, skip caching for search queries (they're fast enough without it).
- **File:** `src/transport/http-server.ts`

### 9. INFO — Potential prototype pollution in `mergeAllOf`
- **Risk:** `Object.assign(merged.properties!, s.properties)` copies keys from OpenAPI schemas. A schema with `__proto__` as a property name could trigger prototype pollution.
- **Fix:** Use `Object.create(null)` for `merged.properties` or filter out `__proto__` / `constructor` keys.
- **Files:** `src/core/formatter.ts`, `src/core/example-generator.ts`

### 10. INFO — Fatal error handler logs full stack to stderr
- **Risk:** In stdio mode, stderr goes to the MCP host, exposing stack traces with internal paths.
- **Fix:** Log a sanitized message to stderr; keep full stack for file-based logging only.
- **File:** `src/index.ts`

---

## Items That Pass (no action needed)

- No `eval`, `new Function`, `child_process`, or shell injection vectors
- No hardcoded secrets or credentials
- Input validation in `validate.ts` is correct and comprehensive
- Docker: non-root `USER node`, read-only data volume
- Metrics latency arrays capped at 1000 entries
- Error responses are not cached

---

## Implementation Order

| Step | Finding | Effort |
|------|---------|--------|
| 1 | Bump `@modelcontextprotocol/sdk` | 5 min |
| 2 | Add body size limit to `parseJsonBody` | 15 min |
| 3 | Sanitize error messages in `app.ts` | 10 min |
| 4 | Add `HTTP_HOST` binding option | 10 min |
| 5 | Clamp upper bounds on cache config | 5 min |
| 6 | Add rate limiting | 30 min |
| 7 | Restrict SwaggerParser `$ref` resolution | 15 min |
| 8 | Fix `mergeAllOf` prototype pollution | 10 min |
| 9 | Sanitize fatal error logging | 5 min |
| 10 | Cache partitioning (optional) | 20 min |
