import { SpecLoader } from './core/spec-loader.js';
import { APIIndexer } from './core/indexer.js';
import { ResponseFormatter } from './core/formatter.js';
import { truncateContent } from './core/limits.js';
import { Logger } from './core/logging.js';
import { Metrics } from './core/metrics.js';
import { ValidationError, requireString, requireEnum, optionalString, optionalNumber } from './core/validate.js';
import { generateExample } from './core/example-generator.js';
import { analyzeSpecQuality } from './core/spec-quality.js';
import { OpenAPIV3 } from 'openapi-types';
import type { AppConfig } from './config.js';

export type ErrorCode = 'NOT_FOUND' | 'INVALID_INPUT' | 'NOT_READY' | 'INTERNAL_ERROR';

export type ToolResponse = {
  content: Array<{ type: string; text: string }>;
  isError?: boolean;
  _meta?: {
    errorCode?: ErrorCode;
  };
};

const HTTP_METHODS = ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'] as const;

export function createApp(config: AppConfig, logger: Logger) {
  const loader = new SpecLoader();
  const indexer = new APIIndexer();
  const formatter = new ResponseFormatter();
  const metrics = new Metrics();
  let initialized = false;

  function getTools() {
    return [
      {
        name: 'get-endpoint-docs',
        description:
          'Get complete documentation for a specific API endpoint including parameters, request/response schemas, and examples. Example: method=GET, path=/objects/general-ledger/account/{key}',
        inputSchema: {
          type: 'object',
          properties: {
            method: {
              type: 'string',
              enum: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
              description: 'HTTP method',
            },
            path: {
              type: 'string',
              description: 'API endpoint path (e.g., /objects/general-ledger/account/{key})',
            },
          },
          required: ['method', 'path'],
        },
      },
      {
        name: 'search-endpoints',
        description: 'Search for API endpoints by path, operation ID, summary, or description keywords. Supports fuzzy matching and multi-word queries. Example: query="create invoice" limit=5',
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Search term(s) to match against endpoint paths, summaries, descriptions',
            },
            limit: {
              type: 'number',
              description: 'Maximum number of results to return (default: 10, max: 100)',
              default: 10,
            },
            spec: {
              type: 'string',
              description: 'Limit results to a specific spec (e.g., "intacct", "general-ledger"). Omit to search all.',
            },
          },
          required: ['query'],
        },
      },
      {
        name: 'get-schema',
        description: 'Get detailed schema definition including all properties, types, and constraints. Example: schemaName=general-ledger-account',
        inputSchema: {
          type: 'object',
          properties: {
            schemaName: {
              type: 'string',
              description: 'Name of the schema (e.g., general-ledger-account)',
            },
          },
          required: ['schemaName'],
        },
      },
      {
        name: 'list-tags',
        description: 'List all API tags/categories with endpoint counts.',
        inputSchema: {
          type: 'object',
          properties: {
            spec: {
              type: 'string',
              description: 'Limit results to a specific spec name. Omit to list all.',
            },
          },
        },
      },
      {
        name: 'list-schemas',
        description: 'List all available schema names, optionally filtered by prefix. Example: prefix="general-ledger"',
        inputSchema: {
          type: 'object',
          properties: {
            prefix: {
              type: 'string',
              description: 'Filter schemas whose name starts with this prefix (case-insensitive)',
            },
            limit: {
              type: 'number',
              description: 'Maximum number of schemas to return (default: 50)',
              default: 50,
            },
            spec: {
              type: 'string',
              description: 'Limit results to a specific spec name. Omit for all specs.',
            },
          },
        },
      },
      {
        name: 'get-endpoints-by-tag',
        description: 'Get all API endpoints for a specific tag/category. Use list-tags first to see available tags. Example: tag="Accounts Payable"',
        inputSchema: {
          type: 'object',
          properties: {
            tag: {
              type: 'string',
              description: 'Tag name (exact match, case-sensitive)',
            },
          },
          required: ['tag'],
        },
      },
      {
        name: 'generate-example',
        description: 'Generate an example JSON request body for an API endpoint. Example: method="POST", path="/objects/accounts-payable/vendor"',
        inputSchema: {
          type: 'object',
          properties: {
            method: {
              type: 'string',
              enum: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
              description: 'HTTP method',
            },
            path: {
              type: 'string',
              description: 'API endpoint path',
            },
          },
          required: ['method', 'path'],
        },
      },
      {
        name: 'spec-quality-report',
        description: 'Analyze OpenAPI spec documentation quality. Returns a score and list of issues.',
        inputSchema: {
          type: 'object',
          properties: {
            severity: {
              type: 'string',
              enum: ['error', 'warning', 'info'],
              description: 'Minimum severity to include (default: "warning")',
            },
            spec: {
              type: 'string',
              description: 'Limit analysis to a specific spec name.',
            },
            limit: {
              type: 'number',
              description: 'Max number of issues to return (default: 50)',
            },
          },
        },
      },
      {
        name: 'health',
        description: 'Report readiness status and index statistics. Useful for readiness probes.',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
    ];
  }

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

  function notReady(): ToolResponse {
    return {
      content: [{ type: 'text', text: 'Server is still initializing. Please retry shortly.' }],
      isError: true,
      _meta: { errorCode: 'NOT_READY' },
    };
  }

  function notFound(message: string): ToolResponse {
    return {
      content: [{ type: 'text', text: message }],
      isError: true,
      _meta: { errorCode: 'NOT_FOUND' },
    };
  }

  async function handleToolRequest(name: string, args: Record<string, unknown>): Promise<ToolResponse> {
    if (!initialized && name !== 'health') {
      return notReady();
    }

    const toolStart = Date.now();

    try {
      metrics.recordToolCall(name);

      let result: ToolResponse;

      switch (name) {
        case 'get-endpoint-docs': {
          const method = requireEnum(args, 'method', HTTP_METHODS);
          const path = requireString(args, 'path');
          const endpoint = indexer.findEndpoint(method, path);

          if (!endpoint) {
            metrics.recordError();
            result = notFound(
              `Endpoint not found: ${method} ${path}\n\nTry using 'search-endpoints' to discover available endpoints.`
            );
            break;
          }

          const docs = truncateContent(formatter.formatEndpointDocs(endpoint), config.maxResponseChars);
          result = { content: [{ type: 'text', text: docs }] };
          break;
        }

        case 'search-endpoints': {
          const query = requireString(args, 'query');
          const limit = optionalNumber(args, 'limit', 10, 1, 100);
          const spec = optionalString(args, 'spec');
          const results = indexer.searchEndpoints(query, limit, spec);
          const formatted = truncateContent(formatter.formatSearchResults(results, query), config.maxResponseChars);
          result = { content: [{ type: 'text', text: formatted }] };
          break;
        }

        case 'get-schema': {
          const schemaName = requireString(args, 'schemaName');
          const schema = indexer.getSchema(schemaName);

          if (!schema) {
            metrics.recordError();
            const allSchemas = indexer.getAllSchemaNames();
            result = notFound(
              `Schema '${schemaName}' not found.\n\nUse 'list-schemas' to browse available schemas. ` +
              `Available (first 20): ${allSchemas.slice(0, 20).join(', ')}${allSchemas.length > 20 ? '...' : ''}`
            );
            break;
          }

          const formatted = truncateContent(formatter.formatSchema(schemaName, schema), config.maxResponseChars);
          result = { content: [{ type: 'text', text: formatted }] };
          break;
        }

        case 'list-tags': {
          const spec = optionalString(args, 'spec');
          const tags = indexer.getAllTags(spec);
          const formatted = truncateContent(formatter.formatTags(tags), config.maxResponseChars);
          result = { content: [{ type: 'text', text: formatted }] };
          break;
        }

        case 'list-schemas': {
          const prefix = optionalString(args, 'prefix');
          const limit = optionalNumber(args, 'limit', 50, 1, 500);
          const spec = optionalString(args, 'spec');
          const { names, total } = indexer.listSchemas(prefix, limit, spec);
          const formatted = truncateContent(formatter.formatSchemaList(names, total), config.maxResponseChars);
          result = { content: [{ type: 'text', text: formatted }] };
          break;
        }

        case 'get-endpoints-by-tag': {
          const tag = requireString(args, 'tag');
          const endpoints = indexer.getEndpointsByTag(tag);
          const formatted = truncateContent(
            formatter.formatEndpointsByTag(tag, endpoints),
            config.maxResponseChars
          );
          result = { content: [{ type: 'text', text: formatted }] };
          break;
        }

        case 'generate-example': {
          const method = requireEnum(args, 'method', HTTP_METHODS);
          const path = requireString(args, 'path');
          const endpoint = indexer.findEndpoint(method, path);

          if (!endpoint) {
            metrics.recordError();
            result = notFound(`Endpoint not found: ${method} ${path}`);
            break;
          }

          const requestBody = endpoint.operation.requestBody as OpenAPIV3.RequestBodyObject | undefined;
          const schema = requestBody?.content?.['application/json']?.schema as OpenAPIV3.SchemaObject | undefined;

          if (!schema) {
            result = {
              content: [{ type: 'text', text: `No request body schema for ${method} ${path}` }],
            };
            break;
          }

          const example = generateExample(schema);
          const md = truncateContent(
            formatter.formatGeneratedExample(method, path, example),
            config.maxResponseChars
          );
          result = { content: [{ type: 'text', text: md }] };
          break;
        }

        case 'spec-quality-report': {
          const severityArg = optionalString(args, 'severity') ?? 'warning';
          const severity = (['error', 'warning', 'info'] as const).includes(severityArg as 'error' | 'warning' | 'info')
            ? (severityArg as 'error' | 'warning' | 'info')
            : 'warning';
          const spec = optionalString(args, 'spec');
          const limit = optionalNumber(args, 'limit', 50, 1, 500);
          const report = analyzeSpecQuality(indexer.getEndpointsMap(), indexer.getSchemasMap(), spec);
          const formatted = truncateContent(
            formatter.formatQualityReport(report, severity, limit),
            config.maxResponseChars
          );
          result = { content: [{ type: 'text', text: formatted }] };
          break;
        }

        case 'health': {
          const stats = indexer.getStats();
          const snapshot = metrics.snapshot();
          const ready = initialized;
          const cacheInfo = `cacheHits: ${snapshot.cacheHits}, cacheMisses: ${snapshot.cacheMisses}`;
          const text = truncateContent(
            `# Health\n\n` +
            `- ready: ${ready}\n` +
            `- endpoints: ${stats.endpointCount}\n` +
            `- schemas: ${stats.schemaCount}\n` +
            `- tags: ${stats.tagCount}\n` +
            `- specs: ${stats.specs.join(', ') || 'none'}\n` +
            `- maxResponseChars: ${config.maxResponseChars}\n` +
            `- totalRequests: ${snapshot.totalRequests}\n` +
            `- totalErrors: ${snapshot.totalErrors}\n` +
            `- toolCalls: ${Object.entries(snapshot.toolCalls).map(([k, v]) => `${k}:${v}`).join(', ') || 'none'}\n` +
            `- startupMs: ${snapshot.startupMs ?? 'n/a'}\n` +
            `- ${cacheInfo}\n`,
            config.maxResponseChars
          );
          result = { content: [{ type: 'text', text }] };
          break;
        }

        default:
          throw new Error(`Unknown tool: ${name}`);
      }

      metrics.recordToolLatency(name, Date.now() - toolStart);
      return result;

    } catch (error) {
      metrics.recordToolLatency(name, Date.now() - toolStart);

      if (error instanceof ValidationError) {
        return {
          content: [{ type: 'text', text: error.message }],
          isError: true,
          _meta: { errorCode: 'INVALID_INPUT' },
        };
      }

      const rawMessage = error instanceof Error ? error.message : String(error);
      metrics.recordError();
      logger.error('Tool handler error', { tool: name, error: rawMessage });
      return {
        content: [{ type: 'text', text: 'An internal error occurred. Check server logs for details.' }],
        isError: true,
        _meta: { errorCode: 'INTERNAL_ERROR' },
      };
    }
  }

  return {
    initialize,
    getTools,
    handleToolRequest,
    isInitialized: () => initialized,
    metrics,
  };
}
