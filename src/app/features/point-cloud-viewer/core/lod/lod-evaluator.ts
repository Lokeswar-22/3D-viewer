/**
 * Screen-space error (SSE) based LOD evaluation.
 *
 * SSE measures the approximate on-screen pixel size of a node's bounding sphere.
 * Higher SSE = more visually important = higher rendering priority.
 */

import type { OctreeNode } from '../scene/octree-node';
import type { Camera } from '../camera/camera';
import { aabbCenter, aabbRadius } from '../utils/aabb';
import { vec3 } from '../utils/math';

// Pre-allocated scratch vectors
const _center = vec3.create();

/**
 * Compute the screen-space error for a node.
 *
 * Formula: SSE = (boundingSphereRadius / distance) * screenHeight / (2 * tan(fov/2))
 *
 * This gives the approximate pixel diameter of the node's bounding sphere
 * as projected onto the screen.
 *
 * @returns SSE value (larger = more important on screen)
 */
export function computeSSE(
  node: OctreeNode,
  camera: Camera,
  screenHeight: number,
): number {
  const radius = aabbRadius(node.boundingBox);
  aabbCenter(node.boundingBox, _center);

  const distance = vec3.distance(camera.position, _center);

  // Avoid division by zero — if the camera is inside the bounding sphere,
  // the node is very important.
  if (distance < radius) {
    return screenHeight; // Maximum importance
  }

  const projFactor = screenHeight / (2.0 * Math.tan(camera.fovY * 0.5));
  return (radius / distance) * projFactor;
}
