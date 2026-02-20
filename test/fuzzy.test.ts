import assert from 'node:assert';
import { trigrams, trigramSimilarity, fuzzyScore } from '../src/core/fuzzy.js';

// trigrams generates expected sets
const catTrigrams = trigrams('cat');
assert.ok(catTrigrams.has(' ca'), 'should contain " ca"');
assert.ok(catTrigrams.has('cat'), 'should contain "cat"');
assert.ok(catTrigrams.has('at '), 'should contain "at "');

// exact substring match returns 1.0
assert.strictEqual(fuzzyScore('account', 'account'), 1.0, 'exact match should be 1.0');
assert.strictEqual(fuzzyScore('account', 'get-account-details'), 1.0, 'substring match should be 1.0');

// close typo returns score > 0.5
const typoScore = fuzzyScore('acount', 'account');
assert.ok(typoScore > 0.5, `typo "acount" vs "account" should score > 0.5 (got ${typoScore})`);

// unrelated string returns score well below threshold
const unrelatdScore = fuzzyScore('xyz', 'account');
assert.ok(unrelatdScore < 0.15, `unrelated strings should score < 0.15 (got ${unrelatdScore})`);

// empty inputs handled gracefully
assert.strictEqual(fuzzyScore('', 'account'), 0, 'empty query should return 0');
assert.strictEqual(fuzzyScore('account', ''), 0, 'empty target should return 0');
assert.strictEqual(fuzzyScore('', ''), 0, 'both empty should return 0');

// trigramSimilarity edge cases
const emptySet = new Set<string>();
assert.strictEqual(trigramSimilarity(emptySet, emptySet), 0, 'empty sets similarity should be 0');

const setA = trigrams('hello');
const setB = trigrams('hello');
assert.strictEqual(trigramSimilarity(setA, setB), 1, 'identical strings should have similarity 1');

console.log('fuzzy tests passed');
