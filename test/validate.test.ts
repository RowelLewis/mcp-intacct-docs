import { describe, test } from 'vitest';
import assert from 'node:assert';
import { ValidationError, requireString, optionalString, optionalNumber, requireEnum } from '../src/core/validate.js';

describe('requireString', () => {
  test('returns trimmed value', () => {
    assert.strictEqual(requireString({ name: 'alice' }, 'name'), 'alice');
    assert.strictEqual(requireString({ name: '  alice  ' }, 'name'), 'alice');
  });

  test('throws ValidationError for missing field', () => {
    assert.throws(() => requireString({}, 'name'), ValidationError);
  });

  test('throws ValidationError for empty or whitespace-only string', () => {
    assert.throws(() => requireString({ name: '' }, 'name'), ValidationError);
    assert.throws(() => requireString({ name: '   ' }, 'name'), ValidationError);
  });
});

describe('optionalString', () => {
  test('returns value when present', () => {
    assert.strictEqual(optionalString({ x: 'hello' }, 'x'), 'hello');
  });

  test('returns undefined for whitespace-only', () => {
    assert.strictEqual(optionalString({ x: '  ' }, 'x'), undefined);
  });

  test('returns undefined when absent or null', () => {
    assert.strictEqual(optionalString({}, 'x'), undefined);
    assert.strictEqual(optionalString({ x: null }, 'x'), undefined);
  });

  test('throws ValidationError for wrong type', () => {
    assert.throws(() => optionalString({ x: 42 }, 'x'), ValidationError);
  });
});

describe('optionalNumber', () => {
  test('returns default when absent', () => {
    assert.strictEqual(optionalNumber({}, 'n', 10), 10);
  });

  test('returns parsed value', () => {
    assert.strictEqual(optionalNumber({ n: 5 }, 'n', 10), 5);
    assert.strictEqual(optionalNumber({ n: '7' }, 'n', 10), 7);
  });

  test('throws ValidationError when below min or above max', () => {
    assert.throws(() => optionalNumber({ n: -1 }, 'n', 10, 0), ValidationError);
    assert.throws(() => optionalNumber({ n: 200 }, 'n', 10, 0, 100), ValidationError);
  });

  test('throws ValidationError for non-numeric string', () => {
    assert.throws(() => optionalNumber({ n: 'abc' }, 'n', 10), ValidationError);
  });
});

describe('requireEnum', () => {
  test('uppercases and returns matching value', () => {
    assert.strictEqual(requireEnum({ method: 'get' }, 'method', ['GET', 'POST'] as const), 'GET');
    assert.strictEqual(requireEnum({ method: 'POST' }, 'method', ['GET', 'POST'] as const), 'POST');
  });

  test('throws ValidationError for invalid value or missing field', () => {
    assert.throws(() => requireEnum({ method: 'DELETE' }, 'method', ['GET', 'POST'] as const), ValidationError);
    assert.throws(() => requireEnum({}, 'method', ['GET', 'POST'] as const), ValidationError);
  });
});
