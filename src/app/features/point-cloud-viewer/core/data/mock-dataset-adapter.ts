/**
 * Mock dataset adapter that generates a synthetic octree for testing.
 *
 * Produces visually interesting data with spatial coherence:
 * - Position-derived colours for clear spatial structure
 * - Multiple ASPRS classification values
 * - Intensity derived from distance-to-centre
 * - Simulated latency (10-50 ms)
 */

import type { NodeKey } from '../types';
import type { AABB } from '../utils/aabb';
import { createAABB, aabbSubdivideOctant } from '../utils/aabb';
import { vec3 } from '../utils/math';
import type { ChunkData, HierarchyNodeInfo } from '../scene/octree-node';
import type { DatasetAdapter, DatasetMetadata, PointAttributeInfo } from './dataset-adapter';

export interface MockAdapterOptions {
  maxDepth: number;
  pointsPerNode: number;
  rootMin: readonly [number, number, number];
  rootMax: readonly [number, number, number];
}

const DEFAULT_OPTIONS: MockAdapterOptions = {
  maxDepth: 4,
  pointsPerNode: 8000,
  rootMin: [-50, -50, -50],
  rootMax: [50, 50, 50],
};

/**
 * Compute the AABB for a given node key by descending from the root AABB.
 */
function computeNodeBBox(rootBBox: AABB, key: NodeKey): AABB {
  let bbox = createAABB(
    [rootBBox.min[0], rootBBox.min[1], rootBBox.min[2]],
    [rootBBox.max[0], rootBBox.max[1], rootBBox.max[2]],
  );
  // Skip the 'r' prefix; each subsequent character is an octant digit
  for (let i = 1; i < key.length; i++) {
    const octant = parseInt(key[i], 10);
    const child = createAABB([0, 0, 0], [0, 0, 0]);
    aabbSubdivideOctant(bbox, octant, child);
    bbox = child;
  }
  return bbox;
}

/**
 * Simple pseudo-random number generator (mulberry32) for determinism.
 */
function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Hash a string into a 32-bit integer (for seeding the PRNG).
 */
function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return hash;
}

export class MockDatasetAdapter implements DatasetAdapter {
  private readonly _options: MockAdapterOptions;
  private readonly _rootBBox: AABB;
  private readonly _pendingLoads = new Map<NodeKey, number>(); // key -> timeout id

  constructor(options?: Partial<MockAdapterOptions>) {
    this._options = { ...DEFAULT_OPTIONS, ...options };
    this._rootBBox = createAABB(this._options.rootMin, this._options.rootMax);
  }

  async getMetadata(): Promise<DatasetMetadata> {
    const opts = this._options;
    // Total nodes in a complete octree of depth d: sum(8^i, i=0..d)
    let totalNodes = 0;
    for (let d = 0; d <= opts.maxDepth; d++) {
      totalNodes += Math.pow(8, d);
    }
    const totalPoints = totalNodes * opts.pointsPerNode;

    const attributes: PointAttributeInfo[] = [
      { name: 'position', type: 'float32', components: 3 },
      { name: 'color', type: 'uint8', components: 3 },
      { name: 'intensity', type: 'uint16', components: 1 },
      { name: 'classification', type: 'uint8', components: 1 },
    ];

    return {
      name: 'Mock Point Cloud',
      boundingBox: createAABB(opts.rootMin, opts.rootMax),
      totalPointCount: totalPoints,
      rootNodeKey: 'r',
      pointAttributes: attributes,
      hierarchyDepth: opts.maxDepth,
      spacing: (opts.rootMax[0] - opts.rootMin[0]) / Math.pow(2, opts.maxDepth),
      projection: 'EPSG:4326',
    };
  }

  async getHierarchy(_rootKey: NodeKey): Promise<HierarchyNodeInfo[]> {
    const nodes: HierarchyNodeInfo[] = [];
    this._generateHierarchyRecursive('r', 0, nodes);
    return nodes;
  }

  loadChunk(key: NodeKey): Promise<ChunkData> {
    const delay = 10 + Math.floor(Math.random() * 40); // 10-50ms
    return new Promise<ChunkData>((resolve) => {
      const timeoutId = window.setTimeout(() => {
        this._pendingLoads.delete(key);
        resolve(this._generateChunk(key));
      }, delay);
      this._pendingLoads.set(key, timeoutId);
    });
  }

