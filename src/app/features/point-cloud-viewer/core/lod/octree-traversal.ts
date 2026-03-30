/**
 * Priority-queue based octree traversal that produces a VisibleSet.
 *
 * Uses a max-heap (binary heap) to always expand the most important node first.
 */

import type { Camera } from '../camera/camera';
import type { SceneGraph } from '../scene/scene-graph';
import type { OctreeNode } from '../scene/octree-node';
import { createVisibleSet, type VisibleSet } from '../scene/visible-set';
import { computeSSE } from './lod-evaluator';
import {
  extractFrustumFromViewProjection,
  frustumIntersectsAABB,
  FrustumTestResult,
} from '../utils/frustum-culling';

// ─── Binary max-heap by SSE ───────────────────────────────────────────────

interface HeapEntry {
  node: OctreeNode;
  sse: number;
}

class MaxHeap {
  private readonly _data: HeapEntry[] = [];

  get size(): number {
    return this._data.length;
  }

  push(entry: HeapEntry): void {
    this._data.push(entry);
    this._bubbleUp(this._data.length - 1);
  }

  pop(): HeapEntry | undefined {
    const data = this._data;
    if (data.length === 0) return undefined;
    const top = data[0];
    const last = data.pop()!;
    if (data.length > 0) {
      data[0] = last;
      this._sinkDown(0);
    }
    return top;
  }

  clear(): void {
    this._data.length = 0;
  }

  private _bubbleUp(i: number): void {
    const data = this._data;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (data[i].sse > data[parent].sse) {
        [data[i], data[parent]] = [data[parent], data[i]];
        i = parent;
      } else {
        break;
      }
    }
  }

  private _sinkDown(i: number): void {
    const data = this._data;
    const n = data.length;
    while (true) {
      let largest = i;
      const left = 2 * i + 1;
      const right = 2 * i + 2;
      if (left < n && data[left].sse > data[largest].sse) largest = left;
      if (right < n && data[right].sse > data[largest].sse) largest = right;
      if (largest === i) break;
      [data[i], data[largest]] = [data[largest], data[i]];
      i = largest;
    }
  }
}

/**
 * Traverse the octree and produce a VisibleSet respecting the point budget.
 *
 * Algorithm:
 *   1. Seed the heap with the root node.
 *   2. Pop highest-SSE node. If frustum culling is enabled, skip if outside.
 *   3. If SSE < threshold or node is a leaf, add to visible set.
 *   4. Otherwise, add to visible set AND push children into heap.
 *   5. Stop when heap is empty or point budget exceeded (with 5% slack).
 *   6. If over budget, trim lowest-SSE nodes from the end.
 */
export function traverseOctree(
  sceneGraph: SceneGraph,
  camera: Camera,
  pointBudget: number,
  sseThreshold: number,
  frustumCullingEnabled: boolean,
  frameNumber: number,
): VisibleSet {
  if (!sceneGraph.root) {
    return createVisibleSet([], frameNumber);
  }

  const frustum = frustumCullingEnabled
    ? extractFrustumFromViewProjection(camera.viewProjectionMatrix)
    : null;

  const screenHeight = camera.screenHeight;
  const heap = new MaxHeap();
  const visibleNodes: OctreeNode[] = [];
  let accumulatedPoints = 0;
  const budgetSlack = pointBudget * 1.05;

  // Seed with root
  const rootSSE = computeSSE(sceneGraph.root, camera, screenHeight);
  sceneGraph.root.lodMetric = rootSSE;
  heap.push({ node: sceneGraph.root, sse: rootSSE });

  while (heap.size > 0 && accumulatedPoints < budgetSlack) {
    const entry = heap.pop()!;
    const node = entry.node;
    const sse = entry.sse;

    // Frustum culling
    if (frustum) {
      const result = frustumIntersectsAABB(frustum, node.boundingBox);
      if (result === FrustumTestResult.Outside) {
        continue;
      }
    }

    // Add this node to the visible set
    visibleNodes.push(node);
    node.lastVisibleFrame = frameNumber;
    node.lodMetric = sse;
    accumulatedPoints += node.hierarchyInfo.pointCount;

    // If SSE is below threshold or this is a leaf, don't expand children
    if (sse < sseThreshold || !node.hasChildren) {
      continue;
    }

    // Expand children
    for (let octant = 0; octant < 8; octant++) {
      const child = node.getChild(octant);
      if (child) {
        const childSSE = computeSSE(child, camera, screenHeight);
        child.lodMetric = childSSE;
        heap.push({ node: child, sse: childSSE });
      }
    }
  }

  // If over budget, trim lowest-SSE nodes
  if (accumulatedPoints > pointBudget && visibleNodes.length > 1) {
    // Sort ascending by lodMetric
    visibleNodes.sort((a, b) => a.lodMetric - b.lodMetric);
    while (accumulatedPoints > pointBudget && visibleNodes.length > 1) {
      const removed = visibleNodes.shift()!;
      accumulatedPoints -= removed.hierarchyInfo.pointCount;
    }
  }

  return createVisibleSet(visibleNodes, frameNumber);
}
