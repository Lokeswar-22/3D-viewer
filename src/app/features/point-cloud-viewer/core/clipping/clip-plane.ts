/**
 * Clip plane state and factory.
 */

import type { Vec3 } from '../types';
import { vec3 } from '../utils/math';

export interface ClipPlaneState {
  normal: Vec3;
  distance: number;
  enabled: boolean;
}

/**
 * Create a clip plane from normal components and distance.
 * The plane equation is: dot(normal, point) + distance = 0.
 * Points where dot(normal, point) + distance > 0 are kept.
 */
export function createClipPlane(
  nx: number,
  ny: number,
  nz: number,
  d: number,
): ClipPlaneState {
  return {
    normal: vec3.fromValues(nx, ny, nz),
    distance: d,
    enabled: true,
  };
}
