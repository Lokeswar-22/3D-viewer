/**
 * Camera class for the point cloud engine.
 *
 * Computes view, projection, and combined view-projection matrices.
 */

import type { Mat4, Vec3 } from '../types';
import { mat4, vec3 } from '../utils/math';

export class Camera {
  /** World-space position of the camera. */
  readonly position: Vec3;

  /** The point the camera looks at. */
  readonly target: Vec3;

  /** World-space up vector. */
  readonly up: Vec3;

  /** Vertical field of view in radians. */
  fovY: number;

  /** Viewport aspect ratio (width / height). */
  aspect: number;

  /** Near clip distance. */
  near: number;

  /** Far clip distance. */
  far: number;

  /** Cached view matrix. */
  readonly viewMatrix: Mat4;

  /** Cached projection matrix. */
  readonly projectionMatrix: Mat4;

  /** Cached combined view-projection matrix. */
  readonly viewProjectionMatrix: Mat4;

  /** Viewport height in pixels (set externally, used for LOD). */
  private _screenHeight: number = 768;

  constructor() {
    this.position = vec3.fromValues(0, 0, 10);
    this.target = vec3.fromValues(0, 0, 0);
    this.up = vec3.fromValues(0, 1, 0);
    this.fovY = Math.PI / 4; // 45 degrees
    this.aspect = 16 / 9;
    this.near = 0.1;
    this.far = 10000;

    this.viewMatrix = mat4.create();
    this.projectionMatrix = mat4.create();
    this.viewProjectionMatrix = mat4.create();

    this.update();
  }

  /** Viewport height in pixels. */
  get screenHeight(): number {
    return this._screenHeight;
  }

  set screenHeight(value: number) {
    this._screenHeight = value;
  }

  /**
   * Recompute all matrices from the current position, target, up, and projection params.
   */
  update(): void {
    mat4.lookAt(this.viewMatrix, this.position, this.target, this.up);
    mat4.perspective(this.projectionMatrix, this.fovY, this.aspect, this.near, this.far);
    mat4.multiply(this.viewProjectionMatrix, this.projectionMatrix, this.viewMatrix);
  }

  /**
   * Get the normalized forward direction vector (target - position).
   */
  getForward(out?: Vec3): Vec3 {
    const result = out ?? vec3.create();
    vec3.sub(result, this.target, this.position);
    vec3.normalize(result, result);
    return result;
  }

  /**
   * Get the normalized right direction vector (forward x up).
   */
  getRight(out?: Vec3): Vec3 {
    const result = out ?? vec3.create();
    const forward = vec3.create();
    vec3.sub(forward, this.target, this.position);
    vec3.normalize(forward, forward);
    vec3.cross(result, forward, this.up);
    vec3.normalize(result, result);
    return result;
  }
}
