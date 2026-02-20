import assert from 'node:assert';
import { LRUCache } from '../src/core/cache.js';

// Basic get/set
const cache = new LRUCache<string>(3, 60_000);
assert.strictEqual(cache.get('a'), undefined, 'miss on empty cache');
cache.set('a', 'apple');
assert.strictEqual(cache.get('a'), 'apple');
assert.strictEqual(cache.size, 1);

// LRU eviction: when maxSize exceeded, oldest entry removed
cache.set('b', 'banana');
cache.set('c', 'cherry');
assert.strictEqual(cache.size, 3);
// Access 'a' to make it most recently used
cache.get('a');
// Insert 'd' → 'b' (oldest not recently accessed) should be evicted
cache.set('d', 'date');
assert.strictEqual(cache.size, 3);
assert.strictEqual(cache.get('b'), undefined, 'b should be evicted (LRU)');
assert.strictEqual(cache.get('a'), 'apple', 'a should still be present');
assert.strictEqual(cache.get('d'), 'date');

// TTL expiration
const shortCache = new LRUCache<number>(10, 1); // 1ms TTL
shortCache.set('x', 42);
await new Promise(resolve => setTimeout(resolve, 5));
assert.strictEqual(shortCache.get('x'), undefined, 'entry should expire after TTL');

// clear
cache.clear();
assert.strictEqual(cache.size, 0);
assert.strictEqual(cache.get('a'), undefined, 'should be empty after clear');

console.log('cache tests passed');
