/**
 * Frustum extraction and AABB intersection test.
 */

import type { Mat4, Vec3 } from '../types';
import type { AABB } from './aabb';

export const enum FrustumTestResult {
  Outside = 0,
  Inside = 1,
  Intersecting = 2,
}

export interface Plane {
  normal: Vec3;
  distance: number;
}

function createPlane(): Plane {
  return { normal: new Float32Array(3), distance: 0 };
}

function normalizePlane(p: Plane): void {
  const nx = p.normal[0], ny = p.normal[1], nz = p.normal[2];
  const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
  if (len > 0) {
    const invLen = 1 / len;
    p.normal[0] *= invLen;
    p.normal[1] *= invLen;
    p.normal[2] *= invLen;
    p.distance *= invLen;
  }
}

/**
 * Frustum represented by 6 planes: left, right, bottom, top, near, far.
 */
export class Frustum {
  readonly planes: readonly [Plane, Plane, Plane, Plane, Plane, Plane];

  constructor() {
    this.planes = [
      createPlane(), // left
      createPlane(), // right
      createPlane(), // bottom
      createPlane(), // top
      createPlane(), // near
      createPlane(), // far
    ];
  }
}

/**
 * Extract 6 frustum planes from a view-projection matrix (column-major).
 *
 * Uses the Gribb-Hartmann method:
 *   left   = row3 + row0
 *   right  = row3 - row0
 *   bottom = row3 + row1
 *   top    = row3 - row1
 *   near   = row3 + row2
 *   far    = row3 - row2
 *
 * "Row i" of a column-major matrix M is: M[i], M[4+i], M[8+i], M[12+i].
 */
export function extractFrustumFromViewProjection(vp: Mat4): Frustum {
  const f = new Frustum();
  const p = f.planes;

  // left = row3 + row0
  p[0].normal[0] = vp[3] + vp[0];
  p[0].normal[1] = vp[7] + vp[4];
  p[0].normal[2] = vp[11] + vp[8];
  p[0].distance = vp[15] + vp[12];

  // right = row3 - row0
  p[1].normal[0] = vp[3] - vp[0];
  p[1].normal[1] = vp[7] - vp[4];
  p[1].normal[2] = vp[11] - vp[8];
  p[1].distance = vp[15] - vp[12];

  // bottom = row3 + row1
  p[2].normal[0] = vp[3] + vp[1];
  p[2].normal[1] = vp[7] + vp[5];
  p[2].normal[2] = vp[11] + vp[9];
  p[2].distance = vp[15] + vp[13];

  // top = row3 - row1
  p[3].normal[0] = vp[3] - vp[1];
  p[3].normal[1] = vp[7] - vp[5];
  p[3].normal[2] = vp[11] - vp[9];
  p[3].distance = vp[15] - vp[13];

  // near = row3 + row2
  p[4].normal[0] = vp[3] + vp[2];
  p[4].normal[1] = vp[7] + vp[6];
  p[4].normal[2] = vp[11] + vp[10];
  p[4].distance = vp[15] + vp[14];

  // far = row3 - row2
  p[5].normal[0] = vp[3] - vp[2];
  p[5].normal[1] = vp[7] - vp[6];
  p[5].normal[2] = vp[11] - vp[10];
  p[5].distance = vp[15] - vp[14];

  for (let i = 0; i < 6; i++) {
    normalizePlane(p[i]);
  }

  return f;
}

/**
 * Test a frustum against an AABB.
 *
 * For each plane, computes the "positive vertex" (p-vertex) and "negative vertex"
 * (n-vertex) of the AABB relative to the plane normal. If the n-vertex is on the
 * positive side of all planes, the AABB is fully inside. If any p-vertex is on the
 * negative side, the AABB is fully outside. Otherwise it intersects.
 */
export function frustumIntersectsAABB(frustum: Frustum, aabb: AABB): FrustumTestResult {
  let allInside = true;

  for (let i = 0; i < 6; i++) {
    const plane = frustum.planes[i];
    const nx = plane.normal[0], ny = plane.normal[1], nz = plane.normal[2];

    // p-vertex: farthest point along plane normal
    const px = nx >= 0 ? aabb.max[0] : aabb.min[0];
    const py = ny >= 0 ? aabb.max[1] : aabb.min[1];
    const pz = nz >= 0 ? aabb.max[2] : aabb.min[2];

    // n-vertex: nearest point along plane normal
    const nxV = nx >= 0 ? aabb.min[0] : aabb.max[0];
    const nyV = ny >= 0 ? aabb.min[1] : aabb.max[1];
    const nzV = nz >= 0 ? aabb.min[2] : aabb.max[2];

    // If p-vertex is behind the plane, AABB is entirely outside
    if (nx * px + ny * py + nz * pz + plane.distance < 0) {
      return FrustumTestResult.Outside;
    }

    // If n-vertex is behind the plane, AABB is not fully inside
    if (nx * nxV + ny * nyV + nz * nzV + plane.distance < 0) {
      allInside = false;
    }
  }

  return allInside ? FrustumTestResult.Inside : FrustumTestResult.Intersecting;
}
