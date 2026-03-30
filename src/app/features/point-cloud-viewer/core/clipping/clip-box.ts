/**
 * Clip box state and factory.
 */

import type { Vec3 } from '../types';
import { vec3 } from '../utils/math';

export interface ClipBoxState {
  min: Vec3;
  max: Vec3;
  enabled: boolean;
  mode: 'inside' | 'outside'; // 'inside' = keep points inside, 'outside' = keep points outside
}

/**
 * Create a clip box from min/max corners.
 * Default mode is 'inside' (keep points inside the box).
 */
export function createClipBox(min: Vec3, max: Vec3): ClipBoxState {
  return {
    min: vec3.fromValues(min[0], min[1], min[2]),
    max: vec3.fromValues(max[0], max[1], max[2]),
    enabled: true,
    mode: 'inside',
  };
}
