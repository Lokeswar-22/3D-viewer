/**
 * OctreeNode and associated data structures.
 */

import { type NodeKey, type NodeLifecycle, NodeLifecycle as NL } from '../types';
import type { AABB } from '../utils/aabb';

/**
 * Raw data for a single chunk of points (CPU-side).
 */
export interface ChunkData {
  readonly nodeKey: NodeKey;
  readonly pointCount: number;
  /** Interleaved XYZ, 3 floats per point. */
  readonly position: Float32Array;
  /** RGB, 3 bytes per point, or null if absent. */
  readonly color: Uint8Array | null;
  /** 16-bit intensity per point, or null if absent. */
  readonly intensity: Uint16Array | null;
  /** 8-bit classification per point, or null if absent. */
  readonly classification: Uint8Array | null;
}

/**
 * Hierarchy descriptor for a single node (as read from a metadata source).
 */
export interface HierarchyNodeInfo {
  readonly key: NodeKey;
  /** 8-bit bitmask: which of the 8 children exist. */
  readonly childMask: number;
  readonly pointCount: number;
  readonly boundingBox: AABB;
}

/**
 * Opaque GPU resource handles associated with a node.
 */
export interface NodeGpuState {
  positionBuffer: unknown;
  colorBuffer: unknown | null;
  intensityBuffer: unknown | null;
  classificationBuffer: unknown | null;
  vao: unknown;
  gpuByteSize: number;
}

/**
 * A single node in the point cloud octree.
 */
export class OctreeNode {
  readonly key: NodeKey;
  readonly depth: number;
  readonly boundingBox: AABB;
  readonly hierarchyInfo: HierarchyNodeInfo;

  parent: OctreeNode | null = null;
  children: (OctreeNode | null)[] = [null, null, null, null, null, null, null, null];

  lifecycle: NodeLifecycle = NL.Empty;

  /** CPU point data, set when loaded. */
  chunkData: ChunkData | null = null;

  /** GPU resource handles, set when uploaded. */
  gpuState: NodeGpuState | null = null;

  /** Frame number when this node was last in the visible set. */
  lastVisibleFrame = -1;

  /** Screen-space error metric for LOD decisions (higher = more important). */
  lodMetric = 0;

  constructor(info: HierarchyNodeInfo) {
    this.key = info.key;
    this.depth = info.key === 'r' ? 0 : info.key.length - 1;
    this.boundingBox = info.boundingBox;
    this.hierarchyInfo = info;
  }

  /** Whether this node has any children. */
  get hasChildren(): boolean {
    return this.hierarchyInfo.childMask !== 0;
  }

  /** Number of child nodes. */
  get childCount(): number {
    let mask = this.hierarchyInfo.childMask;
    let count = 0;
    while (mask) {
      count += mask & 1;
      mask >>>= 1;
    }
    return count;
  }

  /** Get child at the given octant (0-7), or null. */
  getChild(octant: number): OctreeNode | null {
    if (octant < 0 || octant > 7) return null;
    return this.children[octant];
  }
}
