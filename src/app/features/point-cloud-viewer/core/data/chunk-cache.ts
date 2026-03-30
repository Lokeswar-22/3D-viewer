/**
 * LRU cache for ChunkData.
 */

import type { NodeKey } from '../types';
import type { ChunkData } from '../scene/octree-node';

/**
 * A doubly-linked list node for the LRU structure.
 */
interface CacheEntry {
  key: NodeKey;
  data: ChunkData;
  prev: CacheEntry | null;
  next: CacheEntry | null;
}

export class ChunkCache {
  readonly maxSize: number;
  private readonly _map = new Map<NodeKey, CacheEntry>();

  // Sentinel nodes for the doubly-linked list (head = most recent, tail = least recent)
  private readonly _head: CacheEntry;
  private readonly _tail: CacheEntry;

  constructor(maxSize = 256) {
    this.maxSize = maxSize;

    // Create sentinel nodes
    this._head = { key: '', data: null as unknown as ChunkData, prev: null, next: null };
    this._tail = { key: '', data: null as unknown as ChunkData, prev: null, next: null };
    this._head.next = this._tail;
    this._tail.prev = this._head;
  }

  /**
   * Get a cached chunk, or undefined if not cached. Marks the entry as recently used.
   */
  get(key: NodeKey): ChunkData | undefined {
    const entry = this._map.get(key);
    if (!entry) return undefined;
    // Move to front (most recently used)
    this._removeEntry(entry);
    this._addToFront(entry);
    return entry.data;
  }

  /**
   * Insert or update a cached chunk.
   */
  put(key: NodeKey, data: ChunkData): void {
    const existing = this._map.get(key);
    if (existing) {
      existing.data = data;
      this._removeEntry(existing);
      this._addToFront(existing);
      return;
    }

    // Evict if at capacity
    while (this._map.size >= this.maxSize) {
      this.evictLRU();
    }

    const entry: CacheEntry = { key, data, prev: null, next: null };
    this._map.set(key, entry);
    this._addToFront(entry);
  }

  /**
   * Remove the least recently used entry.
   */
  evictLRU(): ChunkData | undefined {
    const lru = this._tail.prev;
    if (!lru || lru === this._head) return undefined;

    this._removeEntry(lru);
    this._map.delete(lru.key);
    return lru.data;
  }

  /**
   * Check whether a key is cached.
   */
  has(key: NodeKey): boolean {
    return this._map.has(key);
  }

  /**
   * Current number of entries.
   */
  get size(): number {
    return this._map.size;
  }

  /**
   * Remove all entries.
   */
  clear(): void {
    this._map.clear();
    this._head.next = this._tail;
    this._tail.prev = this._head;
  }

  // ─── Linked-list helpers ─────────────────────────────────────────────────

  private _removeEntry(entry: CacheEntry): void {
    if (entry.prev) entry.prev.next = entry.next;
    if (entry.next) entry.next.prev = entry.prev;
    entry.prev = null;
    entry.next = null;
  }

  private _addToFront(entry: CacheEntry): void {
    entry.next = this._head.next;
    entry.prev = this._head;
    if (this._head.next) this._head.next.prev = entry;
    this._head.next = entry;
  }
}
