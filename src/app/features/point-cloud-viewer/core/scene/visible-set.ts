/**
 * VisibleSet represents the set of octree nodes selected for rendering in a frame.
 */

import type { OctreeNode } from './octree-node';

export interface VisibleSet {
  readonly nodes: OctreeNode[];
  readonly totalPoints: number;
  readonly frameNumber: number;
}

/**
 * Create a VisibleSet from an array of nodes.
 */
export function createVisibleSet(
  nodes: OctreeNode[],
  frameNumber: number,
): VisibleSet {
  let totalPoints = 0;
  for (let i = 0; i < nodes.length; i++) {
    totalPoints += nodes[i].hierarchyInfo.pointCount;
  }
  return {
    nodes,
    totalPoints,
    frameNumber,
  };
}
