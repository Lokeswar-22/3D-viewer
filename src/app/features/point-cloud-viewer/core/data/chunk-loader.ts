/**
 * Priority-based chunk loading queue.
 *
 * Schedules node chunk loading through a DatasetAdapter with concurrency limits
 * and priority ordering (highest lodMetric first).
 */

import { type NodeKey, NodeLifecycle } from '../types';
import type { IDisposable } from '../utils/disposable';
import type { OctreeNode } from '../scene/octree-node';
import type { DatasetAdapter } from './dataset-adapter';
import type { ChunkCache } from './chunk-cache';

export class ChunkLoader implements IDisposable {
  readonly maxConcurrent: number;

  /** Number of active (in-flight) requests. */
  get activeRequestCount(): number {
    return this._activeRequests.size;
  }

  private _adapter: DatasetAdapter | null = null;
  private readonly _cache: ChunkCache | null;
  private readonly _queue: OctreeNode[] = [];
  private readonly _queuedKeys = new Set<NodeKey>();
  private readonly _activeRequests = new Set<NodeKey>();

  constructor(maxConcurrent = 4, cache: ChunkCache | null = null) {
    this.maxConcurrent = maxConcurrent;
    this._cache = cache;
  }

  /**
   * Set the active dataset adapter.
   */
  setAdapter(adapter: DatasetAdapter): void {
    this._adapter = adapter;
  }

  /**
   * Enqueue nodes that need loading. Skips nodes that are already queued, loading,
   * or loaded. Sorts the queue by lodMetric descending (highest priority first).
   */
  schedule(nodes: OctreeNode[]): void {
    for (const node of nodes) {
      if (
        this._queuedKeys.has(node.key) ||
        this._activeRequests.has(node.key)
      ) {
        continue;
      }
      if (
        node.lifecycle === NodeLifecycle.Loading ||
        node.lifecycle === NodeLifecycle.Loaded ||
        node.lifecycle === NodeLifecycle.Uploaded ||
        node.lifecycle === NodeLifecycle.Visible
      ) {
        continue;
      }

      node.lifecycle = NodeLifecycle.Queued;
      this._queue.push(node);
      this._queuedKeys.add(node.key);
    }

    // Sort by lodMetric descending (highest priority first)
    this._queue.sort((a, b) => b.lodMetric - a.lodMetric);
  }

  /**
   * Cancel loads for nodes whose keys are not in the given visible set.
   */
  cancelUnneeded(visibleKeys: Set<NodeKey>): void {
    // Remove from queue
    for (let i = this._queue.length - 1; i >= 0; i--) {
      const node = this._queue[i];
      if (!visibleKeys.has(node.key)) {
        this._queue.splice(i, 1);
        this._queuedKeys.delete(node.key);
        if (node.lifecycle === NodeLifecycle.Queued) {
          node.lifecycle = NodeLifecycle.Empty;
        }
      }
    }

    // Abort active requests that are no longer needed
    if (this._adapter) {
      for (const key of this._activeRequests) {
        if (!visibleKeys.has(key)) {
          this._adapter.abortChunk(key);
          this._activeRequests.delete(key);
        }
      }
    }
  }

  /**
   * Process the queue: dequeue up to maxConcurrent items and start loading.
   * Consults the chunk cache before issuing a network/adapter fetch.
   */
  processQueue(): void {
    if (!this._adapter) return;

    while (
      this._queue.length > 0 &&
      this._activeRequests.size < this.maxConcurrent
    ) {
      const node = this._queue.shift()!;
      this._queuedKeys.delete(node.key);

      // Double-check the node still needs loading
      if (
        node.lifecycle !== NodeLifecycle.Queued &&
        node.lifecycle !== NodeLifecycle.Empty
      ) {
        continue;
      }

      // Check the cache first — avoid a fetch if we already have the data
      const cached = this._cache?.get(node.key);
      if (cached) {
        node.chunkData = cached;
        node.lifecycle = NodeLifecycle.Loaded;
        continue;
      }

      node.lifecycle = NodeLifecycle.Loading;
      this._activeRequests.add(node.key);

      this._adapter
        .loadChunk(node.key)
        .then((chunkData) => {
          this._activeRequests.delete(node.key);
          if (node.lifecycle === NodeLifecycle.Loading) {
            node.chunkData = chunkData;
            node.lifecycle = NodeLifecycle.Loaded;
            // Store in cache for future reuse
            this._cache?.put(node.key, chunkData);
          }
        })
        .catch(() => {
          this._activeRequests.delete(node.key);
          if (node.lifecycle === NodeLifecycle.Loading) {
            node.lifecycle = NodeLifecycle.Empty;
          }
        });
    }
  }

  /**
   * Reset the loader for reuse with a new dataset.
   * Aborts all active requests and clears the queue, but keeps the loader usable.
   */
  reset(): void {
    if (this._adapter) {
      for (const key of this._activeRequests) {
        this._adapter.abortChunk(key);
      }
    }
    this._activeRequests.clear();
    this._queue.length = 0;
    this._queuedKeys.clear();
    this._adapter = null;
  }

  dispose(): void {
    this.reset();
  }
}
