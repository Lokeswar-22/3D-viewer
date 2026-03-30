/**
 * Dataset adapter interface for loading point cloud data from any source.
 */

import type { NodeKey } from '../types';
import type { AABB } from '../utils/aabb';
import type { ChunkData, HierarchyNodeInfo } from '../scene/octree-node';

/**
 * Information about a single point attribute in the dataset.
 */
export interface PointAttributeInfo {
  readonly name: string;
  readonly type: 'float32' | 'uint8' | 'uint16' | 'int32';
  readonly components: number;
}

/**
 * Metadata describing a point cloud dataset.
 */
export interface DatasetMetadata {
  readonly name: string;
  readonly boundingBox: AABB;
  readonly totalPointCount: number;
  readonly rootNodeKey: NodeKey;
  readonly pointAttributes: readonly PointAttributeInfo[];
  readonly hierarchyDepth: number;
  readonly spacing: number;
  readonly projection: string;
}

/**
 * Adapter interface that must be implemented for each data source format.
 */
export interface DatasetAdapter {
  /** Fetch dataset metadata. */
  getMetadata(): Promise<DatasetMetadata>;

  /** Fetch the hierarchy (list of all nodes) starting from the given root key. */
  getHierarchy(rootKey: NodeKey): Promise<HierarchyNodeInfo[]>;

  /** Load the point data for a single node. */
  loadChunk(key: NodeKey): Promise<ChunkData>;

  /** Abort a pending load request for a node. */
  abortChunk(key: NodeKey): void;

  /** Release all resources held by this adapter. */
  dispose(): void;
}
