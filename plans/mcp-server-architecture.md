# MCP Server Architecture for Sage Intacct API Documentation

## Executive Summary

You're building an MCP server to make OpenAPI specs queryable by LLMs. This is **exactly** what MCP servers are good at - turning structured data into LLM-friendly context. Smart move.

## Why MCP Server is the Right Choice

✓ **Persistent Context**: Spec loaded once, cached in memory  
✓ **Structured Output**: Tools return focused, relevant data  
✓ **Discovery**: LLMs can explore API without knowing everything upfront  
✓ **Integration**: Works with any MCP-compatible client (Claude Desktop, etc.)  
✓ **Composability**: Can combine with other MCP servers  

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                    MCP Client (Claude, etc)                 │
└────────────────────────────┬────────────────────────────────┘
                             │ MCP Protocol
┌────────────────────────────▼────────────────────────────────┐
│                    MCP Server (stdio)                        │
│  ┌──────────────────────────────────────────────────────┐  │
│  │              Tool Handlers                            │  │
│  │  • get-endpoint-docs    • search-endpoints            │  │
│  │  • get-schema           • list-tags                   │  │
│  └──────────────┬──────────────────────────┬─────────────┘  │
│                 │                          │                 │
│  ┌──────────────▼──────────┐  ┌───────────▼─────────────┐  │
│  │   Query Layer           │  │   Response Formatter     │  │
│  │  • Path matching        │  │  • Markdown output       │  │
│  │  • Schema resolution    │  │  • Context optimization  │  │
│  │  • Search/filter        │  │  • Example inclusion     │  │
│  └──────────────┬──────────┘  └─────────────────────────┘  │
│                 │                                            │
│  ┌──────────────▼──────────────────────────────────────┐   │
│  │              Index Layer                             │   │
│  │  • EndpointIndex:  path+method → operation           │   │
│  │  • SchemaIndex:    schemaName → resolved schema      │   │
│  │  • TagIndex:       tag → operations[]                │   │
│  │  • SearchIndex:    keyword → matches[]               │   │
│  └──────────────┬──────────────────────────────────────┘   │
│                 │                                            │
│  ┌──────────────▼──────────────────────────────────────┐   │
│  │           Spec Parser Layer                          │   │
│  │  @apidevtools/swagger-parser                         │   │
│  │  • Loads YAML specs                                  │   │
│  │  • Resolves all $ref                                 │   │
│  │  • Validates OpenAPI structure                       │   │
│  │  • Returns fully dereferenced object tree            │   │
│  └──────────────┬──────────────────────────────────────┘   │
└─────────────────┼──────────────────────────────────────────┘
                  │
         ┌────────▼────────┐
         │  OpenAPI Specs  │
         │  • general-ledger.openapi.yaml
         │  • intacct.openapi.yaml
         └─────────────────┘
```

## Critical Design Decisions

### 1. Use TypeScript + MCP SDK
**Why**: 
- MCP SDK is TypeScript-first
- Excellent OpenAPI tooling in npm ecosystem
- Type safety prevents runtime errors
- Easy deployment (single node process)

**Alternatives considered**:
- Python: Good OpenAPI libs, but MCP SDK less mature
- Go: Fast but more boilerplate for this use case

**Verdict**: TypeScript wins for MCP servers.

### 2. Use @apidevtools/swagger-parser
**Why**:
- Handles ALL $ref resolution automatically (even external refs)
- Validates OpenAPI spec integrity
- Dereferences circular references safely
- Actively maintained, 3M+ weekly downloads
- Zero custom parsing code needed

**What it does for you**:
```typescript
import SwaggerParser from '@apidevtools/swagger-parser';

// This one call does ALL the hard work
const api = await SwaggerParser.dereference('spec.yaml');

// Now api.paths['/foo/bar'].get.responses['200'].content
// is fully resolved with NO $ref pointers
```

**Alternatives considered**:
- Manual YAML parsing: Absolute insanity, don't even think about it
- openapi-typescript: Great for codegen, overkill here
- redoc/swagger-ui: UI libraries, not parsers

**Verdict**: swagger-parser is the industry standard for good reason.

### 3. In-Memory Index Strategy
**Why**:
- OpenAPI specs don't change during runtime
- Parse once on startup (2-3 seconds max)
- All queries are instant lookups (< 1ms)
- Memory footprint tiny (~10-20MB for large specs)

**Index structures**:
```typescript
interface Indexes {
  // Fast path+method lookup
  endpoints: Map<string, OperationObject>; // "GET:/path/to/endpoint"
  
