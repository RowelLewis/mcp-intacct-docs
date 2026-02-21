import { describe, test } from 'vitest';
import assert from 'node:assert';
import { truncateContent } from '../src/core/limits.js';

const TEXT = 'a'.repeat(50);

describe('truncateContent', () => {
  test('does not truncate when under limit', () => {
    assert.strictEqual(truncateContent(TEXT, 100), TEXT);
  });

  test('truncates to limit', () => {
    const truncated = truncateContent(TEXT, 30);
    assert.ok(truncated.length <= 30);
    assert.notStrictEqual(truncated, TEXT);
  });
});
