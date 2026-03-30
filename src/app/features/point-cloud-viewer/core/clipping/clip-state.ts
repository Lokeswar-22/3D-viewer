/**
 * ClipManager aggregates clip planes and clip box, and packs them into
 * shader-ready uniforms.
 */

import type { Vec3 } from '../types';
import { MAX_CLIP_PLANES } from '../types';
import { vec3 } from '../utils/math';
import type { ClipPlaneState } from './clip-plane';
import type { ClipBoxState } from './clip-box';

export class ClipManager {
  planes: ClipPlaneState[] = [];
  box: ClipBoxState | null = null;

  /**
   * Add a clip plane. Max 6 planes.
   */
  addPlane(plane: ClipPlaneState): void {
    if (this.planes.length < MAX_CLIP_PLANES) {
      this.planes.push(plane);
    }
  }

  /**
   * Remove a clip plane by index.
   */
  removePlane(index: number): void {
    if (index >= 0 && index < this.planes.length) {
      this.planes.splice(index, 1);
    }
  }

  /**
   * Set (or clear) the clip box.
   */
  setBox(box: ClipBoxState | null): void {
    this.box = box;
  }

  /**
   * Reset all clipping state.
   */
  resetAll(): void {
    this.planes.length = 0;
    this.box = null;
  }

  /**
   * Number of enabled clip planes.
   */
  getClipPlaneCount(): number {
    let count = 0;
    for (const p of this.planes) {
      if (p.enabled) count++;
    }
    return count;
  }

  /**
   * Pack enabled clip planes into a Float32Array of vec4s (nx, ny, nz, d).
   */
  getClipPlanesArray(): Float32Array {
    const arr = new Float32Array(MAX_CLIP_PLANES * 4);
    let offset = 0;
    for (const p of this.planes) {
      if (p.enabled) {
        arr[offset] = p.normal[0];
        arr[offset + 1] = p.normal[1];
        arr[offset + 2] = p.normal[2];
        arr[offset + 3] = p.distance;
        offset += 4;
      }
    }
    return arr;
  }

  /**
   * Whether the clip box is enabled.
   */
  isClipBoxEnabled(): boolean {
    return this.box !== null && this.box.enabled;
  }

  /**
   * Get the clip box minimum corner (or zero if no box).
   */
  getClipBoxMin(): Vec3 {
    if (this.box) {
      return vec3.fromValues(this.box.min[0], this.box.min[1], this.box.min[2]);
    }
    return vec3.create();
  }

  /**
   * Get the clip box maximum corner (or zero if no box).
   */
  getClipBoxMax(): Vec3 {
    if (this.box) {
      return vec3.fromValues(this.box.max[0], this.box.max[1], this.box.max[2]);
    }
    return vec3.create();
  }

  /**
   * Get clip box mode as an integer for the shader.
   * 0 = keep inside, 1 = keep outside.
   */
  getClipBoxMode(): number {
    if (this.box) {
      return this.box.mode === 'inside' ? 0 : 1;
    }
    return 0;
  }
}