  abortChunk(key: NodeKey): void {
    const timeoutId = this._pendingLoads.get(key);
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
      this._pendingLoads.delete(key);
    }
  }

  dispose(): void {
    for (const [, timeoutId] of this._pendingLoads) {
      clearTimeout(timeoutId);
    }
    this._pendingLoads.clear();
  }

  // ─── Internal ────────────────────────────────────────────────────────────

  private _generateHierarchyRecursive(
    key: NodeKey,
    depth: number,
    out: HierarchyNodeInfo[],
  ): void {
    const bbox = computeNodeBBox(this._rootBBox, key);
    const isLeaf = depth >= this._options.maxDepth;
    const childMask = isLeaf ? 0 : 0xFF; // all 8 children if not leaf

    out.push({
      key,
      childMask,
      pointCount: this._options.pointsPerNode,
      boundingBox: bbox,
    });

    if (!isLeaf) {
      for (let octant = 0; octant < 8; octant++) {
        this._generateHierarchyRecursive(key + octant.toString(), depth + 1, out);
      }
    }
  }

  private _generateChunk(key: NodeKey): ChunkData {
    const bbox = computeNodeBBox(this._rootBBox, key);
    const count = this._options.pointsPerNode;
    const rng = mulberry32(hashString(key));

    const position = new Float32Array(count * 3);
    const color = new Uint8Array(count * 3);
    const intensity = new Uint16Array(count);
    const classification = new Uint8Array(count);

    const extX = bbox.max[0] - bbox.min[0];
    const extY = bbox.max[1] - bbox.min[1];
    const extZ = bbox.max[2] - bbox.min[2];

    // Centre of the root bounding box for intensity calculation
    const rootCx = (this._rootBBox.min[0] + this._rootBBox.max[0]) * 0.5;
    const rootCy = (this._rootBBox.min[1] + this._rootBBox.max[1]) * 0.5;
    const rootCz = (this._rootBBox.min[2] + this._rootBBox.max[2]) * 0.5;
    const rootRadius = vec3.distance(this._rootBBox.min, this._rootBBox.max) * 0.5;

    const classOptions = [2, 3, 4, 5, 6]; // ground, low/med/high veg, building

    for (let i = 0; i < count; i++) {
      // Random position within the node AABB (with slight Gaussian clustering toward centre)
      const u = rng(), v = rng(), w = rng();
      // Box-Muller-ish clustering: push points toward centre for visual interest
      const cx = bbox.min[0] + extX * (0.5 + 0.4 * (u - 0.5) + 0.1 * (rng() - 0.5));
      const cy = bbox.min[1] + extY * (0.5 + 0.4 * (v - 0.5) + 0.1 * (rng() - 0.5));
      const cz = bbox.min[2] + extZ * (0.5 + 0.4 * (w - 0.5) + 0.1 * (rng() - 0.5));

      // Clamp to AABB
      const px = Math.max(bbox.min[0], Math.min(bbox.max[0], cx));
      const py = Math.max(bbox.min[1], Math.min(bbox.max[1], cy));
      const pz = Math.max(bbox.min[2], Math.min(bbox.max[2], cz));

      position[i * 3] = px;
      position[i * 3 + 1] = py;
      position[i * 3 + 2] = pz;

      // Colour: map position to RGB for clear spatial structure
      const rootExtX = this._rootBBox.max[0] - this._rootBBox.min[0];
      const rootExtY = this._rootBBox.max[1] - this._rootBBox.min[1];
      const rootExtZ = this._rootBBox.max[2] - this._rootBBox.min[2];
      const r = rootExtX > 0 ? ((px - this._rootBBox.min[0]) / rootExtX) : 0.5;
      const g = rootExtY > 0 ? ((py - this._rootBBox.min[1]) / rootExtY) : 0.5;
      const b = rootExtZ > 0 ? ((pz - this._rootBBox.min[2]) / rootExtZ) : 0.5;
      color[i * 3] = Math.max(0, Math.min(255, Math.floor(r * 255)));
      color[i * 3 + 1] = Math.max(0, Math.min(255, Math.floor(g * 255)));
      color[i * 3 + 2] = Math.max(0, Math.min(255, Math.floor(b * 255)));

      // Intensity: distance from root centre, normalised
      const dx = px - rootCx;
      const dy = py - rootCy;
      const dz = pz - rootCz;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const normDist = rootRadius > 0 ? Math.min(1, dist / rootRadius) : 0;
      intensity[i] = Math.floor((1 - normDist) * 65535);

      // Classification: pseudo-random from the standard set
      classification[i] = classOptions[Math.floor(rng() * classOptions.length)];
    }

    return {
      nodeKey: key,
      pointCount: count,
      position,
      color,
      intensity,
      classification,
    };
  }
}
