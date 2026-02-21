import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { SpecLoader } from './core/spec-loader.js';
import { APIIndexer } from './core/indexer.js';
import { ResponseFormatter } from './core/formatter.js';
import { truncateContent } from './core/limits.js';
import { Logger } from './core/logging.js';
import { Metrics } from './core/metrics.js';
import { generateExample } from './core/example-generator.js';
import { analyzeSpecQuality } from './core/spec-quality.js';
import { OpenAPIV3 } from 'openapi-types';
import type { AppConfig } from './config.js';

export type ErrorCode = 'NOT_FOUND' | 'INVALID_INPUT' | 'NOT_READY' | 'INTERNAL_ERROR';

/** Internal result type — _meta is a custom extension that passes through the SDK's looseObject validator. */
type ToolHandlerResult = {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
  _meta?: { errorCode?: ErrorCode };
};

const HTTP_METHODS = ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'] as const;
const httpMethod = z.enum(HTTP_METHODS);

export function createApp(config: AppConfig, logger: Logger) {
  const loader = new SpecLoader(logger);
  const indexer = new APIIndexer(logger);
  const formatter = new ResponseFormatter();
  const metrics = new Metrics();
  let initialized = false;

  // ── Internal helpers ─────────────────────────────────────────────────────────

  function notReady(): ToolHandlerResult {
    return {
      content: [{ type: 'text', text: 'Server is still initializing. Please retry shortly.' }],
      isError: true,
      _meta: { errorCode: 'NOT_READY' },
    };
  }

  function notFound(message: string): ToolHandlerResult {
    return {
      content: [{ type: 'text', text: message }],
      isError: true,
      _meta: { errorCode: 'NOT_FOUND' },
    };
  }

  function internalError(tool: string, error: unknown): ToolHandlerResult {
    const msg = error instanceof Error ? error.message : String(error);
    logger.error('Tool handler error', { tool, error: msg });
    metrics.recordError();
    return {
      content: [{ type: 'text', text: 'An internal error occurred. Check server logs for details.' }],
      isError: true,
      _meta: { errorCode: 'INTERNAL_ERROR' },
    };
  }

  /**
   * Wraps a tool handler with metrics tracking and error catching.
   * Cast to `any` is required because our _meta extension is not in the SDK's CallToolResult type,
   * but it passes through the runtime Zod looseObject validator correctly.
   */
  async function runTool(
    name: string,
    fn: () => Promise<ToolHandlerResult>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): Promise<any> {
    const start = Date.now();
    metrics.recordToolCall(name);
    try {
      const result = await fn();
      metrics.recordToolLatency(name, Date.now() - start);
      return result;
    } catch (error) {
      metrics.recordToolLatency(name, Date.now() - start);
      return internalError(name, error);
    }
  }

  // ── Health result (shared between MCP tool and GET /health endpoint) ─────────

  function getHealthResult(): ToolHandlerResult {
    const stats = indexer.getStats();
    const snapshot = metrics.snapshot();
    const text = truncateContent(
      `# Health\n\n` +
      `- ready: ${initialized}\n` +
      `- endpoints: ${stats.endpointCount}\n` +
      `- schemas: ${stats.schemaCount}\n` +
      `- tags: ${stats.tagCount}\n` +
      `- specs: ${stats.specs.join(', ') || 'none'}\n` +
      `- maxResponseChars: ${config.maxResponseChars}\n` +
      `- totalRequests: ${snapshot.totalRequests}\n` +
      `- totalErrors: ${snapshot.totalErrors}\n` +
      `- toolCalls: ${Object.entries(snapshot.toolCalls).map(([k, v]) => `${k}:${v}`).join(', ') || 'none'}\n` +
      `- startupMs: ${snapshot.startupMs ?? 'n/a'}\n`,
      config.maxResponseChars
    );
    return { content: [{ type: 'text', text }] };
  }

  // ── Tool registration ─────────────────────────────────────────────────────────

  /**
   * Registers all MCP tools on the given McpServer instance.
   * Call this once per server (stdio) or once per request (HTTP stateless mode).
   */
  function registerTools(server: McpServer): void {
    server.tool(
      'get-endpoint-docs',
      'Get complete documentation for a specific API endpoint including parameters, request/response schemas, and examples. Example: method=GET, path=/objects/general-ledger/account/{key}',
      {
        method: httpMethod.describe('HTTP method'),
        path: z.string().describe('API endpoint path (e.g., /objects/general-ledger/account/{key})'),
      },
      ({ method, path }) => runTool('get-endpoint-docs', async () => {
        if (!initialized) return notReady();
        const endpoint = indexer.findEndpoint(method, path);
        if (!endpoint) {
          return notFound(
            `Endpoint not found: ${method} ${path}\n\nTry using 'search-endpoints' to discover available endpoints.`
          );
        }
        const docs = truncateContent(formatter.formatEndpointDocs(endpoint), config.maxResponseChars);
        return { content: [{ type: 'text', text: docs }] };
      })
    );

    server.tool(
      'search-endpoints',
      'Search for API endpoints by path, operation ID, summary, or description keywords. Supports fuzzy matching and multi-word queries. Example: query="create invoice" limit=5',
      {
        query: z.string().describe('Search term(s) to match against endpoint paths, summaries, descriptions'),
        limit: z.number().int().min(1).max(100).default(10).describe('Maximum number of results to return (default: 10, max: 100)'),
        spec: z.string().optional().describe('Limit results to a specific spec (e.g., "intacct", "general-ledger"). Omit to search all.'),
      },
      ({ query, limit, spec }) => runTool('search-endpoints', async () => {
        if (!initialized) return notReady();
        const results = indexer.searchEndpoints(query, limit, spec);
        const formatted = truncateContent(formatter.formatSearchResults(results, query), config.maxResponseChars);
        return { content: [{ type: 'text', text: formatted }] };
      })
    );

    server.tool(
      'get-schema',
      'Get detailed schema definition including all properties, types, and constraints. Example: schemaName=general-ledger-account',
      {
        schemaName: z.string().describe('Name of the schema (e.g., general-ledger-account)'),
      },
      ({ schemaName }) => runTool('get-schema', async () => {
        if (!initialized) return notReady();
        const schema = indexer.getSchema(schemaName);
        if (!schema) {
          const allSchemas = indexer.getAllSchemaNames();
          return notFound(
            `Schema '${schemaName}' not found.\n\nUse 'list-schemas' to browse available schemas. ` +
            `Available (first 20): ${allSchemas.slice(0, 20).join(', ')}${allSchemas.length > 20 ? '...' : ''}`
          );
        }
        const formatted = truncateContent(formatter.formatSchema(schemaName, schema), config.maxResponseChars);
        return { content: [{ type: 'text', text: formatted }] };
      })
    );

    server.tool(
      'list-tags',
      'List all API tags/categories with endpoint counts.',
      {
        spec: z.string().optional().describe('Limit results to a specific spec name. Omit to list all.'),
      },
      ({ spec }) => runTool('list-tags', async () => {
        if (!initialized) return notReady();
        const tags = indexer.getAllTags(spec);
        const formatted = truncateContent(formatter.formatTags(tags), config.maxResponseChars);
        return { content: [{ type: 'text', text: formatted }] };
      })
    );

    server.tool(
      'list-schemas',
      'List all available schema names, optionally filtered by prefix. Example: prefix="general-ledger"',
      {
        prefix: z.string().optional().describe('Filter schemas whose name starts with this prefix (case-insensitive)'),
        limit: z.number().int().min(1).max(500).default(50).describe('Maximum number of schemas to return (default: 50)'),
        spec: z.string().optional().describe('Limit results to a specific spec name. Omit for all specs.'),
      },
      ({ prefix, limit, spec }) => runTool('list-schemas', async () => {
        if (!initialized) return notReady();
        const { names, total } = indexer.listSchemas(prefix, limit, spec);
        const formatted = truncateContent(formatter.formatSchemaList(names, total), config.maxResponseChars);
        return { content: [{ type: 'text', text: formatted }] };
      })
    );

    server.tool(
      'get-endpoints-by-tag',
      'Get all API endpoints for a specific tag/category. Use list-tags first to see available tags. Example: tag="Accounts Payable"',
      {
        tag: z.string().describe('Tag name (exact match, case-sensitive)'),
      },
      ({ tag }) => runTool('get-endpoints-by-tag', async () => {
        if (!initialized) return notReady();
        const endpoints = indexer.getEndpointsByTag(tag);
        const formatted = truncateContent(
          formatter.formatEndpointsByTag(tag, endpoints),
          config.maxResponseChars
        );
        return { content: [{ type: 'text', text: formatted }] };
      })
    );

    server.tool(
      'generate-example',
      'Generate an example JSON request body for an API endpoint. Example: method="POST", path="/objects/accounts-payable/vendor"',
      {
        method: httpMethod.describe('HTTP method'),
        path: z.string().describe('API endpoint path'),
      },
      ({ method, path }) => runTool('generate-example', async () => {
        if (!initialized) return notReady();
        const endpoint = indexer.findEndpoint(method, path);
        if (!endpoint) {
          return notFound(`Endpoint not found: ${method} ${path}`);
        }
        const requestBody = endpoint.operation.requestBody as OpenAPIV3.RequestBodyObject | undefined;
        const schema = requestBody?.content?.['application/json']?.schema as OpenAPIV3.SchemaObject | undefined;
        if (!schema) {
          return { content: [{ type: 'text', text: `No request body schema for ${method} ${path}` }] };
        }
        const example = generateExample(schema);
        const md = truncateContent(
          formatter.formatGeneratedExample(method, path, example),
          config.maxResponseChars
        );
        return { content: [{ type: 'text', text: md }] };
      })
    );

    server.tool(
      'spec-quality-report',
      'Analyze OpenAPI spec documentation quality. Returns a score and list of issues.',
      {
        severity: z.enum(['error', 'warning', 'info']).default('warning').describe('Minimum severity to include (default: "warning")'),
        spec: z.string().optional().describe('Limit analysis to a specific spec name.'),
        limit: z.number().int().min(1).max(500).default(50).describe('Max number of issues to return (default: 50)'),
      },
      ({ severity, spec, limit }) => runTool('spec-quality-report', async () => {
        if (!initialized) return notReady();
        const report = analyzeSpecQuality(indexer.getEndpointsMap(), indexer.getSchemasMap(), spec);
        const formatted = truncateContent(
          formatter.formatQualityReport(report, severity, limit),
          config.maxResponseChars
        );
        return { content: [{ type: 'text', text: formatted }] };
      })
    );

    server.tool(
      'health',
      'Report readiness status and index statistics. Useful for readiness probes.',
      () => runTool('health', async () => getHealthResult())
    );
  }

  // ── Initialization ────────────────────────────────────────────────────────────

  async function initialize(): Promise<void> {
    const start = Date.now();
    const specsPath = config.specDir;

    const fs = await import('fs/promises');
    const path = await import('path');

    const entries = await fs.readdir(specsPath, { withFileTypes: true });
    const specFiles = entries
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.openapi.yaml'))
      .map((entry) => entry.name);

    if (specFiles.length === 0) {
      throw new Error(`No .openapi.yaml files found in ${specsPath}`);
    }

    for (const file of specFiles) {
      const specName = file.replace(/\.openapi\.yaml$/i, '');
      const fullPath = path.join(specsPath, file);
      await loader.loadSpec(specName, fullPath);

      const spec = loader.getSpec(specName);
      if (spec) {
        indexer.buildIndexes(spec, specName);
        logger.info('Spec loaded', { spec: specName, file: fullPath });
      }
    }

    initialized = true;
    const stats = indexer.getStats();
    const duration = Date.now() - start;
    metrics.recordStartup(duration);
    logger.info('Initialization complete', {
      endpoints: stats.endpointCount,
      schemas: stats.schemaCount,
      tags: stats.tagCount,
      specs: stats.specs,
      startupMs: duration,
    });
  }

  return {
    initialize,
    registerTools,
    getHealthResult,
    isInitialized: () => initialized,
    metrics,
  };
}
