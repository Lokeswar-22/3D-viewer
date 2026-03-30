/**
 * SceneGraph manages the octree structure — construction, lookup, lifecycle.
 */

import { type NodeKey, type NodeLifecycle, NodeLifecycle as NL } from '../types';
import type { IDisposable } from '../utils/disposable';
import { OctreeNode, type HierarchyNodeInfo } from './octree-node';

export class SceneGraph implements IDisposable {
  root: OctreeNode | null = null;

  /** O(1) lookup by node key. */
  readonly nodeMap: Map<NodeKey, OctreeNode> = new Map();

  /**
   * Build the octree from a flat list of hierarchy node descriptors.
   * Establishes parent-child links using the key naming convention:
   *   - root key is "r"
   *   - child keys are parent key + octant digit, e.g. "r0", "r03", "r037"
   */
  buildFromHierarchy(nodes: HierarchyNodeInfo[]): void {
    // Clear previous state
    this.nodeMap.clear();
    this.root = null;

    // First pass: create all OctreeNode instances
    for (const info of nodes) {
      const node = new OctreeNode(info);
      this.nodeMap.set(info.key, node);
    }

    // Second pass: establish parent-child links
    for (const [key, node] of this.nodeMap) {
      if (key === 'r') {
        this.root = node;
        continue;
      }
      // Parent key is everything except the last character
      const parentKey = key.slice(0, -1);
      const parent = this.nodeMap.get(parentKey);
      if (parent) {
        node.parent = parent;
        // Last character of the key is the octant index
        const octant = parseInt(key[key.length - 1], 10);
        if (octant >= 0 && octant <= 7) {
          parent.children[octant] = node;
        }
      }
    }
  }

  /**
   * Get a node by its key.
   */
  getNode(key: NodeKey): OctreeNode | undefined {
    return this.nodeMap.get(key);
  }

  /**
   * Get all nodes in the scene graph.
   */
  getAllNodes(): OctreeNode[] {
    return Array.from(this.nodeMap.values());
  }

  /**
   * Get all nodes that have loaded or uploaded data.
   */
  getLoadedNodes(): OctreeNode[] {
    const result: OctreeNode[] = [];
    for (const node of this.nodeMap.values()) {
      if (
        node.lifecycle === NL.Loaded ||
        node.lifecycle === NL.Uploaded ||
        node.lifecycle === NL.Visible
      ) {
        result.push(node);
      }
    }
    return result;
  }

  /**
   * Get all nodes marked as visible in the given frame.
   */
  getVisibleNodes(frameNumber: number): OctreeNode[] {
    const result: OctreeNode[] = [];
    for (const node of this.nodeMap.values()) {
      if (node.lastVisibleFrame === frameNumber) {
        result.push(node);
      }
    }
    return result;
  }

  /**
   * Update a node's lifecycle state.
   */
  setNodeLifecycle(key: NodeKey, lifecycle: NodeLifecycle): void {
    const node = this.nodeMap.get(key);
    if (node) {
      node.lifecycle = lifecycle;
    }
  }

  /**
   * Clear all nodes and reset the graph for reuse with new data.
   */
  clear(): void {
    this.nodeMap.clear();
    this.root = null;
  }

  /**
   * Clear all data and reset.
   */
  dispose(): void {
    this.clear();
  }
}
