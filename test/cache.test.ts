import { describe, test } from 'vitest';
import assert from 'node:assert';
import { LRUCache } from '../src/core/cache.js';

describe('LRUCache', () => {
  test('basic get/set', () => {
    const cache = new LRUCache<string>(3, 60_000);
    assert.strictEqual(cache.get('a'), undefined);
    cache.set('a', 'apple');
    assert.strictEqual(cache.get('a'), 'apple');
    assert.strictEqual(cache.size, 1);
  });

  test('LRU eviction when maxSize exceeded', () => {
    const cache = new LRUCache<string>(3, 60_000);
    cache.set('a', 'apple');
    cache.set('b', 'banana');
    cache.set('c', 'cherry');
    cache.get('a'); // make 'a' most recently used
    cache.set('d', 'date'); // 'b' is oldest unaccessed, should be evicted
    assert.strictEqual(cache.size, 3);
    assert.strictEqual(cache.get('b'), undefined);
    assert.strictEqual(cache.get('a'), 'apple');
    assert.strictEqual(cache.get('d'), 'date');
  });

  test('TTL expiration', async () => {
    const cache = new LRUCache<number>(10, 1); // 1ms TTL
    cache.set('x', 42);
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.strictEqual(cache.get('x'), undefined);
  });

  test('clear empties the cache', () => {
    const cache = new LRUCache<string>(3, 60_000);
    cache.set('a', 'apple');
    cache.clear();
    assert.strictEqual(cache.size, 0);
    assert.strictEqual(cache.get('a'), undefined);
  });
});
