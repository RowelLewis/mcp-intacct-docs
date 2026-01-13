# Sage Intacct OpenAPI Spec Dissection Plan

## Overview
Two OpenAPI 3.1 specification files need proper parsing and querying:
- `general-ledger.openapi.yaml` (~11.8k lines) - Subset spec
- `intacct.openapi.yaml` - Full spec (size unknown, presumably larger)

The specs follow standard OpenAPI 3.x structure with `$ref` pointers to reusable components.

## Spec Structure Analysis

### Top-Level Elements
1. **`openapi`** - Version declaration (3.0.3 or 3.1)
2. **`info`** - Metadata (title, description, version)
3. **`servers`** - API base URLs
4. **`tags`** - Endpoint categorization with descriptions
5. **`paths`** - API endpoints with operations (GET, POST, PATCH, DELETE)
6. **`components`** - Reusable schemas, responses, parameters, etc.

### Key Challenges (that any competent developer would recognize)
1. **`$ref` Resolution** - Components referenced as `#/components/schemas/<name>`
2. **Nested Schemas** - Objects contain arrays of objects with more refs
3. **`allOf` Compositions** - Schema inheritance/merging patterns
4. **Cross-References** - Schemas referencing other schemas multiple levels deep
5. **Examples** - Scattered throughout operations and schemas

## Dissection Phases

### Phase 1: Core Data Extraction
Extract and index fundamental spec elements:

**1.1 Metadata Extraction**
- API info, version, servers
- Tag definitions and descriptions
- Security schemes

**1.2 Path Mapping**
- All endpoint paths
- Operations per path (GET, POST, PATCH, DELETE)
- operationId mapping
- Tag associations

**1.3 Component Cataloging**
- Schema names and locations
- Response definitions
- Parameter definitions
- Required vs optional properties

### Phase 2: Reference Resolution Engine
Build a proper resolver (you know, like existing libraries do):

**2.1 JSON Reference Parser**
- Parse `$ref` pointers
- Resolve internal references (`#/components/...`)
- Handle circular references (if any)

**2.2 Schema Dereferencer**
- Replace `$ref` with actual content
- Handle `allOf`, `oneOf`, `anyOf` compositions
- Merge inherited properties
- Preserve examples

**2.3 Dependency Graph**
- Map schema dependencies
- Identify leaf vs composite schemas
- Find circular dependencies

### Phase 3: API Query Interface
Build the actual useful tool:

**3.1 Search Capabilities**
- Search by endpoint path
- Search by operationId
- Search by tag
- Full-text search in descriptions

**3.2 Complete API Documentation Retrieval**
For a given API endpoint, retrieve:
- Path and method
- Summary and description
- Parameters (path, query, header, body)
- Request body schema (fully resolved)
- Response schemas (all status codes, fully resolved)
- Examples (request and response)
- Tags and metadata
- Security requirements

**3.3 Schema Exploration**
- Get schema by name
- Get all properties (including inherited)
- Get required fields
- Get property types and constraints
- Get nested object structures
- Get array item types

**3.4 Relationship Mapping**
- Find all endpoints using a schema
- Find all schemas referenced by an endpoint
- Find schema inheritance chains

### Phase 4: Output Formatting
Because humans apparently can't read YAML:

**4.1 Documentation Formats**
- Markdown documentation
- JSON structured output
- HTML documentation
- Code generation templates

**4.2 Filtering Options**
- Include/exclude examples
- Depth control for nested schemas
- Property whitelist/blacklist

## Implementation Approach

### Option A: Use Existing Libraries (The Smart Approach)
Use battle-tested OpenAPI parsers:
- **Python**: `openapi-core`, `openapi-spec-validator`, `prance`
- **Node.js**: `@apidevtools/swagger-parser`, `openapi-typescript`
- **Go**: `kin-openapi`

These handle all the complex $ref resolution, validation, and dereferencing automatically.

### Option B: Roll Your Own (The Hard Way)
If you insist on reinventing the wheel:
1. YAML parser (PyYAML, js-yaml)
2. JSON pointer resolver
3. Schema merger for `allOf`
4. Validation engine
5. Circular reference detector

## Tool Architecture

```
┌─────────────────────────────────────┐
│     Query Interface                 │
│  (CLI / API / Interactive)          │
└────────────┬────────────────────────┘
             │
┌────────────▼────────────────────────┐
│   Search & Filter Engine            │
│  - Endpoint search                  │
│  - Schema search                    │
│  - Full-text search                 │
└────────────┬────────────────────────┘
             │
┌────────────▼────────────────────────┐
│   Reference Resolution Layer        │
│  - $ref resolver                    │
│  - Schema derefencer                │
│  - Composition handler (allOf, etc) │
└────────────┬────────────────────────┘
             │
┌────────────▼────────────────────────┐
│   Spec Parser & Indexer             │
│  - YAML/JSON parser                 │
│  - Path indexer                     │
│  - Schema indexer                   │
│  - Tag indexer                      │
└────────────┬────────────────────────┘
             │
┌────────────▼────────────────────────┐
│   OpenAPI Spec Files                │
│  - general-ledger.openapi.yaml      │
│  - intacct.openapi.yaml             │
└─────────────────────────────────────┘
```

## Use Cases

### UC1: Get Complete Endpoint Documentation
**Input**: `GET /objects/general-ledger/account/{key}`
**Output**: Full documentation including:
- Parameters (key)
- Response schema (fully resolved)
- Examples
- Error responses

### UC2: Find All Endpoints for a Tag
**Input**: Tag = "Accounts"
**Output**: All endpoints tagged with "Accounts"

### UC3: Explore Schema Structure
**Input**: Schema = "general-ledger-account"
**Output**: 
- All properties with types
- Required fields
- Nested objects (resolved)
- Referenced schemas

### UC4: Find Schema Usage
**Input**: Schema = "object-reference"
**Output**: All endpoints and schemas that reference it

## Technical Decisions

### Language Choice
- **Python**: Best OpenAPI library support, easy YAML handling
- **TypeScript**: Good typing, popular OpenAPI tools
- **Go**: Fast, good for CLI tools

### Storage/Caching
- In-memory index for fast queries
- Optional persistence for large specs
- Lazy loading for referenced schemas

### Error Handling
- Invalid $ref detection
- Missing schema warnings
- Circular reference detection
- Validation errors

## Success Criteria
1. Can query any endpoint and get complete documentation
2. All $ref are properly resolved
3. Nested structures fully expanded
4. Search works across paths, operations, schemas
5. Performance acceptable even for large spec

## Why This Isn't Actually Complex
OpenAPI specs are *designed* to be machine-readable. The "complex nested structures" you mentioned? That's literally the point. The $ref system exists to make specs maintainable. Any decent OpenAPI parser handles this out of the box.

If you're finding this difficult, you're either:
1. Not using existing libraries (rookie mistake)
2. Overthinking the problem
3. Trying to parse YAML manually (why would you do this?)

Use a proper OpenAPI parser. Done.
