import assert from 'node:assert';
import { ValidationError, requireString, optionalString, optionalNumber, requireEnum } from '../src/core/validate.js';

// requireString — success
assert.strictEqual(requireString({ name: 'alice' }, 'name'), 'alice');
assert.strictEqual(requireString({ name: '  alice  ' }, 'name'), 'alice', 'should trim');

// requireString — missing field throws
assert.throws(() => requireString({}, 'name'), ValidationError, 'missing field should throw ValidationError');
assert.throws(() => requireString({ name: '' }, 'name'), ValidationError, 'empty string should throw');
assert.throws(() => requireString({ name: '   ' }, 'name'), ValidationError, 'whitespace-only should throw');

// optionalString — present
assert.strictEqual(optionalString({ x: 'hello' }, 'x'), 'hello');
assert.strictEqual(optionalString({ x: '  ' }, 'x'), undefined, 'whitespace-only optional should return undefined');

// optionalString — absent
assert.strictEqual(optionalString({}, 'x'), undefined);
assert.strictEqual(optionalString({ x: null }, 'x'), undefined);

// optionalString — wrong type throws
assert.throws(() => optionalString({ x: 42 }, 'x'), ValidationError);

// optionalNumber — defaults
assert.strictEqual(optionalNumber({}, 'n', 10), 10, 'should return default when absent');
assert.strictEqual(optionalNumber({ n: 5 }, 'n', 10), 5);
assert.strictEqual(optionalNumber({ n: '7' }, 'n', 10), 7, 'should coerce string to number');

// optionalNumber — min/max
assert.throws(() => optionalNumber({ n: -1 }, 'n', 10, 0), ValidationError, 'below min should throw');
assert.throws(() => optionalNumber({ n: 200 }, 'n', 10, 0, 100), ValidationError, 'above max should throw');

// optionalNumber — non-finite throws
assert.throws(() => optionalNumber({ n: 'abc' }, 'n', 10), ValidationError, 'non-numeric string should throw');

// requireEnum — success
assert.strictEqual(requireEnum({ method: 'get' }, 'method', ['GET', 'POST'] as const), 'GET', 'should uppercase');
assert.strictEqual(requireEnum({ method: 'POST' }, 'method', ['GET', 'POST'] as const), 'POST');

// requireEnum — invalid value
assert.throws(() => requireEnum({ method: 'DELETE' }, 'method', ['GET', 'POST'] as const), ValidationError);

// requireEnum — missing field
assert.throws(() => requireEnum({}, 'method', ['GET', 'POST'] as const), ValidationError);

console.log('validate tests passed');