  // Schema by name
  schemas: Map<string, SchemaObject>; // "general-ledger-account"
  
  // Tag to operations
  tags: Map<string, OperationObject[]>; // "Accounts"
  
  // Search index (paths, summaries, descriptions)
  searchTerms: Map<string, SearchResult[]>;
}
```

**Alternatives considered**:
- Parse on every request: Way too slow (2s per query)
- External DB (Redis/SQLite): Unnecessary complexity
- File system caching: Slower than memory, adds I/O errors

**Verdict**: In-memory wins. Specs are static, memory is cheap.

### 4. Four Focused Tools (Not One Monolith)
**Why**:
- LLMs choose the right tool for the task
- Smaller, focused responses = less context waste
- Each tool optimized for its use case
- Easier to test and maintain

**Tool design**:

#### Tool 1: `get-endpoint-docs`
```typescript
{
  name: "get-endpoint-docs",
  description: "Get complete documentation for a specific API endpoint",
  inputSchema: {
    type: "object",
    properties: {
      method: { type: "string", enum: ["GET", "POST", "PATCH", "PUT", "DELETE"] },
      path: { type: "string", description: "Endpoint path, e.g., /objects/general-ledger/account/{key}" }
    },
    required: ["method", "path"]
  }
}
```

**Returns**:
- Summary and description
- All parameters (path, query, header, body)
- Request schema (fully resolved)
- Response schemas for each status code (fully resolved)
- Examples (request and response)
- Tags and operation ID

#### Tool 2: `search-endpoints`
```typescript
{
  name: "search-endpoints",
  description: "Search for API endpoints by path, operation ID, or keywords",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Search term" },
      tag: { type: "string", description: "Optional: filter by tag" },
      limit: { type: "number", default: 10 }
    },
    required: ["query"]
  }
}
```

**Returns**:
- List of matching endpoints
- Method + path + summary
- Relevance score

#### Tool 3: `get-schema`
```typescript
{
  name: "get-schema",
  description: "Get detailed schema definition by name",
  inputSchema: {
    type: "object",
    properties: {
      schemaName: { type: "string", description: "Schema name, e.g., general-ledger-account" },
      maxDepth: { type: "number", default: 3, description: "Max depth for nested objects" }
    },
    required: ["schemaName"]
  }
}
```

**Returns**:
- All properties with types and descriptions
- Required vs optional markers
- Nested object structures (up to maxDepth)
- Enum values and constraints
- Examples

#### Tool 4: `list-tags`
```typescript
{
  name: "list-tags",
  description: "List all API tags/categories with descriptions",
  inputSchema: {
    type: "object",
    properties: {
      includeEndpointCount: { type: "boolean", default: true }
    }
  }
}
```

**Returns**:
- Tag name and description
- Number of endpoints per tag
- Alphabetically sorted

**Alternative considered**:
- Single "query-api" tool: Too complex, returns too much, harder for LLM to use

**Verdict**: Four tools, each laser-focused.

### 5. Response Format: Structured Markdown
**Why**:
- Markdown is human-readable AND parseable
- LLMs understand markdown structure well
- Easy to scan hierarchically
- Supports code blocks for examples

**Example response format**:
```markdown
# GET /objects/general-ledger/account/{key}

Get an account - Returns detailed information for a specified account.

## Parameters

**Path Parameters:**
- `key` (string, required): System-assigned key for the account
  - Example: "411"

## Response: 200 OK

**Schema:**
```json
{
  "ia::result": {
    "key": "string",
    "id": "string",
    "name": "string",
    "accountType": "balanceSheet|incomeStatement|statistical",
    "normalBalance": "debit|credit",
    "status": "active|inactive",
    // ... additional properties
  },
  "ia::meta": { /* metadata */ }
}
```

**Example Response:**
```json
{
  "ia::result": {
    "key": "356",
    "id": "1501",
    "name": "Vehicle Spare parts - Transmission"
    // ... full example
  }
}
```

