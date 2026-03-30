/**
 * Throttled buffer upload scheduler.
 *
 * Limits the number of bytes uploaded to GPU per frame to avoid frame drops.
 */

import { NodeLifecycle } from '../types';
import type { OctreeNode } from '../scene/octree-node';
import type { GpuResourceManager } from './gpu-resource-manager';

export class BufferUploadScheduler {
  /** Nodes waiting to be uploaded. */
  private readonly _pendingQueue: OctreeNode[] = [];
  private readonly _pendingSet = new Set<string>();

  /**
   * Add a node to the pending upload queue (if not already queued).
   */
  schedule(node: OctreeNode): void {
    if (this._pendingSet.has(node.key)) return;
    if (!node.chunkData) return;
    if (node.gpuState) return; // already uploaded

    this._pendingQueue.push(node);
    this._pendingSet.add(node.key);
  }

  /**
   * Upload pending nodes up to `maxBytes` bytes per frame.
   * Returns the number of nodes uploaded this frame.
   */
  uploadPending(
    gl: WebGL2RenderingContext,
    maxBytes: number,
    gpuResourceManager: GpuResourceManager,
  ): number {
    let bytesUploaded = 0;
    let nodesUploaded = 0;

    while (this._pendingQueue.length > 0 && bytesUploaded < maxBytes) {
      const node = this._pendingQueue.shift()!;
      this._pendingSet.delete(node.key);

      // Skip if the node no longer has data (e.g. evicted)
      if (!node.chunkData) continue;
      // Skip if already uploaded
      if (node.gpuState) continue;

      const gpuState = gpuResourceManager.createNodeBuffers(gl, node);
      node.gpuState = gpuState;
      node.lifecycle = NodeLifecycle.Uploaded;

      bytesUploaded += gpuState.gpuByteSize;
      nodesUploaded++;
    }

    return nodesUploaded;
  }

  /**
   * Remove a specific node from the pending queue.
   */
  cancel(nodeKey: string): void {
    if (this._pendingSet.has(nodeKey)) {
      this._pendingSet.delete(nodeKey);
      const idx = this._pendingQueue.findIndex((n) => n.key === nodeKey);
      if (idx >= 0) {
        this._pendingQueue.splice(idx, 1);
      }
    }
  }

  /**
   * Clear all pending uploads. Used when resetting the engine for a new dataset.
   */
  clear(): void {
    this._pendingQueue.length = 0;
    this._pendingSet.clear();
  }

  /**
   * Number of nodes waiting to be uploaded.
   */
  get pendingCount(): number {
    return this._pendingQueue.length;
  }
}
