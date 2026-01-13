import assert from 'node:assert';
import { truncateContent } from '../src/core/limits.js';

const TEXT = 'a'.repeat(50);

assert.strictEqual(truncateContent(TEXT, 100), TEXT, 'should not truncate when under limit');

const truncated = truncateContent(TEXT, 30);
assert.ok(truncated.length <= 30, 'should truncate to limit');
assert.notStrictEqual(truncated, TEXT, 'should differ from original when truncated');

console.log('formatter limits tests passed');
