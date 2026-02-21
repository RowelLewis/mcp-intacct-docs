import { describe, test } from 'vitest';
import assert from 'node:assert';
import { trigrams, trigramSimilarity, fuzzyScore } from '../src/core/fuzzy.js';

describe('trigrams', () => {
  test('generates expected sets for "cat"', () => {
    const t = trigrams('cat');
    assert.ok(t.has(' ca'));
    assert.ok(t.has('cat'));
    assert.ok(t.has('at '));
  });
});

describe('fuzzyScore', () => {
  test('exact match returns 1.0', () => {
    assert.strictEqual(fuzzyScore('account', 'account'), 1.0);
  });

  test('substring match returns 1.0', () => {
    assert.strictEqual(fuzzyScore('account', 'get-account-details'), 1.0);
  });

  test('close typo returns score > 0.5', () => {
    const score = fuzzyScore('acount', 'account');
    assert.ok(score > 0.5, `expected > 0.5, got ${score}`);
  });

  test('unrelated string returns score < 0.15', () => {
    const score = fuzzyScore('xyz', 'account');
    assert.ok(score < 0.15, `expected < 0.15, got ${score}`);
  });

  test('handles empty inputs gracefully', () => {
    assert.strictEqual(fuzzyScore('', 'account'), 0);
    assert.strictEqual(fuzzyScore('account', ''), 0);
    assert.strictEqual(fuzzyScore('', ''), 0);
  });
});

describe('trigramSimilarity', () => {
  test('empty sets return 0', () => {
    const empty = new Set<string>();
    assert.strictEqual(trigramSimilarity(empty, empty), 0);
  });

  test('identical strings return 1', () => {
    const a = trigrams('hello');
    const b = trigrams('hello');
    assert.strictEqual(trigramSimilarity(a, b), 1);
  });
});
