import { describe, test } from 'vitest';
import assert from 'node:assert';
import { APIIndexer } from '../src/core/indexer.js';
import { Logger } from '../src/core/logging.js';
import { OpenAPIV3 } from 'openapi-types';

function makeSpec(specName: string, paths: OpenAPIV3.PathsObject, schemas: Record<string, OpenAPIV3.SchemaObject> = {}): OpenAPIV3.Document {
  return {
    openapi: '3.0.0',
    info: { title: specName, version: '1.0.0' },
    paths,
    components: { schemas },
  };
}

const indexer = new APIIndexer(new Logger('error'));

const spec1 = makeSpec('spec-a', {
  '/accounts': {
    get: { operationId: 'listAccounts', summary: 'List accounts', tags: ['Accounting'], responses: {} },
    post: { operationId: 'createAccount', summary: 'Create account', tags: ['Accounting'], responses: {} },
  },
  '/invoices': {
    get: { operationId: 'listInvoices', summary: 'List invoices', tags: ['Billing'], responses: {} },
  },
}, {
  'Account': { type: 'object', properties: { id: { type: 'string' } } },
  'Invoice': { type: 'object', properties: { amount: { type: 'number' } } },
});

const spec2 = makeSpec('spec-b', {
  '/vendors': {
    get: { operationId: 'listVendors', summary: 'List vendors', tags: ['Accounting'], responses: {} },
  },
}, {
  'Vendor': { type: 'object', properties: { name: { type: 'string' } } },
});

indexer.buildIndexes(spec1, 'spec-a');
indexer.buildIndexes(spec2, 'spec-b');

describe('findEndpoint', () => {
  test('finds an existing endpoint', () => {
    const found = indexer.findEndpoint('GET', '/accounts');
    assert.ok(found);
    assert.strictEqual(found.specName, 'spec-a');
  });

  test('returns undefined for non-existent endpoint', () => {
    assert.strictEqual(indexer.findEndpoint('DELETE', '/accounts'), undefined);
  });
});

describe('searchEndpoints', () => {
  test('exact match returns results', () => {
    const results = indexer.searchEndpoints('account', 10);
    assert.ok(results.length > 0);
    assert.ok(results[0].score > 0);
  });

  test('fuzzy typo returns results', () => {
    const results = indexer.searchEndpoints('acount', 10);
    assert.ok(results.length > 0);
  });

  test('multi-term search returns results', () => {
    const results = indexer.searchEndpoints('list accounts', 10);
    assert.ok(results.length > 0);
    assert.ok(results.some(r => r.endpoint.operation.operationId === 'listAccounts'));
  });

  test('spec filter restricts to matching spec', () => {
    const results = indexer.searchEndpoints('list', 10, 'spec-b');
    assert.ok(results.every(r => r.endpoint.specName === 'spec-b'));
  });

  test('respects limit', () => {
    const results = indexer.searchEndpoints('list', 1);
    assert.strictEqual(results.length, 1);
  });
});

describe('listSchemas', () => {
  test('returns all schemas without filter', () => {
    const { names, total } = indexer.listSchemas();
    assert.strictEqual(total, 3);
    assert.ok(names.includes('Account'));
    assert.ok(names.includes('Invoice'));
    assert.ok(names.includes('Vendor'));
  });

  test('prefix filter works case-insensitively', () => {
    const { names } = indexer.listSchemas('acc');
    assert.ok(names.every(n => n.toLowerCase().startsWith('acc')));
  });

  test('spec filter excludes other specs', () => {
    const { names } = indexer.listSchemas(undefined, 50, 'spec-a');
    assert.ok(!names.includes('Vendor'));
    assert.ok(names.includes('Account'));
  });

  test('respects limit', () => {
    const { names } = indexer.listSchemas(undefined, 2);
    assert.strictEqual(names.length, 2);
  });
});

describe('getAllTags', () => {
  test('returns all tags', () => {
    const tags = indexer.getAllTags();
    assert.ok(tags.some(t => t.name === 'Accounting'));
    assert.ok(tags.some(t => t.name === 'Billing'));
  });

  test('spec filter returns correct counts', () => {
    const tags = indexer.getAllTags('spec-a');
    const accounting = tags.find(t => t.name === 'Accounting');
    assert.ok(accounting);
    assert.strictEqual(accounting!.count, 2);
  });
});

describe('getEndpointsByTag', () => {
  test('returns endpoints for known tag', () => {
    const endpoints = indexer.getEndpointsByTag('Accounting');
    assert.ok(endpoints.length >= 2);
  });

  test('returns empty array for unknown tag', () => {
    assert.deepStrictEqual(indexer.getEndpointsByTag('NonExistent'), []);
  });
});

describe('getLoadedSpecs', () => {
  test('returns all loaded spec names', () => {
    const specs = indexer.getLoadedSpecs();
    assert.ok(specs.includes('spec-a'));
    assert.ok(specs.includes('spec-b'));
  });
});

describe('getSchema', () => {
  test('finds an existing schema', () => {
    const schema = indexer.getSchema('Account');
    assert.ok(schema);
    assert.strictEqual(schema!.type, 'object');
  });

  test('returns undefined for unknown schema', () => {
    assert.strictEqual(indexer.getSchema('NonExistent'), undefined);
  });
});
