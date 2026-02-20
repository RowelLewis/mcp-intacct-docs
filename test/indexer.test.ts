import assert from 'node:assert';
import { APIIndexer } from '../src/core/indexer.js';
import { OpenAPIV3 } from 'openapi-types';

function makeSpec(specName: string, paths: OpenAPIV3.PathsObject, schemas: Record<string, OpenAPIV3.SchemaObject> = {}): OpenAPIV3.Document {
  return {
    openapi: '3.0.0',
    info: { title: specName, version: '1.0.0' },
    paths,
    components: { schemas },
  };
}

const indexer = new APIIndexer();

// Build a minimal spec with two endpoints in different specs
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

// findEndpoint
const found = indexer.findEndpoint('GET', '/accounts');
assert.ok(found, 'should find GET /accounts');
assert.strictEqual(found.specName, 'spec-a');

assert.strictEqual(indexer.findEndpoint('DELETE', '/accounts'), undefined, 'non-existent endpoint should return undefined');

// searchEndpoints — exact match
const exact = indexer.searchEndpoints('account', 10);
assert.ok(exact.length > 0, 'should find results for "account"');
assert.ok(exact[0].score > 0);

// searchEndpoints — fuzzy typo
const fuzzy = indexer.searchEndpoints('acount', 10); // typo
assert.ok(fuzzy.length > 0, 'fuzzy search should find results for "acount" typo');

// searchEndpoints — multi-term
const multi = indexer.searchEndpoints('list accounts', 10);
assert.ok(multi.length > 0, 'multi-term should find results');
assert.ok(multi.some(r => r.endpoint.operation.operationId === 'listAccounts'));

// searchEndpoints — spec filter
const specFiltered = indexer.searchEndpoints('list', 10, 'spec-b');
assert.ok(specFiltered.every(r => r.endpoint.specName === 'spec-b'), 'spec filter should only return spec-b results');

// searchEndpoints — limit
const limited = indexer.searchEndpoints('list', 1);
assert.strictEqual(limited.length, 1, 'should respect limit');

// listSchemas — no filter
const { names: allNames, total: allTotal } = indexer.listSchemas();
assert.strictEqual(allTotal, 3, 'should have 3 schemas total');
assert.ok(allNames.includes('Account'));
assert.ok(allNames.includes('Invoice'));
assert.ok(allNames.includes('Vendor'));

// listSchemas — prefix filter
const { names: prefixNames, total: prefixTotal } = indexer.listSchemas('acc');
assert.ok(prefixNames.every(n => n.toLowerCase().startsWith('acc')), 'prefix filter should work case-insensitively');

// listSchemas — spec filter
const { names: specNames } = indexer.listSchemas(undefined, 50, 'spec-a');
assert.ok(!specNames.includes('Vendor'), 'spec filter should exclude spec-b schemas');
assert.ok(specNames.includes('Account'));

// listSchemas — limit
const { names: limitedSchemas } = indexer.listSchemas(undefined, 2);
assert.strictEqual(limitedSchemas.length, 2, 'should respect limit');

// getAllTags — no filter
const allTags = indexer.getAllTags();
assert.ok(allTags.some(t => t.name === 'Accounting'));
assert.ok(allTags.some(t => t.name === 'Billing'));

// getAllTags — spec filter
const specTags = indexer.getAllTags('spec-a');
const accountingTag = specTags.find(t => t.name === 'Accounting');
assert.ok(accountingTag, 'Accounting tag should exist in spec-a');
assert.strictEqual(accountingTag!.count, 2, 'spec-a Accounting should have 2 endpoints');

// getEndpointsByTag
const accountingEndpoints = indexer.getEndpointsByTag('Accounting');
assert.ok(accountingEndpoints.length >= 2, 'Accounting tag should have at least 2 endpoints');

const unknownTag = indexer.getEndpointsByTag('NonExistent');
assert.deepStrictEqual(unknownTag, [], 'unknown tag should return empty array');

// getLoadedSpecs
const specs = indexer.getLoadedSpecs();
assert.ok(specs.includes('spec-a'));
assert.ok(specs.includes('spec-b'));

// getSchema
const acctSchema = indexer.getSchema('Account');
assert.ok(acctSchema, 'should find Account schema');
assert.strictEqual(acctSchema!.type, 'object');

assert.strictEqual(indexer.getSchema('NonExistent'), undefined);

console.log('indexer tests passed');
