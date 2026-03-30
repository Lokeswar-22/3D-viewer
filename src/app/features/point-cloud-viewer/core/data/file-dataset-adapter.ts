/**
 * DatasetAdapter that wraps a ParsedPointCloud (from PLY or XYZ parsers)
 * into the engine's DatasetAdapter interface for in-memory file data.
 *
 * For small files (≤ 500K points): serves a single root node with all data.
 * For large files (> 500K points): creates a simple 1-level octree with
 * 8 child octants and a decimated root, enabling basic LOD.
 */

import type { DatasetAdapter, DatasetMetadata, PointAttributeInfo } from './dataset-adapter';
import type { ChunkData, HierarchyNodeInfo } from '../scene/octree-node';
import { createAABB } from '../utils/aabb';
import type { AABB } from '../utils/aabb';
import type { NodeKey } from '../types';
import type { ParsedPointCloud } from './ply-parser';
import { parsePLY } from './ply-parser';
import { parseXYZ } from './xyz-parser';
import { parseLAS } from './las-parser';

// ─── Constants ──────────────────────────────────────────────────────────────

/** Build a depth-2 octree for files above this threshold. */
const MULTI_LEVEL_THRESHOLD = 500_000;

/** Build a depth-1 octree for files above this threshold (but below MULTI_LEVEL). */
const SINGLE_LEVEL_THRESHOLD = 100_000;

/** Root decimation factor for depth-2 trees (every 64th point). */
const ROOT_DECIMATION_D2 = 64;

/** Depth-1 node decimation factor for depth-2 trees (every 8th point). */
const NODE_DECIMATION_D1 = 8;

/** Root decimation factor for depth-1 trees (every 8th point). */
const ROOT_DECIMATION_STRIDE = 8;

// ─── File format detection & unified parse function ─────────────────────────

/**
 * Parse a point cloud file by detecting its format from the file extension.
 *
 * Supported extensions: `.las`, `.ply`, `.xyz`, `.txt`, `.pts`
 *
 * @param file A File object (from an `<input type="file">` or drag-and-drop).
 * @returns A ParsedPointCloud ready to feed into FileDatasetAdapter.
 * @throws Error if the file extension is not recognized or parsing fails.
 */
export async function parsePointCloudFile(file: File): Promise<ParsedPointCloud> {
  const name = file.name.toLowerCase();
  const dotIndex = name.lastIndexOf('.');
  const ext = dotIndex >= 0 ? name.substring(dotIndex) : '';

  switch (ext) {
    case '.las': {
      const buffer = await file.arrayBuffer();
      return parseLAS(buffer);
    }
    case '.ply': {
      const buffer = await file.arrayBuffer();
      return parsePLY(buffer);
    }
    case '.xyz':
    case '.txt':
    case '.pts': {
      const text = await file.text();
      return parseXYZ(text);
    }
    case '.rcp':
    case '.rcs':
      throw new Error(
        `RCP/RCS files are Autodesk ReCap proprietary format and cannot be opened directly in the browser.\n\n` +
        `To view this point cloud, please convert it to LAS or PLY format:\n` +
        `• In Autodesk ReCap: File → Export → choose LAS or E57\n` +
        `• In CloudCompare (free): File → Open → select your RCS scans → File → Save As → LAS or PLY\n` +
        `• Using pdal (command line): pdal translate input.rcp output.las`,
      );
    default:
      throw new Error(
        `Unsupported file extension "${ext}".\n\nSupported formats: .las, .ply, .xyz, .txt, .pts\n` +
        `For RCP/RCS files: export to LAS or PLY from Autodesk ReCap or CloudCompare first.`,
      );
  }
}

// ─── Octree subdivision helpers ─────────────────────────────────────────────

/**
 * Determine which octant (0-7) a point falls into relative to the AABB centre.
 *
 * Octant bit layout (matching aabb.ts convention):
 *   bit 0 (1) = X: 0 → min..mid, 1 → mid..max
 *   bit 1 (2) = Y: 0 → min..mid, 1 → mid..max
 *   bit 2 (4) = Z: 0 → min..mid, 1 → mid..max
 */
