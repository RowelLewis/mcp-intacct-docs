/**
 * Integration tests for app.ts tool handlers.
 * Uses a mock app with in-memory indexer data.
 */
import { describe, test } from 'vitest';
import assert from 'node:assert';
import { APIIndexer } from '../src/core/indexer.js';
import { Logger } from '../src/core/logging.js';
import { ResponseFormatter } from '../src/core/formatter.js';
import { Metrics } from '../src/core/metrics.js';
import { truncateContent } from '../src/core/limits.js';
import { ValidationError, requireString, requireEnum, optionalString, optionalNumber } from '../src/core/validate.js';
import { generateExample } from '../src/core/example-generator.js';
import { analyzeSpecQuality } from '../src/core/spec-quality.js';
import { OpenAPIV3 } from 'openapi-types';

const indexer = new APIIndexer(new Logger('error'));
const formatter = new ResponseFormatter();

const testSpec: OpenAPIV3.Document = {
  openapi: '3.0.0',
  info: { title: 'Test', version: '1.0.0' },
  paths: {
    '/objects/account': {
      get: {
        operationId: 'listAccounts',
        summary: 'List accounts',
        description: 'Returns all accounts.',
        tags: ['General Ledger'],
        responses: { '200': { description: 'OK' } },
      },
      post: {
        operationId: 'createAccount',
        summary: 'Create account',
        tags: ['General Ledger'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string' },
                  code: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created' } },
      },
    },
    '/objects/vendor': {
      get: {
        operationId: 'listVendors',
        summary: 'List vendors',
        tags: ['Accounts Payable'],
        responses: {},
      },
    },
  },
  components: {
    schemas: {
      'gl-account': { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } } },
      'gl-journal': { type: 'object', properties: { date: { type: 'string', format: 'date' } } },
      'ap-vendor': { type: 'object', properties: { vendorId: { type: 'string' } } },
    },
  },
};

indexer.buildIndexes(testSpec, 'test');

describe('list-schemas', () => {
  test('returns all schemas', () => {
    const { names, total } = indexer.listSchemas();
    assert.strictEqual(total, 3);
    assert.ok(names.includes('gl-account'));
  });

  test('prefix filter works', () => {
    const { names } = indexer.listSchemas('gl');
    assert.ok(names.every(n => n.startsWith('gl')));
    assert.ok(!names.includes('ap-vendor'));
  });

  test('unknown prefix returns empty', () => {
    const { names } = indexer.listSchemas('zzz');
    assert.strictEqual(names.length, 0);
  });

  test('limit is respected', () => {
    const { names } = indexer.listSchemas(undefined, 1);
    assert.strictEqual(names.length, 1);
  });

  test('formatter output includes schema names and count', () => {
    const { names, total } = indexer.listSchemas();
    const md = formatter.formatSchemaList(names, total);
    assert.ok(md.includes('gl-account'));
    assert.ok(md.includes('3 of 3'));
  });
});

describe('get-endpoints-by-tag', () => {
  test('returns endpoints for known tag', () => {
    const endpoints = indexer.getEndpointsByTag('General Ledger');
    assert.strictEqual(endpoints.length, 2);
  });

  test('returns empty array for unknown tag', () => {
    assert.deepStrictEqual(indexer.getEndpointsByTag('Unknown'), []);
  });

  test('formatter includes tag name and paths', () => {
    const endpoints = indexer.getEndpointsByTag('General Ledger');
    const md = formatter.formatEndpointsByTag('General Ledger', endpoints);
    assert.ok(md.includes('General Ledger'));
    assert.ok(md.includes('/objects/account'));
  });

  test('formatter includes suggestion for unknown tag', () => {
    const md = formatter.formatEndpointsByTag('Unknown', []);
    assert.ok(md.includes("No endpoints found for tag 'Unknown'"));
    assert.ok(md.includes('list-tags'));
  });
});

describe('generate-example', () => {
  test('generates example with required and optional fields', () => {
    const endpoint = indexer.findEndpoint('POST', '/objects/account');
    assert.ok(endpoint);
    const reqBody = endpoint!.operation.requestBody as OpenAPIV3.RequestBodyObject;
    const schema = reqBody.content['application/json'].schema as OpenAPIV3.SchemaObject;
    const example = generateExample(schema) as Record<string, unknown>;
    assert.ok('name' in example);
    assert.ok('code' in example);
  });

  test('formatter output includes method, path, and JSON block', () => {
    const endpoint = indexer.findEndpoint('POST', '/objects/account');
    const reqBody = endpoint!.operation.requestBody as OpenAPIV3.RequestBodyObject;
    const schema = reqBody.content['application/json'].schema as OpenAPIV3.SchemaObject;
    const example = generateExample(schema) as Record<string, unknown>;
    const md = formatter.formatGeneratedExample('POST', '/objects/account', example);
    assert.ok(md.includes('POST /objects/account'));
    assert.ok(md.includes('```json'));
  });
});

