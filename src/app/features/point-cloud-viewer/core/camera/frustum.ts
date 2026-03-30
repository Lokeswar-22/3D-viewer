/**
 * Re-exports frustum utilities and provides integration with the Camera.
 */

import type { Mat4 } from '../types';

export {
  type Frustum,
  type Plane,
  type FrustumTestResult,
  extractFrustumFromViewProjection,
  frustumIntersectsAABB,
} from '../utils/frustum-culling';

import { type Frustum, extractFrustumFromViewProjection } from '../utils/frustum-culling';
import type { Camera } from './camera';

/**
 * Create a Frustum from the camera's current view-projection matrix.
 * Assumes camera.update() has been called.
 */
export function createFrustumFromCamera(camera: Camera): Frustum {
  return extractFrustumFromViewProjection(camera.viewProjectionMatrix);
}

/**
 * Create a Frustum from an arbitrary view-projection matrix.
 */
export function createFrustumFromMatrix(vp: Mat4): Frustum {
  return extractFrustumFromViewProjection(vp);
}
