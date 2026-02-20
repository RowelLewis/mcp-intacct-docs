import assert from 'node:assert';
import { generateExample } from '../src/core/example-generator.js';
import { OpenAPIV3 } from 'openapi-types';

// String with format "date" → generates date string
const dateSchema: OpenAPIV3.SchemaObject = { type: 'string', format: 'date' };
assert.strictEqual(generateExample(dateSchema), '2024-01-15');

// String with format "email"
const emailSchema: OpenAPIV3.SchemaObject = { type: 'string', format: 'email' };
assert.strictEqual(generateExample(emailSchema), 'user@example.com');

// Enum → uses first enum value
const enumSchema: OpenAPIV3.SchemaObject = { type: 'string', enum: ['active', 'inactive'] };
assert.strictEqual(generateExample(enumSchema), 'active');

// Explicit example → uses it verbatim
const explicitSchema: OpenAPIV3.SchemaObject = { type: 'string', example: 'my-example' };
assert.strictEqual(generateExample(explicitSchema), 'my-example');

// Integer
const intSchema: OpenAPIV3.SchemaObject = { type: 'integer' };
assert.strictEqual(typeof generateExample(intSchema), 'number');

// Boolean
const boolSchema: OpenAPIV3.SchemaObject = { type: 'boolean' };
assert.strictEqual(generateExample(boolSchema), false);

// Object with required props — all required fields present
const objectSchema: OpenAPIV3.SchemaObject = {
  type: 'object',
  required: ['name', 'age'],
  properties: {
    name: { type: 'string' },
    age: { type: 'integer' },
    email: { type: 'string', format: 'email' },
  },
};
const obj = generateExample(objectSchema) as Record<string, unknown>;
assert.ok('name' in obj, 'required "name" should be present');
assert.ok('age' in obj, 'required "age" should be present');
assert.ok('email' in obj, 'optional "email" should also be present');

// Array schema → generates single-element array
const arraySchema: OpenAPIV3.SchemaObject = {
  type: 'array',
  items: { type: 'string', format: 'date' },
};
const arr = generateExample(arraySchema) as unknown[];
assert.ok(Array.isArray(arr), 'should be an array');
assert.strictEqual(arr.length, 1, 'should have one element');
assert.strictEqual(arr[0], '2024-01-15');

// Nested objects respect maxDepth
const deepSchema: OpenAPIV3.SchemaObject = {
  type: 'object',
  properties: {
    child: {
      type: 'object',
      properties: {
        grandchild: {
          type: 'object',
          properties: {
            value: { type: 'string' },
          },
        },
      },
    },
  },
};
const deep = generateExample(deepSchema, 2) as Record<string, unknown>;
assert.ok(typeof deep === 'object' && deep !== null, 'top level should be an object');

// allOf schema → merges properties from all sub-schemas
const allOfSchema: OpenAPIV3.SchemaObject = {
  allOf: [
    { type: 'object', properties: { id: { type: 'string', example: 'V-001' }, name: { type: 'string', example: 'Acme' } } },
    { type: 'object', required: ['id', 'name'] },
  ],
} as OpenAPIV3.SchemaObject;
const allOfExample = generateExample(allOfSchema) as Record<string, unknown>;
assert.strictEqual(allOfExample['id'], 'V-001', 'allOf: id should come from example');
assert.strictEqual(allOfExample['name'], 'Acme', 'allOf: name should come from example');

// oneOf schema → uses first variant
const oneOfSchema: OpenAPIV3.SchemaObject = {
  oneOf: [
    { type: 'object', properties: { kind: { type: 'string', example: 'check' } } },
    { type: 'object', properties: { kind: { type: 'string', example: 'wire' } } },
  ],
} as OpenAPIV3.SchemaObject;
const oneOfExample = generateExample(oneOfSchema) as Record<string, unknown>;
assert.strictEqual(oneOfExample['kind'], 'check', 'oneOf: should use first variant');

// anyOf schema → uses first variant
const anyOfSchema: OpenAPIV3.SchemaObject = {
  anyOf: [
    { type: 'string', example: 'first' },
    { type: 'string', example: 'second' },
  ],
} as OpenAPIV3.SchemaObject;
assert.strictEqual(generateExample(anyOfSchema), 'first', 'anyOf: should use first variant');

console.log('example-generator tests passed');