function pointOctant(
  px: number, py: number, pz: number,
  cx: number, cy: number, cz: number,
): number {
  let octant = 0;
  if (px >= cx) octant |= 1;
  if (py >= cy) octant |= 2;
  if (pz >= cz) octant |= 4;
  return octant;
}

/** Build the AABB for a specific octant of a parent AABB. */
function octantAABB(parent: AABB, octant: number): AABB {
  const cx = (parent.min[0] + parent.max[0]) * 0.5;
  const cy = (parent.min[1] + parent.max[1]) * 0.5;
  const cz = (parent.min[2] + parent.max[2]) * 0.5;

  const minX = (octant & 1) ? cx : parent.min[0];
  const maxX = (octant & 1) ? parent.max[0] : cx;
  const minY = (octant & 2) ? cy : parent.min[1];
  const maxY = (octant & 2) ? parent.max[1] : cy;
  const minZ = (octant & 4) ? cz : parent.min[2];
  const maxZ = (octant & 4) ? parent.max[2] : cz;

  return createAABB([minX, minY, minZ], [maxX, maxY, maxZ]);
}

// ─── Internal pre-computed octree data ──────────────────────────────────────

interface OctreeChunkStore {
  readonly chunks: ReadonlyMap<NodeKey, ChunkData>;
  readonly hierarchy: readonly HierarchyNodeInfo[];
  readonly hierarchyDepth: number;
}

/**
 * Build a single-node store (no subdivision) for small point clouds.
 */
function buildFlatStore(parsed: ParsedPointCloud): OctreeChunkStore {
  const rootBBox = createAABB(parsed.bounds.min, parsed.bounds.max);
  const rootChunk: ChunkData = {
    nodeKey: 'r',
    pointCount: parsed.pointCount,
    position: parsed.position,
    color: parsed.color,
    intensity: parsed.intensity,
    classification: parsed.classification,
  };

  const rootInfo: HierarchyNodeInfo = {
    key: 'r',
    childMask: 0,
    pointCount: parsed.pointCount,
    boundingBox: rootBBox,
  };

  const chunks = new Map<NodeKey, ChunkData>();
  chunks.set('r', rootChunk);

  return { chunks, hierarchy: [rootInfo], hierarchyDepth: 0 };
}

/**
 * Build a 1-level octree store for large point clouds.
 *
 * Root 'r' contains a decimated subset (every Nth point).
 * Each child 'r0'..'r7' contains points falling in that octant.
 */