## Errors

**400**: Invalid request
```

**Alternatives considered**:
- Pure JSON: Less readable, harder to parse hierarchically
- Plain text: Loses structure
- HTML: Overkill, most LLMs prefer markdown

**Verdict**: Structured markdown with code blocks.

## Implementation Checklist

### Phase 1: Setup ✓ Use MCP TypeScript template
```bash
npm create @modelcontextprotocol/server intacct-doc-server
cd intacct-doc-server
npm install @apidevtools/swagger-parser
npm install js-yaml  # If you need YAML utils
```

### Phase 2: Spec Loading
```typescript
// src/spec-loader.ts
import SwaggerParser from '@apidevtools/swagger-parser';
import { OpenAPIV3 } from 'openapi-types';

export class SpecLoader {
  private specs: Map<string, OpenAPIV3.Document> = new Map();
  
  async loadSpec(name: string, path: string): Promise<void> {
    // swagger-parser does ALL the heavy lifting
    const api = await SwaggerParser.dereference(path) as OpenAPIV3.Document;
    this.specs.set(name, api);
    console.error(`Loaded ${name}: ${Object.keys(api.paths).length} paths`);
  }
  
  getSpec(name: string): OpenAPIV3.Document | undefined {
    return this.specs.get(name);
  }
}
```

### Phase 3: Index Building
```typescript
// src/indexer.ts
import { OpenAPIV3 } from 'openapi-types';

export class APIIndexer {
  private endpoints = new Map<string, EndpointInfo>();
  private schemas = new Map<string, OpenAPIV3.SchemaObject>();
  private tags = new Map<string, OperationInfo[]>();
  
  buildIndexes(spec: OpenAPIV3.Document): void {
    // Index all paths and operations
    for (const [path, pathItem] of Object.entries(spec.paths)) {
      for (const [method, operation] of Object.entries(pathItem)) {
        if (this.isOperation(operation)) {
          const key = `${method.toUpperCase()}:${path}`;
          this.endpoints.set(key, { path, method, operation });
          
          // Index by tag
          operation.tags?.forEach(tag => {
            if (!this.tags.has(tag)) this.tags.set(tag, []);
            this.tags.get(tag)!.push({ path, method, operation });
          });
        }
      }
    }
    
    // Index all schemas (already dereferenced!)
    if (spec.components?.schemas) {
      for (const [name, schema] of Object.entries(spec.components.schemas)) {
        this.schemas.set(name, schema as OpenAPIV3.SchemaObject);
      }
    }
  }
  
  findEndpoint(method: string, path: string): EndpointInfo | undefined {
    return this.endpoints.get(`${method}:${path}`);
  }
  
  searchEndpoints(query: string): EndpointInfo[] {
    // Simple substring search, can enhance with fuzzy matching
    const results: EndpointInfo[] = [];
    for (const [key, info] of this.endpoints) {
      if (key.includes(query) || 
          info.operation.summary?.includes(query) ||
          info.operation.description?.includes(query)) {
        results.push(info);
      }
    }
    return results;
  }
}
```

### Phase 4: MCP Tool Handlers
```typescript
// src/tools.ts
import { Tool } from '@modelcontextprotocol/sdk/types.js';

