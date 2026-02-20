/**
 * Integration tests for app.ts tool handlers.
 * Uses a mock app with in-memory indexer data.
 */
import assert from 'node:assert';
import { APIIndexer } from '../src/core/indexer.js';
import { ResponseFormatter } from '../src/core/formatter.js';
import { Metrics } from '../src/core/metrics.js';
import { truncateContent } from '../src/core/limits.js';
import { ValidationError, requireString, requireEnum, optionalString, optionalNumber } from '../src/core/validate.js';
import { generateExample } from '../src/core/example-generator.js';
import { analyzeSpecQuality } from '../src/core/spec-quality.js';
import { OpenAPIV3 } from 'openapi-types';

// Build a test indexer
const indexer = new APIIndexer();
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

// ── list-schemas ──────────────────────────────────────────────────────────────

const { names: allNames, total: allTotal } = indexer.listSchemas();
assert.strictEqual(allTotal, 3);
assert.ok(allNames.includes('gl-account'));

const { names: glNames } = indexer.listSchemas('gl');
assert.ok(glNames.every(n => n.startsWith('gl')), 'prefix filter should work');
assert.ok(!glNames.includes('ap-vendor'));

const { names: empty } = indexer.listSchemas('zzz');
assert.strictEqual(empty.length, 0, 'unknown prefix should return empty');

const { names: limited } = indexer.listSchemas(undefined, 1);
assert.strictEqual(limited.length, 1, 'limit should be respected');

// formatter output
const listMd = formatter.formatSchemaList(allNames, allTotal);
assert.ok(listMd.includes('gl-account'));
assert.ok(listMd.includes('3 of 3'));

// ── get-endpoints-by-tag ──────────────────────────────────────────────────────

const glEndpoints = indexer.getEndpointsByTag('General Ledger');
assert.strictEqual(glEndpoints.length, 2, 'General Ledger should have 2 endpoints');

const unknownEndpoints = indexer.getEndpointsByTag('Unknown');
assert.deepStrictEqual(unknownEndpoints, []);

const tagMd = formatter.formatEndpointsByTag('General Ledger', glEndpoints);
assert.ok(tagMd.includes('General Ledger'));
assert.ok(tagMd.includes('/objects/account'));

const emptyTagMd = formatter.formatEndpointsByTag('Unknown', []);
assert.ok(emptyTagMd.includes("No endpoints found for tag 'Unknown'"));
assert.ok(emptyTagMd.includes("list-tags"));

// ── generate-example ──────────────────────────────────────────────────────────

const postEndpoint = indexer.findEndpoint('POST', '/objects/account');
assert.ok(postEndpoint, 'should find POST /objects/account');
const reqBody = postEndpoint!.operation.requestBody as OpenAPIV3.RequestBodyObject;
const schema = reqBody.content['application/json'].schema as OpenAPIV3.SchemaObject;
const example = generateExample(schema) as Record<string, unknown>;
assert.ok('name' in example, 'required "name" should be in example');
assert.ok('code' in example, '"code" should also be in example');

const exampleMd = formatter.formatGeneratedExample('POST', '/objects/account', example);
assert.ok(exampleMd.includes('POST /objects/account'));
assert.ok(exampleMd.includes('```json'));

// ── spec-quality-report ───────────────────────────────────────────────────────

const report = analyzeSpecQuality(indexer.getEndpointsMap(), indexer.getSchemasMap());
assert.strictEqual(report.totalEndpoints, 3);
assert.ok(report.score >= 0 && report.score <= 100);
// List vendor has no description → should show up in issues
assert.ok(report.summary.endpointsWithoutDescription > 0);

const reportMd = formatter.formatQualityReport(report, 'warning', 50);
assert.ok(reportMd.includes('Score'));
assert.ok(reportMd.includes('Total endpoints'));

// ── formatEndpointDocs: Example Object unwrapping (Bug 1) ────────────────────

const opWithNamedExample = {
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
} as OpenAPIV3.OperationObject;

const namedExampleMd = formatter.formatEndpointDocs({
  path: '/test',
  method: 'POST',
  operation: opWithNamedExample,
  specName: 'test',
});
assert.ok(namedExampleMd.includes('"id": "test-123"'), 'should include payload id without value wrapper');
assert.ok(!namedExampleMd.includes('"value"'), 'should NOT include "value" wrapper key');

// ── formatEndpointDocs: allOf schema in request body (Bug 2) ─────────────────

const opWithAllOf = {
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
} as OpenAPIV3.OperationObject;

const allOfMd = formatter.formatEndpointDocs({
  path: '/test',
  method: 'POST',
  operation: opWithAllOf,
  specName: 'test',
});
assert.ok(allOfMd.includes('"id": "V-001"'), 'allOf: should render id property from merged schema');
assert.ok(allOfMd.includes('"name": "Acme"'), 'allOf: should render name property from merged schema');

// ── search with fuzzy ─────────────────────────────────────────────────────────

const fuzzyResults = indexer.searchEndpoints('acount', 5); // typo
assert.ok(fuzzyResults.length > 0, 'fuzzy search should find results for "acount"');

const multiResults = indexer.searchEndpoints('create account', 5);
assert.ok(multiResults.length > 0, 'multi-term search should return results');
assert.ok(multiResults.some(r => r.endpoint.operation.operationId === 'createAccount'));

const searchMd = formatter.formatSearchResults(multiResults, 'create account');
assert.ok(searchMd.includes('Search Results'));
assert.ok(searchMd.includes('Relevance'));

const noResults = indexer.searchEndpoints('zzzzzzz', 5);
const noResultMd = formatter.formatSearchResults(noResults, 'zzzzzzz');
assert.ok(noResultMd.includes('zzzzzzz'));

// ── validation ────────────────────────────────────────────────────────────────

assert.throws(() => requireString({}, 'method'), ValidationError);
assert.throws(() => requireEnum({ method: 'INVALID' }, 'method', ['GET', 'POST'] as const), ValidationError);
assert.strictEqual(optionalString({}, 'spec'), undefined);
assert.strictEqual(optionalNumber({}, 'limit', 10), 10);

// ── metrics latency tracking ──────────────────────────────────────────────────

const metrics = new Metrics();
metrics.recordToolLatency('search-endpoints', 45);
metrics.recordToolLatency('search-endpoints', 100);
metrics.recordCacheHit();
metrics.recordCacheMiss();
const snap = metrics.snapshot();
assert.ok('search-endpoints' in snap.toolLatencies, 'latencies should be tracked');
assert.strictEqual(snap.cacheHits, 1);
assert.strictEqual(snap.cacheMisses, 1);

console.log('app-tools integration tests passed');