function buildOctreeStore(parsed: ParsedPointCloud): OctreeChunkStore {
  const rootBBox = createAABB(parsed.bounds.min, parsed.bounds.max);
  const cx = (parsed.bounds.min[0] + parsed.bounds.max[0]) * 0.5;
  const cy = (parsed.bounds.min[1] + parsed.bounds.max[1]) * 0.5;
  const cz = (parsed.bounds.min[2] + parsed.bounds.max[2]) * 0.5;

  const count = parsed.pointCount;
  const hasColor = parsed.color !== null;
  const hasIntensity = parsed.intensity !== null;
  const hasClassification = parsed.classification !== null;

  // ── Pass 1: assign each point to an octant and count per-octant ───────
  const octantAssignment = new Uint8Array(count);
  const octantCounts = new Uint32Array(8);

  for (let i = 0; i < count; i++) {
    const px = parsed.position[i * 3];
    const py = parsed.position[i * 3 + 1];
    const pz = parsed.position[i * 3 + 2];
    const oct = pointOctant(px, py, pz, cx, cy, cz);
    octantAssignment[i] = oct;
    octantCounts[oct]++;
  }

  // ── Allocate child arrays ─────────────────────────────────────────────
  const childPosition: Float32Array[] = [];
  const childColor: (Uint8Array | null)[] = [];
  const childIntensity: (Uint16Array | null)[] = [];
  const childClassification: (Uint8Array | null)[] = [];
  const childWriteIdx = new Uint32Array(8);

  for (let o = 0; o < 8; o++) {
    const n = octantCounts[o];
    childPosition.push(new Float32Array(n * 3));
    childColor.push(hasColor ? new Uint8Array(n * 3) : null);
    childIntensity.push(hasIntensity ? new Uint16Array(n) : null);
    childClassification.push(hasClassification ? new Uint8Array(n) : null);
  }

  // ── Root decimated subset: every Nth point ────────────────────────────
  const rootCount = Math.ceil(count / ROOT_DECIMATION_STRIDE);
  const rootPosition = new Float32Array(rootCount * 3);
  const rootColor = hasColor ? new Uint8Array(rootCount * 3) : null;
  const rootIntensity = hasIntensity ? new Uint16Array(rootCount) : null;
  const rootClassification = hasClassification ? new Uint8Array(rootCount) : null;
  let rootWriteIdx = 0;

  // ── Pass 2: distribute points into child arrays + build decimated root ─
  for (let i = 0; i < count; i++) {
    const oct = octantAssignment[i];
    const wi = childWriteIdx[oct];

    // Copy position
    childPosition[oct][wi * 3] = parsed.position[i * 3];
    childPosition[oct][wi * 3 + 1] = parsed.position[i * 3 + 1];
    childPosition[oct][wi * 3 + 2] = parsed.position[i * 3 + 2];

    // Copy color
    if (hasColor && parsed.color) {
      const cArr = childColor[oct];
      if (cArr) {
        cArr[wi * 3] = parsed.color[i * 3];
        cArr[wi * 3 + 1] = parsed.color[i * 3 + 1];
        cArr[wi * 3 + 2] = parsed.color[i * 3 + 2];
      }
    }

    // Copy intensity
    if (hasIntensity && parsed.intensity) {
      const iArr = childIntensity[oct];
      if (iArr) iArr[wi] = parsed.intensity[i];
    }

    // Copy classification
    if (hasClassification && parsed.classification) {
      const clArr = childClassification[oct];
      if (clArr) clArr[wi] = parsed.classification[i];
    }

    childWriteIdx[oct] = wi + 1;

    // Decimated root: take every Nth point
    if (i % ROOT_DECIMATION_STRIDE === 0 && rootWriteIdx < rootCount) {
      rootPosition[rootWriteIdx * 3] = parsed.position[i * 3];
      rootPosition[rootWriteIdx * 3 + 1] = parsed.position[i * 3 + 1];
      rootPosition[rootWriteIdx * 3 + 2] = parsed.position[i * 3 + 2];

      if (rootColor && parsed.color) {
        rootColor[rootWriteIdx * 3] = parsed.color[i * 3];
        rootColor[rootWriteIdx * 3 + 1] = parsed.color[i * 3 + 1];
        rootColor[rootWriteIdx * 3 + 2] = parsed.color[i * 3 + 2];
      }
      if (rootIntensity && parsed.intensity) {
        rootIntensity[rootWriteIdx] = parsed.intensity[i];
      }
      if (rootClassification && parsed.classification) {
        rootClassification[rootWriteIdx] = parsed.classification[i];
      }
      rootWriteIdx++;
    }
  }

  // ── Build chunks map and hierarchy ────────────────────────────────────
  const chunks = new Map<NodeKey, ChunkData>();
  const hierarchy: HierarchyNodeInfo[] = [];

  // Determine childMask: which octants have at least 1 point
  let childMask = 0;
  for (let o = 0; o < 8; o++) {
    if (octantCounts[o] > 0) childMask |= (1 << o);
  }

  // Root node
  const actualRootCount = rootWriteIdx;
  chunks.set('r', {
    nodeKey: 'r',
    pointCount: actualRootCount,
    position: actualRootCount < rootCount ? rootPosition.subarray(0, actualRootCount * 3) : rootPosition,
    color: rootColor ? (actualRootCount < rootCount ? rootColor.subarray(0, actualRootCount * 3) : rootColor) : null,
    intensity: rootIntensity ? (actualRootCount < rootCount ? rootIntensity.subarray(0, actualRootCount) : rootIntensity) : null,
    classification: rootClassification ? (actualRootCount < rootCount ? rootClassification.subarray(0, actualRootCount) : rootClassification) : null,
  });

  hierarchy.push({
    key: 'r',
    childMask,
    pointCount: actualRootCount,
    boundingBox: rootBBox,
  });

  // Child nodes
  for (let o = 0; o < 8; o++) {
    const n = octantCounts[o];
    if (n === 0) continue;

    const key: NodeKey = `r${o}`;
    const bbox = octantAABB(rootBBox, o);

    chunks.set(key, {
      nodeKey: key,
      pointCount: n,
      position: childPosition[o],
      color: childColor[o],
      intensity: childIntensity[o],
      classification: childClassification[o],
    });

    hierarchy.push({
      key,
      childMask: 0, // leaf nodes
      pointCount: n,
      boundingBox: bbox,
    });
  }

  return { chunks, hierarchy, hierarchyDepth: 1 };
}

