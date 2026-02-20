import assert from 'node:assert';
import { analyzeSpecQuality } from '../src/core/spec-quality.js';
import { EndpointInfo } from '../src/core/indexer.js';
import { OpenAPIV3 } from 'openapi-types';

function makeEndpoint(method: string, path: string, op: Partial<OpenAPIV3.OperationObject>, specName = 'test'): [string, EndpointInfo] {
  const key = `${method}:${path}`;
  return [key, {
    path,
    method,
    operation: { responses: {}, ...op },
    specName,
  }];
}

// Perfect endpoint: has summary, description, and response example
const perfectEndpoints = new Map<string, EndpointInfo>([
  makeEndpoint('GET', '/accounts', {
    summary: 'List accounts',
    description: 'Returns all accounts.',
    responses: {
      '200': {
        description: 'Success',
        content: { 'application/json': { schema: {}, example: [{ id: '1' }] } },
      },
    },
  }),
]);

const perfectSchemas = new Map<string, OpenAPIV3.SchemaObject>([
  ['Account', { type: 'object', description: 'An account', properties: { id: { type: 'string', description: 'The account ID' } } }],
]);

const perfectReport = analyzeSpecQuality(perfectEndpoints, perfectSchemas);
assert.strictEqual(perfectReport.totalEndpoints, 1);
assert.strictEqual(perfectReport.totalSchemas, 1);
assert.strictEqual(perfectReport.summary.endpointsWithoutSummary, 0, 'no missing summaries');
assert.strictEqual(perfectReport.summary.endpointsWithoutExamples, 0, 'no missing examples');
assert.ok(perfectReport.score > 0, 'score should be positive');

// Endpoint missing summary and description
const badEndpoints = new Map<string, EndpointInfo>([
  makeEndpoint('POST', '/invoices', { responses: {} }),
]);

const emptySchemas = new Map<string, OpenAPIV3.SchemaObject>();
const badReport = analyzeSpecQuality(badEndpoints, emptySchemas);
assert.strictEqual(badReport.summary.endpointsWithoutSummary, 1);
assert.strictEqual(badReport.summary.endpointsWithoutDescription, 1);

// Schema without description, property without description
const undocSchemas = new Map<string, OpenAPIV3.SchemaObject>([
  ['Invoice', { type: 'object', properties: { amount: { type: 'number' } } }],
]);
const schemaReport = analyzeSpecQuality(new Map(), undocSchemas);
assert.strictEqual(schemaReport.summary.schemasWithoutDescription, 1);
assert.strictEqual(schemaReport.summary.propertiesWithoutDescription, 1);

// Spec filter — only count matching endpoints
const multiSpecEndpoints = new Map<string, EndpointInfo>([
  makeEndpoint('GET', '/a', { summary: 'A' }, 'spec-a'),
  makeEndpoint('GET', '/b', {}, 'spec-b'),
]);
const filteredReport = analyzeSpecQuality(multiSpecEndpoints, emptySchemas, 'spec-a');
assert.strictEqual(filteredReport.totalEndpoints, 1, 'spec filter should only count spec-a endpoints');
assert.strictEqual(filteredReport.summary.endpointsWithoutSummary, 0, 'spec-a endpoint has a summary');

// Empty spec returns score 100
const emptyReport = analyzeSpecQuality(new Map(), new Map());
assert.strictEqual(emptyReport.score, 100, 'empty spec should score 100');

console.log('spec-quality tests passed');
