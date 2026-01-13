# Copilot Instructions - MCP Intacct Doc Server

## Project Overview

An MCP (Model Context Protocol) server that surfaces Sage Intacct REST API documentation from OpenAPI specs. Built as a production-ready tool for AI agents to query and retrieve API endpoint details.

**Tech Stack:** TypeScript, Node.js ≥18, MCP SDK, `@apidevtools/swagger-parser`

## Architecture: Uncle Bob's Clean Architecture

The codebase strictly applies **SOLID principles** with inward-pointing dependencies:

### Layer 1: Core Business Logic (Independent)
- **`src/indexer.ts`** — Builds fast O(1) lookup indexes (endpoints, schemas, tags)
- **`src/formatter.ts`** — Converts data to markdown for LLM consumption
- **`src/spec-loader.ts`** — Loads & dereferences OpenAPI specs via swagger-parser

### Layer 2: Frameworks (Depends on core)
- **`src/index.ts`** — MCP Server entry point; orchestrates loaders → indexers → formatters
- MCP SDK handles tool registration and stdio transport

### Data Flow
```
OpenAPI YAML files → SpecLoader (loads + dereferences $refs)
  → APIIndexer (indexes by path, operationId, tags)
    → ResponseFormatter (markdown output)
      → MCP Tool responses to client
```

## Key Design Decisions

**Why `@apidevtools/swagger-parser`?**
- Automatic resolution of all `$ref` pointers (including circular refs)
- Validates OpenAPI structure
- No custom parsing code needed

**Why Four Separate Tools?**
- Single responsibility per tool
- Smaller responses = less token waste
- Each optimized for specific query pattern

**Why In-Memory Indexes?**
- Specs are static (no runtime changes)
- Parse once at startup, query thousands of times
- Sub-millisecond lookup performance

## Developer Workflows

### Build & Run
```bash
npm install          # Install dependencies
npm run build        # Compile TypeScript → build/
npm run dev          # Watch mode with tsx (development)
npm start            # Run compiled server
```

### Testing
```bash
npm test             # Run test/formatter.test.ts (currently limits tests only)
```

### Debug Locally
1. Run `npm run dev` — starts server in stdio mode
2. Use `test-server.mjs` to send test requests: `node test-server.mjs`
3. Check JSON output on stderr for logs

### Docker
```bash
docker build -t mcp-intacct-doc-server .
docker run --rm \
  -v /path/to/specs:/specs \
  -e SPEC_DIR=/specs \
  mcp-intacct-doc-server
```

## Project-Specific Conventions

### Environment Variables (Startup Configuration)
- `SPEC_DIR` — Directory containing `*.openapi.yaml` files (default: `data/sage-intacct-rest-api/`)
- `MAX_RESPONSE_CHARS` — Truncate responses to this limit (default: 12000)
- `LOG_LEVEL` — Structured logging: `error|warn|info|debug` (default: `info`)

### Logging Pattern
```typescript
// Use structured logging with metadata
logger.info('Spec loaded', { spec: specName, file: fullPath });
logger.error('Failed to load', { error: message });
```

### Response Truncation Pattern
```typescript
// Always apply limits before returning from tools
const truncated = truncateContent(markdown, MAX_RESPONSE_CHARS);
```

### Index Key Format
```typescript
// Endpoints indexed as: "METHOD:path"
const key = `${method.toUpperCase()}:${path}`;
```

## Tool Definitions

Four MCP tools expose the indexes:

1. **`search-endpoints`** — Substring search across paths/summaries (default limit: 10 results)
2. **`get-endpoint-docs`** — Full endpoint documentation (method + path required)
3. **`get-schema`** — Complete schema definition (name required)
4. **`list-tags`** — All API tags with endpoint counts
5. **`health`** — Readiness, counts, startup time, config in effect

See `docs/public-contract.md` for full MCP contract.

## Integration Points & Dependencies

- **OpenAPI Types** — Type definitions from `openapi-types` package; used throughout for `OpenAPIV3.*` interfaces
- **MCP SDK** — Handles tool registration, stdio transport, error handling
- **swagger-parser** — Spec loading; abstracts all $ref resolution complexity

## Critical Files & Examples

| File | Purpose | Key Pattern |
|------|---------|---|
| `src/index.ts` | Server startup & tool handlers | Tool registration + error handling |
| `src/spec-loader.ts` | OpenAPI loading | Single responsibility: defer to swagger-parser |
| `src/indexer.ts` | Fast lookups | Multiple indexes from single spec; searchEndpoints() uses scoring |
| `src/formatter.ts` | Markdown output | Recursive parameter/schema formatting; truncation applied externally |
| `src/logging.ts` | Structured logging | JSON to stderr; respects LOG_LEVEL |
| `src/limits.ts` | Size constraints | truncateContent() includes "[truncated]" notice |

## Testing & Debugging

- **Unit tests:** `npm test` — assertion-based, no framework (see `test/formatter.test.ts`)
- **Integration:** Use `test-server.mjs` to send stdio requests
- **Logs:** Check stderr for structured JSON logs; adjust `LOG_LEVEL=debug` for verbose output
- **Health check:** Call the `health` tool to verify initialization and stats

## Startup Performance

- **Startup:** 2–3 seconds (one-time parsing/indexing)
- **Query:** &lt;10ms (O(1) lookups)
- **Memory:** ~20–40MB for both Sage Intacct specs

## Patterns to Follow

✅ **DO:**
- Keep business logic (indexer, formatter) independent of MCP SDK
- Use structured logging with metadata objects
- Apply response truncation consistently
- Index by multiple keys (path, operationId, tag) for flexible queries
- Validate environment variables with fallback defaults

❌ **DON'T:**
- Modify specs at runtime; they're static
- Truncate before passing to formatter (truncate in tool handler)
- Add custom parsing; swagger-parser handles refs
- Skip null checks on optional OpenAPI fields
- Combine multiple responsibilities into one class

---

**Last Updated:** January 2026  
**Status:** 0.x (breaking changes possible before 1.0)