/**
 * Build a multi-level (depth-2) octree store for very large point clouds.
 *
 * - Root 'r': every 64th point (decimated from the entire file).
 * - Depth-1 'r0'..'r7': every 8th point in that octant.
 * - Depth-2 'r00'..'r77': all remaining points in the sub-octant (leaf nodes).
 */
function buildMultiLevelOctreeStore(parsed: ParsedPointCloud): OctreeChunkStore {
  const rootBBox = createAABB(parsed.bounds.min, parsed.bounds.max);
  const cx = (parsed.bounds.min[0] + parsed.bounds.max[0]) * 0.5;
  const cy = (parsed.bounds.min[1] + parsed.bounds.max[1]) * 0.5;
  const cz = (parsed.bounds.min[2] + parsed.bounds.max[2]) * 0.5;

  const count = parsed.pointCount;
  const hasColor = parsed.color !== null;
  const hasIntensity = parsed.intensity !== null;
  const hasClassification = parsed.classification !== null;

  // ── Pass 1: assign each point a depth-2 address (d1 octant + d2 sub-octant) ─
  // d1Octant: 0-7, d2SubOctant: 0-7 => leaf key = 'd1*8 + d2' (0..63)
  const d1Assignment = new Uint8Array(count);
  const d2Assignment = new Uint8Array(count);
  // 8 depth-1 octants, each with 8 depth-2 children = 64 leaf bins
  const leafCounts = new Uint32Array(64);

  // Compute depth-1 octant bounding boxes and centres
  const d1Boxes: AABB[] = [];
  const d1Centres: { cx: number; cy: number; cz: number }[] = [];
  for (let o = 0; o < 8; o++) {
    const box = octantAABB(rootBBox, o);
    d1Boxes.push(box);
    d1Centres.push({
      cx: (box.min[0] + box.max[0]) * 0.5,
      cy: (box.min[1] + box.max[1]) * 0.5,
      cz: (box.min[2] + box.max[2]) * 0.5,
    });
  }

  for (let i = 0; i < count; i++) {
    const px = parsed.position[i * 3];
    const py = parsed.position[i * 3 + 1];
    const pz = parsed.position[i * 3 + 2];

    const d1 = pointOctant(px, py, pz, cx, cy, cz);
    d1Assignment[i] = d1;

    const c = d1Centres[d1];
    const d2 = pointOctant(px, py, pz, c.cx, c.cy, c.cz);
    d2Assignment[i] = d2;

    leafCounts[d1 * 8 + d2]++;
  }

  // ── Allocate leaf arrays (depth-2 nodes) ─────────────────────────────────
  const leafPosition: Float32Array[] = new Array(64);
  const leafColor: (Uint8Array | null)[] = new Array(64);
  const leafIntensity: (Uint16Array | null)[] = new Array(64);
  const leafClassification: (Uint8Array | null)[] = new Array(64);
  const leafWriteIdx = new Uint32Array(64);

  for (let bin = 0; bin < 64; bin++) {
    const n = leafCounts[bin];
    leafPosition[bin] = new Float32Array(n * 3);
    leafColor[bin] = hasColor ? new Uint8Array(n * 3) : null;
    leafIntensity[bin] = hasIntensity ? new Uint16Array(n) : null;
    leafClassification[bin] = hasClassification ? new Uint8Array(n) : null;
  }

  // ── Pass 2: distribute points into leaf arrays ───────────────────────────
  for (let i = 0; i < count; i++) {
    const d1 = d1Assignment[i];
    const d2 = d2Assignment[i];
    const bin = d1 * 8 + d2;
    const wi = leafWriteIdx[bin];

    leafPosition[bin][wi * 3] = parsed.position[i * 3];
    leafPosition[bin][wi * 3 + 1] = parsed.position[i * 3 + 1];
    leafPosition[bin][wi * 3 + 2] = parsed.position[i * 3 + 2];

    if (hasColor && parsed.color) {
      const cArr = leafColor[bin];
      if (cArr) {
        cArr[wi * 3] = parsed.color[i * 3];
        cArr[wi * 3 + 1] = parsed.color[i * 3 + 1];
        cArr[wi * 3 + 2] = parsed.color[i * 3 + 2];
      }
    }
    if (hasIntensity && parsed.intensity) {
      const iArr = leafIntensity[bin];
      if (iArr) iArr[wi] = parsed.intensity[i];
    }
    if (hasClassification && parsed.classification) {
      const clArr = leafClassification[bin];
      if (clArr) clArr[wi] = parsed.classification[i];
    }

    leafWriteIdx[bin] = wi + 1;
  }

  // ── Build depth-1 decimated nodes (every NODE_DECIMATION_D1-th point) ────
  const chunks = new Map<NodeKey, ChunkData>();
  const hierarchy: HierarchyNodeInfo[] = [];

  // Track which depth-1 children exist and their childMasks
  let rootChildMask = 0;

  for (let d1 = 0; d1 < 8; d1++) {
    // Count total points in this depth-1 octant
    let d1Total = 0;
    let d1ChildMask = 0;
    for (let d2 = 0; d2 < 8; d2++) {
      const n = leafCounts[d1 * 8 + d2];
      if (n > 0) {
        d1Total += n;
        d1ChildMask |= (1 << d2);
      }
    }
    if (d1Total === 0) continue;

    rootChildMask |= (1 << d1);

    // Decimated depth-1 node: sample every NODE_DECIMATION_D1-th point across its leaves
    const d1DecCount = Math.ceil(d1Total / NODE_DECIMATION_D1);
    const d1Position = new Float32Array(d1DecCount * 3);
    const d1Color = hasColor ? new Uint8Array(d1DecCount * 3) : null;
    const d1Intensity = hasIntensity ? new Uint16Array(d1DecCount) : null;
    const d1Classification = hasClassification ? new Uint8Array(d1DecCount) : null;
    let d1WriteIdx = 0;
    let d1PointIdx = 0;

    for (let d2 = 0; d2 < 8; d2++) {
      const bin = d1 * 8 + d2;
      const n = leafCounts[bin];
      for (let j = 0; j < n; j++) {
        if (d1PointIdx % NODE_DECIMATION_D1 === 0 && d1WriteIdx < d1DecCount) {
          d1Position[d1WriteIdx * 3] = leafPosition[bin][j * 3];
          d1Position[d1WriteIdx * 3 + 1] = leafPosition[bin][j * 3 + 1];
          d1Position[d1WriteIdx * 3 + 2] = leafPosition[bin][j * 3 + 2];

          if (d1Color && leafColor[bin]) {
            d1Color[d1WriteIdx * 3] = leafColor[bin][j * 3];
            d1Color[d1WriteIdx * 3 + 1] = leafColor[bin][j * 3 + 1];
            d1Color[d1WriteIdx * 3 + 2] = leafColor[bin][j * 3 + 2];
          }
          if (d1Intensity && leafIntensity[bin]) {
            d1Intensity[d1WriteIdx] = leafIntensity[bin][j];
          }
          if (d1Classification && leafClassification[bin]) {
            d1Classification[d1WriteIdx] = leafClassification[bin][j];
          }
          d1WriteIdx++;
        }
        d1PointIdx++;
      }
    }

    const d1Key: NodeKey = `r${d1}`;
    const d1ActualCount = d1WriteIdx;
    chunks.set(d1Key, {
      nodeKey: d1Key,
      pointCount: d1ActualCount,
      position: d1ActualCount < d1DecCount ? d1Position.subarray(0, d1ActualCount * 3) : d1Position,
      color: d1Color ? (d1ActualCount < d1DecCount ? d1Color.subarray(0, d1ActualCount * 3) : d1Color) : null,
      intensity: d1Intensity ? (d1ActualCount < d1DecCount ? d1Intensity.subarray(0, d1ActualCount) : d1Intensity) : null,
      classification: d1Classification ? (d1ActualCount < d1DecCount ? d1Classification.subarray(0, d1ActualCount) : d1Classification) : null,
    });

    hierarchy.push({
      key: d1Key,
      childMask: d1ChildMask,
      pointCount: d1ActualCount,
      boundingBox: d1Boxes[d1],
    });

    // ── Depth-2 leaf nodes ───────────────────────────────────────────────
    for (let d2 = 0; d2 < 8; d2++) {
      const bin = d1 * 8 + d2;
      const n = leafCounts[bin];
      if (n === 0) continue;

      const leafKey: NodeKey = `r${d1}${d2}`;
      const leafBox = octantAABB(d1Boxes[d1], d2);

      chunks.set(leafKey, {
        nodeKey: leafKey,
        pointCount: n,
        position: leafPosition[bin],
        color: leafColor[bin],
        intensity: leafIntensity[bin],
        classification: leafClassification[bin],
      });

      hierarchy.push({
        key: leafKey,
        childMask: 0, // leaf nodes
        pointCount: n,
        boundingBox: leafBox,
      });
    }
  }

  // ── Root decimated node (every ROOT_DECIMATION_D2-th point) ──────────────
  const rootDecCount = Math.ceil(count / ROOT_DECIMATION_D2);
  const rootPosition = new Float32Array(rootDecCount * 3);
  const rootColor = hasColor ? new Uint8Array(rootDecCount * 3) : null;
  const rootIntensity = hasIntensity ? new Uint16Array(rootDecCount) : null;
  const rootClassification = hasClassification ? new Uint8Array(rootDecCount) : null;
  let rootWriteIdx = 0;

  for (let i = 0; i < count; i++) {
    if (i % ROOT_DECIMATION_D2 === 0 && rootWriteIdx < rootDecCount) {
      rootPosition[rootWriteIdx * 3] = parsed.position[i * 3];
      rootPosition[rootWriteIdx * 3 + 1] = parsed.position[i * 3 + 1];
      rootPosition[rootWriteIdx * 3 + 2] = parsed.position[i * 3 + 2];

      if (rootColor && parsed.color) {
        rootColor[rootWriteIdx * 3] = parsed.color[i * 3];
        rootColor[rootWriteIdx * 3 + 1] = parsed.color[i * 3 + 1];
        rootColor[rootWriteIdx * 3 + 2] = parsed.color[i * 3 + 2];
      }
      if (rootIntensity && parsed.intensity) {
        rootIntensity[rootWriteIdx] = parsed.intensity[i];
      }
      if (rootClassification && parsed.classification) {
        rootClassification[rootWriteIdx] = parsed.classification[i];
      }
      rootWriteIdx++;
    }
  }

  const actualRootCount = rootWriteIdx;
  chunks.set('r', {
    nodeKey: 'r',
    pointCount: actualRootCount,
    position: actualRootCount < rootDecCount ? rootPosition.subarray(0, actualRootCount * 3) : rootPosition,
    color: rootColor ? (actualRootCount < rootDecCount ? rootColor.subarray(0, actualRootCount * 3) : rootColor) : null,
    intensity: rootIntensity ? (actualRootCount < rootDecCount ? rootIntensity.subarray(0, actualRootCount) : rootIntensity) : null,
    classification: rootClassification ? (actualRootCount < rootDecCount ? rootClassification.subarray(0, actualRootCount) : rootClassification) : null,
  });

  hierarchy.unshift({
    key: 'r',
    childMask: rootChildMask,
    pointCount: actualRootCount,
    boundingBox: rootBBox,
  });

  return { chunks, hierarchy, hierarchyDepth: 2 };
}

