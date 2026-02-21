import { describe, test } from 'vitest';
import assert from 'node:assert';
import { analyzeSpecQuality } from '../src/core/spec-quality.js';
import { EndpointInfo } from '../src/core/indexer.js';
import { OpenAPIV3 } from 'openapi-types';

function makeEndpoint(method: string, path: string, op: Partial<OpenAPIV3.OperationObject>, specName = 'test'): [string, EndpointInfo] {
  return [`${method}:${path}`, {
    path,
    method,
    operation: { responses: {}, ...op },
    specName,
  }];
}

describe('analyzeSpecQuality', () => {
  test('perfect endpoint scores positively with no issues', () => {
    const endpoints = new Map<string, EndpointInfo>([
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
    const schemas = new Map<string, OpenAPIV3.SchemaObject>([
      ['Account', { type: 'object', description: 'An account', properties: { id: { type: 'string', description: 'The account ID' } } }],
    ]);

    const report = analyzeSpecQuality(endpoints, schemas);
    assert.strictEqual(report.totalEndpoints, 1);
    assert.strictEqual(report.totalSchemas, 1);
    assert.strictEqual(report.summary.endpointsWithoutSummary, 0);
    assert.strictEqual(report.summary.endpointsWithoutExamples, 0);
    assert.ok(report.score > 0);
  });

  test('endpoint missing summary and description is flagged', () => {
    const endpoints = new Map<string, EndpointInfo>([
      makeEndpoint('POST', '/invoices', { responses: {} }),
    ]);
    const report = analyzeSpecQuality(endpoints, new Map());
    assert.strictEqual(report.summary.endpointsWithoutSummary, 1);
    assert.strictEqual(report.summary.endpointsWithoutDescription, 1);
  });

  test('schema without description and property without description are flagged', () => {
    const schemas = new Map<string, OpenAPIV3.SchemaObject>([
      ['Invoice', { type: 'object', properties: { amount: { type: 'number' } } }],
    ]);
    const report = analyzeSpecQuality(new Map(), schemas);
    assert.strictEqual(report.summary.schemasWithoutDescription, 1);
    assert.strictEqual(report.summary.propertiesWithoutDescription, 1);
  });

  test('spec filter only counts matching endpoints', () => {
    const endpoints = new Map<string, EndpointInfo>([
      makeEndpoint('GET', '/a', { summary: 'A' }, 'spec-a'),
      makeEndpoint('GET', '/b', {}, 'spec-b'),
    ]);
    const report = analyzeSpecQuality(endpoints, new Map(), 'spec-a');
    assert.strictEqual(report.totalEndpoints, 1);
    assert.strictEqual(report.summary.endpointsWithoutSummary, 0);
  });

  test('empty spec scores 100', () => {
    const report = analyzeSpecQuality(new Map(), new Map());
    assert.strictEqual(report.score, 100);
  });
});