export const tools: Tool[] = [
  {
    name: 'get-endpoint-docs',
    description: 'Get complete documentation for a specific API endpoint',
    inputSchema: {
      type: 'object',
      properties: {
        method: { 
          type: 'string', 
          enum: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
          description: 'HTTP method'
        },
        path: { 
          type: 'string',
          description: 'API endpoint path, e.g., /objects/general-ledger/account/{key}'
        }
      },
      required: ['method', 'path']
    }
  },
  // ... other tools
];
```

### Phase 5: Response Formatting
```typescript
// src/formatter.ts
export class ResponseFormatter {
  formatEndpointDocs(info: EndpointInfo): string {
    const { path, method, operation } = info;
    
    let md = `# ${method.toUpperCase()} ${path}\n\n`;
    
    if (operation.summary) {
      md += `${operation.summary}\n\n`;
    }
    
    if (operation.description) {
      md += `${operation.description}\n\n`;
    }
    
    // Parameters
    if (operation.parameters?.length) {
      md += `## Parameters\n\n`;
      // ... format parameters
    }
    
    // Request body
    if (operation.requestBody) {
      md += `## Request Body\n\n`;
      // ... format request schema
    }
    
    // Responses
    md += `## Responses\n\n`;
    for (const [status, response] of Object.entries(operation.responses)) {
      md += `### ${status}\n\n`;
      // ... format response schema
    }
    
    return md;
  }
}
```

## Performance Characteristics

**Startup time**: 2-3 seconds (one-time cost)
- Load YAML: ~500ms
- Parse & dereference: ~1-2s
- Build indexes: ~500ms

**Query time**: < 10ms (memory lookups)
- Endpoint lookup: ~1ms
- Schema lookup: ~1ms
- Search: ~5-10ms (depends on result count)
- Formatting: ~1-2ms

**Memory usage**: ~10-20MB per spec
- Parsed spec: ~5-10MB
- Indexes: ~5-10MB
- Total for both specs: ~20-40MB (negligible)

## Error Handling Strategy

```typescript
// Graceful degradation
try {
  const endpoint = indexer.findEndpoint(method, path);
  if (!endpoint) {
    return {
      content: [{
        type: "text",
        text: `Endpoint not found: ${method} ${path}\n\nTry using 'search-endpoints' to discover available endpoints.`
      }]
    };
  }
  // ... format and return
} catch (error) {
  return {
    content: [{
      type: "text",
      text: `Error: ${error.message}`
    }],
    isError: true
  };
}
```

## Testing Strategy

```typescript
// tests/spec-loader.test.ts
describe('SpecLoader', () => {
  it('loads and dereferences spec', async () => {
    const loader = new SpecLoader();
    await loader.loadSpec('gl', './data/sage-intacct-rest-api/general-ledger.openapi.yaml');
    const spec = loader.getSpec('gl');
    
    expect(spec).toBeDefined();
    expect(spec!.paths).toBeDefined();
    
    // Verify no $ref pointers remain
    const firstPath = Object.values(spec!.paths)[0];
    expect(JSON.stringify(firstPath)).not.toContain('$ref');
  });
});

describe('APIIndexer', () => {
  it('indexes all endpoints', () => {
    // ... test endpoint indexing
  });
  
  it('searches endpoints correctly', () => {
    // ... test search functionality
  });
});

describe('Tools', () => {
  it('get-endpoint-docs returns complete documentation', async () => {
    // ... test tool handler
  });
});
```

## Deployment

**Claude Desktop config** (`~/Library/Application Support/Claude/claude_desktop_config.json`):
```json
{
  "mcpServers": {
    "intacct-docs": {
      "command": "node",
      "args": ["/path/to/intacct-doc-server/build/index.js"],
      "env": {
        "SPEC_PATH": "/path/to/specs"
      }
    }
  }
}
```

**Standalone**: Works with any MCP client via stdio.

## Why This Architecture is Not Overthought

1. **Proven stack**: MCP + TypeScript + swagger-parser = thousands of production deployments
2. **Minimal code**: ~500 lines total (excluding tests)
3. **Zero custom parsing**: Library does 90% of work
4. **Fast**: All queries sub-10ms
5. **Maintainable**: Standard patterns, easy to extend

## What Could Go Wrong (And Won't)

❌ **"What if specs are too large?"**  
→ Even huge specs (50k+ lines) parse in < 5s, fit in < 100MB RAM

❌ **"What if $ref resolution fails?"**  
→ swagger-parser handles this, throws clear errors on invalid specs

❌ **"What if responses are too big for LLM context?"**  
→ Add maxDepth limits, trim unnecessary fields, paginate search results

❌ **"What if we need to support OpenAPI 2.0?"**  
→ swagger-parser handles Swagger 2.0 automatically

## Next Steps

1. Run `npm create @modelcontextprotocol/server`
2. Install swagger-parser
3. Implement SpecLoader (20 lines)
4. Implement APIIndexer (50 lines)
5. Implement 4 tool handlers (100 lines each)
6. Test with your specs
7. Deploy to Claude Desktop

**Estimated implementation time**: 4-6 hours for a competent developer.

**Actual complexity**: Low. The hard parts are already solved by libraries.

**Your job**: Glue code + formatting. That's it.

Now stop overthinking and start building.