// ─── FileDatasetAdapter ─────────────────────────────────────────────────────

export class FileDatasetAdapter implements DatasetAdapter {
  private readonly _fileName: string;
  private readonly _parsed: ParsedPointCloud;
  private readonly _store: OctreeChunkStore;
  private _disposed = false;

  constructor(parsed: ParsedPointCloud, fileName: string) {
    this._parsed = parsed;
    this._fileName = fileName;

    if (parsed.pointCount > MULTI_LEVEL_THRESHOLD) {
      this._store = buildMultiLevelOctreeStore(parsed);
    } else if (parsed.pointCount > SINGLE_LEVEL_THRESHOLD) {
      this._store = buildOctreeStore(parsed);
    } else {
      this._store = buildFlatStore(parsed);
    }
  }

  async getMetadata(): Promise<DatasetMetadata> {
    const parsed = this._parsed;
    const bbox = createAABB(parsed.bounds.min, parsed.bounds.max);

    // Compute spacing as a rough measure of point density
    const dx = parsed.bounds.max[0] - parsed.bounds.min[0];
    const dy = parsed.bounds.max[1] - parsed.bounds.min[1];
    const dz = parsed.bounds.max[2] - parsed.bounds.min[2];
    const volume = Math.max(dx, 1e-10) * Math.max(dy, 1e-10) * Math.max(dz, 1e-10);
    const density = parsed.pointCount / volume;
    const spacing = density > 0 ? Math.cbrt(1 / density) : 1;

    // Build attribute list from available data
    const attributes: PointAttributeInfo[] = [
      { name: 'position', type: 'float32', components: 3 },
    ];
    if (parsed.color) {
      attributes.push({ name: 'color', type: 'uint8', components: 3 });
    }
    if (parsed.intensity) {
      attributes.push({ name: 'intensity', type: 'uint16', components: 1 });
    }
    if (parsed.classification) {
      attributes.push({ name: 'classification', type: 'uint8', components: 1 });
    }

    return {
      name: this._fileName,
      boundingBox: bbox,
      totalPointCount: parsed.pointCount,
      rootNodeKey: 'r',
      pointAttributes: attributes,
      hierarchyDepth: this._store.hierarchyDepth,
      spacing,
      projection: '',
    };
  }

  async getHierarchy(_rootKey: NodeKey): Promise<HierarchyNodeInfo[]> {
    return [...this._store.hierarchy];
  }

  async loadChunk(key: NodeKey): Promise<ChunkData> {
    const chunk = this._store.chunks.get(key);
    if (!chunk) {
      throw new Error(`FileDatasetAdapter: no chunk found for key "${key}"`);
    }
    return chunk;
  }

  abortChunk(_key: NodeKey): void {
    // No-op: all data is in memory, there is nothing to abort.
  }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    // The chunks map and parsed data will be GC'd when the adapter is released.
    // No external resources to clean up.
  }
}
