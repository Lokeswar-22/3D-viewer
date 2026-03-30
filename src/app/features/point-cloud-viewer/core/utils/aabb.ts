/**
 * Axis-aligned bounding box (AABB) operations.
 */

import type { Vec3 } from '../types';
import { vec3 } from './math';

export interface AABB {
  min: Vec3;
  max: Vec3;
}

/**
 * Create a new AABB from min/max arrays or values.
 */
export function createAABB(
  min: Vec3 | readonly [number, number, number],
  max: Vec3 | readonly [number, number, number],
): AABB {
  return {
    min: vec3.fromValues(min[0], min[1], min[2]),
    max: vec3.fromValues(max[0], max[1], max[2]),
  };
}

/**
 * Compute the centre of an AABB.
 */
export function aabbCenter(aabb: AABB, out: Vec3): Vec3 {
  out[0] = (aabb.min[0] + aabb.max[0]) * 0.5;
  out[1] = (aabb.min[1] + aabb.max[1]) * 0.5;
  out[2] = (aabb.min[2] + aabb.max[2]) * 0.5;
  return out;
}

/**
 * Compute the size (extents) of an AABB.
 */
export function aabbSize(aabb: AABB, out: Vec3): Vec3 {
  out[0] = aabb.max[0] - aabb.min[0];
  out[1] = aabb.max[1] - aabb.min[1];
  out[2] = aabb.max[2] - aabb.min[2];
  return out;
}

/**
 * Compute the half-diagonal length (bounding sphere radius).
 */
export function aabbRadius(aabb: AABB): number {
  const dx = aabb.max[0] - aabb.min[0];
  const dy = aabb.max[1] - aabb.min[1];
  const dz = aabb.max[2] - aabb.min[2];
  return 0.5 * Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Test whether a point lies inside (inclusive) the AABB.
 */
export function aabbContainsPoint(aabb: AABB, point: Vec3): boolean {
  return (
    point[0] >= aabb.min[0] && point[0] <= aabb.max[0] &&
    point[1] >= aabb.min[1] && point[1] <= aabb.max[1] &&
    point[2] >= aabb.min[2] && point[2] <= aabb.max[2]
  );
}

/**
 * Test whether two AABBs overlap.
 */
export function aabbIntersectsAABB(a: AABB, b: AABB): boolean {
  return (
    a.min[0] <= b.max[0] && a.max[0] >= b.min[0] &&
    a.min[1] <= b.max[1] && a.max[1] >= b.min[1] &&
    a.min[2] <= b.max[2] && a.max[2] >= b.min[2]
  );
}

/**
 * Compute the union of two AABBs.
 */
export function aabbMerge(a: AABB, b: AABB, out: AABB): AABB {
  out.min[0] = Math.min(a.min[0], b.min[0]);
  out.min[1] = Math.min(a.min[1], b.min[1]);
  out.min[2] = Math.min(a.min[2], b.min[2]);
  out.max[0] = Math.max(a.max[0], b.max[0]);
  out.max[1] = Math.max(a.max[1], b.max[1]);
  out.max[2] = Math.max(a.max[2], b.max[2]);
  return out;
}

/**
 * Expand an AABB to include a point (mutates in place).
 */
export function aabbExpandByPoint(aabb: AABB, point: Vec3): void {
  if (point[0] < aabb.min[0]) aabb.min[0] = point[0];
  if (point[1] < aabb.min[1]) aabb.min[1] = point[1];
  if (point[2] < aabb.min[2]) aabb.min[2] = point[2];
  if (point[0] > aabb.max[0]) aabb.max[0] = point[0];
  if (point[1] > aabb.max[1]) aabb.max[1] = point[1];
  if (point[2] > aabb.max[2]) aabb.max[2] = point[2];
}

/**
 * Surface area of an AABB.
 */
export function aabbSurfaceArea(aabb: AABB): number {
  const dx = aabb.max[0] - aabb.min[0];
  const dy = aabb.max[1] - aabb.min[1];
  const dz = aabb.max[2] - aabb.min[2];
  return 2 * (dx * dy + dy * dz + dz * dx);
}

/**
 * Subdivide an AABB into one of 8 octants (0-7).
 *
 * Octant bits:
 *   bit 0 (1) = X: 0 → min..mid, 1 → mid..max
 *   bit 1 (2) = Y: 0 → min..mid, 1 → mid..max
 *   bit 2 (4) = Z: 0 → min..mid, 1 → mid..max
 */
export function aabbSubdivideOctant(aabb: AABB, octant: number, out: AABB): AABB {
  const cx = (aabb.min[0] + aabb.max[0]) * 0.5;
  const cy = (aabb.min[1] + aabb.max[1]) * 0.5;
  const cz = (aabb.min[2] + aabb.max[2]) * 0.5;

  if (octant & 1) {
    out.min[0] = cx;
    out.max[0] = aabb.max[0];
  } else {
    out.min[0] = aabb.min[0];
    out.max[0] = cx;
  }

  if (octant & 2) {
    out.min[1] = cy;
    out.max[1] = aabb.max[1];
  } else {
    out.min[1] = aabb.min[1];
    out.max[1] = cy;
  }

  if (octant & 4) {
    out.min[2] = cz;
    out.max[2] = aabb.max[2];
  } else {
    out.min[2] = aabb.min[2];
    out.max[2] = cz;
  }

  return out;
}
