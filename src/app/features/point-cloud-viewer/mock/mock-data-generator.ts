/**
 * Utilities for generating mock octree hierarchy and chunk data.
 *
 * Can be used independently of MockDatasetAdapter for testing and prototyping.
 */

import type { NodeKey } from '../core/types';
import type { AABB } from '../core/utils/aabb';
import { createAABB, aabbSubdivideOctant } from '../core/utils/aabb';
import { vec3 } from '../core/utils/math';
import type { ChunkData, HierarchyNodeInfo } from '../core/scene/octree-node';

/**
 * Compute the bounding box for a node given its key and the root AABB.
 * The key starts with 'r' followed by octant digits.
 */
export function computeNodeBBoxFromKey(rootBBox: AABB, key: NodeKey): AABB {
  let bbox = createAABB(
    [rootBBox.min[0], rootBBox.min[1], rootBBox.min[2]],
    [rootBBox.max[0], rootBBox.max[1], rootBBox.max[2]],
  );
  for (let i = 1; i < key.length; i++) {
    const octant = parseInt(key[i], 10);
    const child = createAABB([0, 0, 0], [0, 0, 0]);
    aabbSubdivideOctant(bbox, octant, child);
    bbox = child;
  }
  return bbox;
}

/**
 * Generate a complete octree hierarchy up to the given max depth.
 *
 * @param rootBBox Root bounding box
 * @param maxDepth Maximum depth of the octree (root is depth 0)
 * @param pointsPerNode Number of points per node
 * @returns Flat array of all hierarchy node descriptors
 */
export function generateOctreeHierarchy(
  rootBBox: AABB,
  maxDepth: number,
  pointsPerNode = 8000,
): HierarchyNodeInfo[] {
  const nodes: HierarchyNodeInfo[] = [];
  _generateRecursive(rootBBox, 'r', 0, maxDepth, pointsPerNode, nodes);
  return nodes;
}

function _generateRecursive(
  rootBBox: AABB,
  key: NodeKey,
  depth: number,
  maxDepth: number,
  pointsPerNode: number,
  out: HierarchyNodeInfo[],
): void {
  const bbox = computeNodeBBoxFromKey(rootBBox, key);
  const isLeaf = depth >= maxDepth;
  const childMask = isLeaf ? 0 : 0xFF;

  out.push({
    key,
    childMask,
    pointCount: pointsPerNode,
    boundingBox: bbox,
  });

  if (!isLeaf) {
    for (let octant = 0; octant < 8; octant++) {
      _generateRecursive(
        rootBBox,
        key + octant.toString(),
        depth + 1,
        maxDepth,
        pointsPerNode,
        out,
      );
    }
  }
}

/**
 * Simple seedable PRNG (mulberry32).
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

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return hash;
}

/**
 * Generate random but visually coherent point data within a bounding box.
 *
 * Produces:
 * - Positions: clustered toward the centre of the AABB
 * - Colours: spatial gradient (R=x, G=y, B=z)
 * - Intensity: inversely proportional to distance from AABB centre
 * - Classification: randomly drawn from ASPRS classes [2,3,4,5,6]
 */
export function generateChunkPoints(
  bbox: AABB,
  count: number,
  key: NodeKey,
): ChunkData {
  const rng = mulberry32(hashString(key));

  const position = new Float32Array(count * 3);
  const color = new Uint8Array(count * 3);
  const intensity = new Uint16Array(count);
  const classification = new Uint8Array(count);

  const extX = bbox.max[0] - bbox.min[0];
  const extY = bbox.max[1] - bbox.min[1];
  const extZ = bbox.max[2] - bbox.min[2];

  const cx = (bbox.min[0] + bbox.max[0]) * 0.5;
  const cy = (bbox.min[1] + bbox.max[1]) * 0.5;
  const cz = (bbox.min[2] + bbox.max[2]) * 0.5;
  const halfDiag = Math.sqrt(extX * extX + extY * extY + extZ * extZ) * 0.5;

  const classOptions = [2, 3, 4, 5, 6];

  for (let i = 0; i < count; i++) {
    // Gaussian-ish clustering toward centre
    const u = rng(), v = rng(), w = rng();
    const px = Math.max(
      bbox.min[0],
      Math.min(bbox.max[0], bbox.min[0] + extX * (0.5 + 0.4 * (u - 0.5) + 0.1 * (rng() - 0.5))),
    );
    const py = Math.max(
      bbox.min[1],
      Math.min(bbox.max[1], bbox.min[1] + extY * (0.5 + 0.4 * (v - 0.5) + 0.1 * (rng() - 0.5))),
    );
    const pz = Math.max(
      bbox.min[2],
      Math.min(bbox.max[2], bbox.min[2] + extZ * (0.5 + 0.4 * (w - 0.5) + 0.1 * (rng() - 0.5))),
    );

    position[i * 3] = px;
    position[i * 3 + 1] = py;
    position[i * 3 + 2] = pz;

    // Spatial gradient colour
    const normX = extX > 0 ? (px - bbox.min[0]) / extX : 0.5;
    const normY = extY > 0 ? (py - bbox.min[1]) / extY : 0.5;
    const normZ = extZ > 0 ? (pz - bbox.min[2]) / extZ : 0.5;
    color[i * 3] = Math.floor(normX * 255);
    color[i * 3 + 1] = Math.floor(normY * 255);
    color[i * 3 + 2] = Math.floor(normZ * 255);

    // Intensity: centre-weighted
    const dx = px - cx, dy = py - cy, dz = pz - cz;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const normDist = halfDiag > 0 ? Math.min(1, dist / halfDiag) : 0;
    intensity[i] = Math.floor((1 - normDist) * 65535);

    // Classification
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
