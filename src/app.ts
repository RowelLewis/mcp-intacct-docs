import { SpecLoader } from './core/spec-loader.js';
import { APIIndexer } from './core/indexer.js';
import { ResponseFormatter } from './core/formatter.js';
import { truncateContent } from './core/limits.js';
import { Logger } from './core/logging.js';
import { Metrics } from './core/metrics.js';
import type { AppConfig } from './config.js';

export type ToolResponse = {
  content: Array<{ type: string; text: string }>;
  isError?: boolean;
};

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
        description: 'Search for API endpoints by path, operation ID, summary, or description keywords. Example: query="account" limit=5',
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Search term to match against endpoint paths, summaries, descriptions',
            },
            limit: {
              type: 'number',
              description: 'Maximum number of results to return (default: 10)',
              default: 10,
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
          properties: {},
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

  async function handleToolRequest(name: string, args: Record<string, unknown>): Promise<ToolResponse> {
    if (!initialized && name !== 'health') {
      return {
        content: [{ type: 'text', text: 'Server is still initializing. Please retry shortly.' }],
        isError: true,
      };
    }

    try {
      metrics.recordToolCall(name);

      switch (name) {
        case 'get-endpoint-docs': {
          const { method, path } = args as { method: string; path: string };
          const endpoint = indexer.findEndpoint(method, path);

          if (!endpoint) {
            metrics.recordError();
            return {
              content: [
                {
                  type: 'text',
                  text: `Endpoint not found: ${method} ${path}\n\nTry using 'search-endpoints' to discover available endpoints.`,
                },
              ],
            };
          }

          const docs = truncateContent(formatter.formatEndpointDocs(endpoint), config.maxResponseChars);
          return {
            content: [{ type: 'text', text: docs }],
          };
        }

        case 'search-endpoints': {
          const { query, limit = 10 } = args as { query: string; limit?: number };
          const results = indexer.searchEndpoints(query, limit);
          const formatted = truncateContent(formatter.formatSearchResults(results), config.maxResponseChars);

          return {
            content: [{ type: 'text', text: formatted }],
          };
        }

        case 'get-schema': {
          const { schemaName } = args as { schemaName: string };
          const schema = indexer.getSchema(schemaName);

          if (!schema) {
            metrics.recordError();
            const allSchemas = indexer.getAllSchemaNames();
            return {
              content: [
                {
                  type: 'text',
                  text: `Schema '${schemaName}' not found.\n\nAvailable schemas: ${allSchemas.slice(0, 20).join(', ')}${
                    allSchemas.length > 20 ? '...' : ''
                  }`,
                },
              ],
            };
          }

          const formatted = truncateContent(formatter.formatSchema(schemaName, schema), config.maxResponseChars);
          return {
            content: [{ type: 'text', text: formatted }],
          };
        }

        case 'list-tags': {
          const tags = indexer.getAllTags();
          const formatted = truncateContent(formatter.formatTags(tags), config.maxResponseChars);

          return {
            content: [{ type: 'text', text: formatted }],
          };
        }

        case 'health': {
          const stats = indexer.getStats();
          const snapshot = metrics.snapshot();
          const ready = initialized;
          const text = truncateContent(
            `# Health\n\n- ready: ${ready}\n- endpoints: ${stats.endpointCount}\n- schemas: ${stats.schemaCount}\n- tags: ${stats.tagCount}\n- specs: ${stats.specs.join(', ') || 'none'}\n- maxResponseChars: ${config.maxResponseChars}\n- totalRequests: ${snapshot.totalRequests}\n- totalErrors: ${snapshot.totalErrors}\n- toolCalls: ${
              Object.entries(snapshot.toolCalls)
                .map(([k, v]) => `${k}:${v}`)
                .join(', ') || 'none'
            }\n- startupMs: ${snapshot.startupMs ?? 'n/a'}\n`,
            config.maxResponseChars
          );
          return { content: [{ type: 'text', text }] };
        }

        default:
          throw new Error(`Unknown tool: ${name}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      metrics.recordError();
      logger.error('Tool handler error', { tool: name, error: message });
      return {
        content: [{ type: 'text', text: `Error: ${message}` }],
        isError: true,
      };
    }
  }

  return {
    initialize,
    getTools,
    handleToolRequest,
    isInitialized: () => initialized,
  };
}
