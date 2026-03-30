/**
 * CPU ray-cast picking fallback.
 *
 * Unprojects the screen point to a world-space ray and tests it against
 * all visible nodes' point data.
 */

import type { PickRequest, PickResult } from './picker';
import type { VisibleSet } from '../scene/visible-set';
import type { SceneGraph } from '../scene/scene-graph';
import type { Camera } from '../camera/camera';
import { mat4, vec3 } from '../utils/math';
import { aabbIntersectsAABB, createAABB } from '../utils/aabb';
import type { Mat4, Vec3 } from '../types';

/**
 * Unproject a screen-space point to a world-space ray.
 */
function unprojectRay(
  screenX: number,
  screenY: number,
  camera: Camera,
): { origin: Vec3; direction: Vec3 } | null {
  const invVP = mat4.create();
  const invResult = mat4.invert(invVP, camera.viewProjectionMatrix);
  if (!invResult) return null;

  const width = camera.aspect * camera.screenHeight;
  const height = camera.screenHeight;

  // Normalised device coordinates
  const ndcX = (2 * screenX / width) - 1;
  const ndcY = 1 - (2 * screenY / height);

  // Near plane point in world space
  const nearPoint = vec3.create();
  unprojectPoint(nearPoint, ndcX, ndcY, -1, invVP);

  // Far plane point in world space
  const farPoint = vec3.create();
  unprojectPoint(farPoint, ndcX, ndcY, 1, invVP);

  // Direction
  const direction = vec3.create();
  vec3.sub(direction, farPoint, nearPoint);
  vec3.normalize(direction, direction);

  return { origin: nearPoint, direction };
}

function unprojectPoint(out: Vec3, x: number, y: number, z: number, invVP: Mat4): void {
  const w = invVP[3] * x + invVP[7] * y + invVP[11] * z + invVP[15];
  const invW = Math.abs(w) > 1e-6 ? 1 / w : 1;
  out[0] = (invVP[0] * x + invVP[4] * y + invVP[8] * z + invVP[12]) * invW;
  out[1] = (invVP[1] * x + invVP[5] * y + invVP[9] * z + invVP[13]) * invW;
  out[2] = (invVP[2] * x + invVP[6] * y + invVP[10] * z + invVP[14]) * invW;
}

/**
 * Compute the perpendicular distance from a point to a ray.
 */
function pointToRayDistance(
  point: Vec3,
  rayOrigin: Vec3,
  rayDir: Vec3,
): number {
  const dx = point[0] - rayOrigin[0];
  const dy = point[1] - rayOrigin[1];
  const dz = point[2] - rayOrigin[2];

  // Project onto ray direction
  const t = dx * rayDir[0] + dy * rayDir[1] + dz * rayDir[2];
  if (t < 0) {
    // Behind ray origin
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  // Closest point on ray
  const cx = rayOrigin[0] + t * rayDir[0] - point[0];
  const cy = rayOrigin[1] + t * rayDir[1] - point[1];
  const cz = rayOrigin[2] + t * rayDir[2] - point[2];

  return Math.sqrt(cx * cx + cy * cy + cz * cz);
}

/**
 * Test whether a ray intersects an AABB (slab method).
 */
function rayIntersectsAABB(
  origin: Vec3,
  dirInv: Vec3,
  bboxMin: Vec3,
  bboxMax: Vec3,
): boolean {
  let tmin = -Infinity;
  let tmax = Infinity;

  for (let i = 0; i < 3; i++) {
    const t1 = (bboxMin[i] - origin[i]) * dirInv[i];
    const t2 = (bboxMax[i] - origin[i]) * dirInv[i];
    const tNear = Math.min(t1, t2);
    const tFar = Math.max(t1, t2);
    tmin = Math.max(tmin, tNear);
    tmax = Math.min(tmax, tFar);
  }

  return tmax >= Math.max(tmin, 0);
}

/**
 * Perform CPU ray-cast picking.
 */
export function pickCpu(
  request: PickRequest,
  visibleSet: VisibleSet,
  sceneGraph: SceneGraph,
  camera: Camera,
): PickResult {
  const noHit: PickResult = { hit: false };
  const ray = unprojectRay(request.screenX, request.screenY, camera);
  if (!ray) return noHit;

  const { origin, direction } = ray;

  // Precompute inverse direction for slab test
  const dirInv = vec3.fromValues(
    Math.abs(direction[0]) > 1e-10 ? 1 / direction[0] : 1e10,
    Math.abs(direction[1]) > 1e-10 ? 1 / direction[1] : 1e10,
    Math.abs(direction[2]) > 1e-10 ? 1 / direction[2] : 1e10,
  );

  // Tolerance: use the pick radius scaled by approximate world-to-screen ratio
  const distance = vec3.distance(camera.position, camera.target);
  const tolerance = request.radius * distance / camera.screenHeight;

  let bestDistance = Infinity;
  let bestNodeKey: string | undefined;
  let bestPointIndex = -1;
  const pointPos = vec3.create();

  for (const node of visibleSet.nodes) {
    const graphNode = sceneGraph.getNode(node.key);
    if (!graphNode || !graphNode.chunkData) continue;

    // Quick AABB test
    if (!rayIntersectsAABB(origin, dirInv, node.boundingBox.min, node.boundingBox.max)) {
      continue;
    }

    const chunk = graphNode.chunkData;
    for (let i = 0; i < chunk.pointCount; i++) {
      pointPos[0] = chunk.position[i * 3];
      pointPos[1] = chunk.position[i * 3 + 1];
      pointPos[2] = chunk.position[i * 3 + 2];

      const dist = pointToRayDistance(pointPos, origin, direction);
      if (dist < tolerance && dist < bestDistance) {
        bestDistance = dist;
        bestNodeKey = node.key;
        bestPointIndex = i;
      }
    }
  }

  if (bestPointIndex < 0 || !bestNodeKey) {
    return noHit;
  }

  const hitNode = sceneGraph.getNode(bestNodeKey);
  if (!hitNode || !hitNode.chunkData) return noHit;

  const chunk = hitNode.chunkData;
  const px = chunk.position[bestPointIndex * 3];
  const py = chunk.position[bestPointIndex * 3 + 1];
  const pz = chunk.position[bestPointIndex * 3 + 2];

  let color: readonly [number, number, number] | undefined;
  if (chunk.color) {
    color = [
      chunk.color[bestPointIndex * 3] / 255,
      chunk.color[bestPointIndex * 3 + 1] / 255,
      chunk.color[bestPointIndex * 3 + 2] / 255,
    ];
  }

  let intensity: number | undefined;
  if (chunk.intensity) {
    intensity = chunk.intensity[bestPointIndex];
  }

  let classification: number | undefined;
  if (chunk.classification) {
    classification = chunk.classification[bestPointIndex];
  }

  const camDist = vec3.distance(camera.position, vec3.fromValues(px, py, pz));

  return {
    hit: true,
    position: [px, py, pz],
    color,
    intensity,
    classification,
    nodeKey: bestNodeKey,
    pointIndex: bestPointIndex,
    distance: camDist,
  };
}
