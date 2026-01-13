# Sage Intacct Documentation MCP Server

MCP server providing queryable access to Sage Intacct REST API documentation from OpenAPI specifications.

## Quick Start (5 minutes)

1) **Run via Docker** (includes bundled specs):
```bash
docker run --rm \
  -e MAX_RESPONSE_CHARS=12000 \
  -e SPEC_DIR=/app/data/sage-intacct-rest-api \
  ghcr.io/your-org/mcp-intacct-doc-server:latest
```

If you want to load your own specs, bind mount a directory containing `*.openapi.yaml` files:
```bash
docker run --rm \
  -v /path/to/specs:/specs \
  -e SPEC_DIR=/specs \
  ghcr.io/your-org/mcp-intacct-doc-server:latest
```

2) **Wire into Claude Desktop** (example): add to `claude_desktop_config.json`:
```json
{
  "mcpServers": {
    "intacct-docs": {
      "command": "docker",
      "args": ["run", "-i", "ghcr.io/your-org/mcp-intacct-doc-server:latest"]
    }
  }
}
```

3) **Try a prompt** (once connected):
- "Search Intacct endpoints about accounts using `search-endpoints` with query `account`."
- Then call `get-endpoint-docs` on one of the returned paths.

For client configs (Claude/Continue/Cursor) and examples, see `docs/clients/` and `examples/`.

Public MCP contract is documented in `docs/public-contract.md`.

## Architecture

Clean, SOLID principles throughout:

- **Single Responsibility**: Each class has one job
- **Open/Closed**: Extension through composition, not modification  
- **Dependency Inversion**: Core logic independent of frameworks
- **Interface Segregation**: Four focused tools, not one monolith

### Components

```
src/
├── index.ts          # MCP server entry point
├── spec-loader.ts    # OpenAPI spec loading and dereferencing
├── indexer.ts        # Fast lookup indexes for endpoints/schemas
└── formatter.ts      # Markdown response formatting
```

## Installation

```bash
npm install
npm run build
```

Node.js: >=18 (see `engines` in package.json)

Environment variables (optional):

| Name | Default | Description |
| --- | --- | --- |
| `MAX_RESPONSE_CHARS` | `12000` | Maximum characters returned per tool response; output is truncated with a notice when exceeded. |
| `LOG_LEVEL` | `info` | Structured log level: `error`, `warn`, `info`, `debug`. |
| `SPEC_DIR` | `./data/sage-intacct-rest-api` | Directory scanned for `*.openapi.yaml` files; all found specs are loaded and indexed. |

## Usage

### As MCP Server

Add to Claude Desktop config (`~/Library/Application Support/Claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "intacct-docs": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-intacct-doc-server-2/build/index.js"]
    }
  }
}
```

Restart Claude Desktop.

### Development

```bash
npm run dev  # Watch mode with tsx
```

### Tests

```bash
npm test
```

## Tools

### `get-endpoint-docs`

Get complete documentation for a specific API endpoint.

**Input:**
```json
{
  "method": "GET",
  "path": "/objects/general-ledger/account/{key}"
}
```

**Returns:** Full endpoint documentation including parameters, request/response schemas, examples.

### `search-endpoints`

Search for endpoints by keyword.

**Input:**
```json
{
  "query": "account",
  "limit": 10
}
```

**Returns:** List of matching endpoints with scores.

### `get-schema`

Get detailed schema definition.

**Input:**
```json
{
  "schemaName": "general-ledger-account"
}
```

**Returns:** Complete schema with all properties, types, constraints.

### `list-tags`

List all API tags/categories.

**Input:** None

**Returns:** All tags with endpoint counts.

### `health`

Returns readiness state and index statistics.

**Input:** None

**Returns:** Ready flag, counts for endpoints/schemas/tags, loaded specs, and `MAX_RESPONSE_CHARS` in effect.

## Performance

- **Startup:** 2-3 seconds (one-time spec loading and indexing)
- **Query:** < 10ms (in-memory lookups)
- **Memory:** ~20-40MB for both specs
- **Response limits:** Outputs are truncated to `MAX_RESPONSE_CHARS` with a notice to prevent oversized payloads.

## How It Works

1. **Startup**: Load OpenAPI specs, resolve all `$ref` pointers using `@apidevtools/swagger-parser`
2. **Indexing**: Build fast lookup maps (path→endpoint, name→schema, tag→endpoints)
3. **Query**: O(1) lookups, no parsing overhead
4. **Format**: Convert to structured markdown for LLM consumption

## Design Decisions

### Why `@apidevtools/swagger-parser`?

- Handles ALL `$ref` resolution automatically (including circular refs)
- Validates OpenAPI structure
- 3M+ weekly downloads, battle-tested
- Zero custom parsing code needed

### Why In-Memory Indexes?

- OpenAPI specs are static (no runtime changes)
- Parse once, query thousands of times
- Sub-millisecond lookup times
- Memory footprint negligible

### Why Four Tools?

- LLMs choose the right tool for the task
- Smaller responses = less context waste
- Each tool optimized for specific use case
- Easier to test and maintain

## Clean Code Principles Applied

**Single Responsibility Principle:**
- `SpecLoader`: Loads specs. That's it.
- `APIIndexer`: Indexes data. Nothing else.
- `ResponseFormatter`: Formats output. Period.

**Open/Closed Principle:**
- Add new tools without modifying existing code
- Extend formatting without changing indexing

**Dependency Inversion:**
- Core logic (indexer, formatter) independent of MCP SDK
- Could swap MCP for REST API without touching business logic

**Interface Segregation:**
- Four focused tools instead of one "do everything" tool
- Each with clear, specific purpose

**Don't Repeat Yourself:**
- `swagger-parser` handles all ref resolution
- No duplicate parsing logic
- Single source of truth for formatting

## Testing

```bash
# Test individual components
npm test

# Test with actual specs
npm run dev
# Then interact via MCP client
```

## Troubleshooting

**Server won't start:**
- Check that `data/sage-intacct-rest-api/general-ledger.openapi.yaml` exists
- Run `npm run build` to compile TypeScript
- Check stderr for initialization messages

**Endpoint not found:**
- Use `search-endpoints` to discover available paths
- Check method case (uppercase: GET, POST, etc.)
- Verify path exactly matches spec

**Schema not found:**
- Use `list-tags` or search to explore API structure
- Schema names are case-sensitive

## Docker

Build and run:

```bash
docker build -t mcp-intacct-doc-server .
docker run --rm -e MAX_RESPONSE_CHARS=12000 -e SPEC_DIR=/app/data/sage-intacct-rest-api mcp-intacct-doc-server
```

To load custom specs:
```bash
docker run --rm \
  -v /path/to/specs:/specs \
  -e SPEC_DIR=/specs \
  mcp-intacct-doc-server
```

## Azure (manual)

See `docs/azure-manual-deploy.md` for a step-by-step guide using Azure Container Registry plus Azure Container Apps (or Azure Container Instances) with the provided Dockerfile.

## Operations

- Health: use the `health` tool for readiness + counts/metrics.
- Logs: structured JSON to stdout/stderr; adjust with `LOG_LEVEL`.
- Runbook: see `docs/ops-runbook.md`.

## Versioning

- Current status: 0.x (breaking changes possible). Tool names/descriptions may stabilize in a future 1.0.

## License

MIT