describe('spec-quality-report', () => {
  test('analyzes spec and returns expected counts', () => {
    const report = analyzeSpecQuality(indexer.getEndpointsMap(), indexer.getSchemasMap());
    assert.strictEqual(report.totalEndpoints, 3);
    assert.ok(report.score >= 0 && report.score <= 100);
    assert.ok(report.summary.endpointsWithoutDescription > 0);
  });

  test('formatter output includes score and totals', () => {
    const report = analyzeSpecQuality(indexer.getEndpointsMap(), indexer.getSchemasMap());
    const md = formatter.formatQualityReport(report, 'warning', 50);
    assert.ok(md.includes('Score'));
    assert.ok(md.includes('Total endpoints'));
  });
});

describe('formatEndpointDocs', () => {
  test('named example: unwraps value wrapper', () => {
    const op: OpenAPIV3.OperationObject = {
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: { type: 'object', properties: { id: { type: 'string' } } } as OpenAPIV3.SchemaObject,
            examples: {
              'Create something': { value: { id: 'test-123', name: 'Test' } },
            },
          },
        },
      },
      responses: {},
    };
    const md = formatter.formatEndpointDocs({ path: '/test', method: 'POST', operation: op, specName: 'test' });
    assert.ok(md.includes('"id": "test-123"'));
    assert.ok(!md.includes('"value"'));
  });

  test('allOf schema: renders merged properties', () => {
    const op: OpenAPIV3.OperationObject = {
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              allOf: [
                { type: 'object', properties: { id: { type: 'string', example: 'V-001' }, name: { type: 'string', example: 'Acme' } } },
                { type: 'object', required: ['id', 'name'] },
              ],
            } as OpenAPIV3.SchemaObject,
          },
        },
      },
      responses: {},
    };
    const md = formatter.formatEndpointDocs({ path: '/test', method: 'POST', operation: op, specName: 'test' });
    assert.ok(md.includes('"id": "V-001"'));
    assert.ok(md.includes('"name": "Acme"'));
  });
});

describe('fuzzy search integration', () => {
  test('typo returns results', () => {
    const results = indexer.searchEndpoints('acount', 5);
    assert.ok(results.length > 0);
  });

  test('multi-term search finds correct endpoint', () => {
    const results = indexer.searchEndpoints('create account', 5);
    assert.ok(results.length > 0);
    assert.ok(results.some(r => r.endpoint.operation.operationId === 'createAccount'));
  });

  test('formatter output includes search results header', () => {
    const results = indexer.searchEndpoints('create account', 5);
    const md = formatter.formatSearchResults(results, 'create account');
    assert.ok(md.includes('Search Results'));
    assert.ok(md.includes('Relevance'));
  });

  test('no results includes query in output', () => {
    const results = indexer.searchEndpoints('zzzzzzz', 5);
    const md = formatter.formatSearchResults(results, 'zzzzzzz');
    assert.ok(md.includes('zzzzzzz'));
  });
});

describe('validation helpers', () => {
  test('requireString throws for missing field', () => {
    assert.throws(() => requireString({}, 'method'), ValidationError);
  });

  test('requireEnum throws for invalid value', () => {
    assert.throws(() => requireEnum({ method: 'INVALID' }, 'method', ['GET', 'POST'] as const), ValidationError);
  });

  test('optionalString returns undefined when absent', () => {
    assert.strictEqual(optionalString({}, 'spec'), undefined);
  });

  test('optionalNumber returns default when absent', () => {
    assert.strictEqual(optionalNumber({}, 'limit', 10), 10);
  });
});

describe('metrics', () => {
  test('tracks latency and cache hits/misses', () => {
    const metrics = new Metrics();
    metrics.recordToolLatency('search-endpoints', 45);
    metrics.recordToolLatency('search-endpoints', 100);
    metrics.recordCacheHit();
    metrics.recordCacheMiss();
    const snap = metrics.snapshot();
    assert.ok('search-endpoints' in snap.toolLatencies);
    assert.strictEqual(snap.cacheHits, 1);
    assert.strictEqual(snap.cacheMisses, 1);
  });
});

describe('truncateContent', () => {
  test('does not truncate under limit', () => {
    const text = 'a'.repeat(50);
    assert.strictEqual(truncateContent(text, 100), text);
  });
});
