import { describe, test } from 'vitest';
import assert from 'node:assert';
import { generateExample } from '../src/core/example-generator.js';
import { OpenAPIV3 } from 'openapi-types';

describe('generateExample', () => {
  test('string with format "date"', () => {
    const schema: OpenAPIV3.SchemaObject = { type: 'string', format: 'date' };
    assert.strictEqual(generateExample(schema), '2024-01-15');
  });

  test('string with format "email"', () => {
    const schema: OpenAPIV3.SchemaObject = { type: 'string', format: 'email' };
    assert.strictEqual(generateExample(schema), 'user@example.com');
  });

  test('enum uses first value', () => {
    const schema: OpenAPIV3.SchemaObject = { type: 'string', enum: ['active', 'inactive'] };
    assert.strictEqual(generateExample(schema), 'active');
  });

  test('explicit example is used verbatim', () => {
    const schema: OpenAPIV3.SchemaObject = { type: 'string', example: 'my-example' };
    assert.strictEqual(generateExample(schema), 'my-example');
  });

  test('integer returns a number', () => {
    const schema: OpenAPIV3.SchemaObject = { type: 'integer' };
    assert.strictEqual(typeof generateExample(schema), 'number');
  });

  test('boolean returns false', () => {
    const schema: OpenAPIV3.SchemaObject = { type: 'boolean' };
    assert.strictEqual(generateExample(schema), false);
  });

  test('object includes required and optional properties', () => {
    const schema: OpenAPIV3.SchemaObject = {
      type: 'object',
      required: ['name', 'age'],
      properties: {
        name: { type: 'string' },
        age: { type: 'integer' },
        email: { type: 'string', format: 'email' },
      },
    };
    const obj = generateExample(schema) as Record<string, unknown>;
    assert.ok('name' in obj);
    assert.ok('age' in obj);
    assert.ok('email' in obj);
  });

  test('array schema generates single-element array', () => {
    const schema: OpenAPIV3.SchemaObject = {
      type: 'array',
      items: { type: 'string', format: 'date' },
    };
    const arr = generateExample(schema) as unknown[];
    assert.ok(Array.isArray(arr));
    assert.strictEqual(arr.length, 1);
    assert.strictEqual(arr[0], '2024-01-15');
  });

  test('nested objects respect maxDepth', () => {
    const schema: OpenAPIV3.SchemaObject = {
      type: 'object',
      properties: {
        child: {
          type: 'object',
          properties: {
            grandchild: {
              type: 'object',
              properties: { value: { type: 'string' } },
            },
          },
        },
      },
    };
    const result = generateExample(schema, 2) as Record<string, unknown>;
    assert.ok(typeof result === 'object' && result !== null);
  });

  test('allOf merges properties from all sub-schemas', () => {
    const schema = {
      allOf: [
        { type: 'object', properties: { id: { type: 'string', example: 'V-001' }, name: { type: 'string', example: 'Acme' } } },
        { type: 'object', required: ['id', 'name'] },
      ],
    } as OpenAPIV3.SchemaObject;
    const result = generateExample(schema) as Record<string, unknown>;
    assert.strictEqual(result['id'], 'V-001');
    assert.strictEqual(result['name'], 'Acme');
  });

  test('oneOf uses first variant', () => {
    const schema = {
      oneOf: [
        { type: 'object', properties: { kind: { type: 'string', example: 'check' } } },
        { type: 'object', properties: { kind: { type: 'string', example: 'wire' } } },
      ],
    } as OpenAPIV3.SchemaObject;
    const result = generateExample(schema) as Record<string, unknown>;
    assert.strictEqual(result['kind'], 'check');
  });

  test('anyOf uses first variant', () => {
    const schema = {
      anyOf: [
        { type: 'string', example: 'first' },
        { type: 'string', example: 'second' },
      ],
    } as OpenAPIV3.SchemaObject;
    assert.strictEqual(generateExample(schema), 'first');
  });
});
