/**
 * Immutable per-frame render state assembled from camera, config, and clip state.
 */

import {
  type Mat4,
  type Vec3,
  type Vec4,
  ColorMode,
  PointShape,
  MAX_CLIP_PLANES,
} from '../types';
import type { Camera } from '../camera/camera';
import type { EngineConfig } from '../engine-config';
import type { ClipManager } from '../clipping/clip-state';
import { vec3 as v3, vec4 as v4 } from '../utils/math';

export interface RenderState {
  readonly viewProjectionMatrix: Mat4;
  readonly viewMatrix: Mat4;
  readonly projectionMatrix: Mat4;
  readonly cameraPosition: Vec3;
  readonly screenHeight: number;
  readonly pointSize: number;
  readonly pointSizeAttenuation: boolean;
  readonly pointShape: PointShape;
  readonly colorMode: ColorMode;
  readonly fixedColor: Vec3;
  readonly elevationRange: [number, number];
  readonly elevationAxis: number;  // 0=Y, 1=Z
  readonly clearColor: Vec4;
  readonly clipPlaneCount: number;
  readonly clipPlanes: Float32Array;
  readonly clipBoxEnabled: boolean;
  readonly clipBoxMin: Vec3;
  readonly clipBoxMax: Vec3;
  readonly clipBoxMode: number;
  readonly fovY: number;
  readonly spacing: number;
  readonly edlEnabled: boolean;
  readonly edlStrength: number;
  readonly edlRadius: number;
  readonly near: number;
  readonly far: number;
}

/**
 * Build an immutable RenderState for this frame.
 */
export function buildRenderState(
  camera: Camera,
  config: EngineConfig,
  clipManager: ClipManager,
  autoElevationRange: [number, number] | null,
  spacing: number,
  elevationAxis: number,
): RenderState {
  const elev: [number, number] = config.elevationRange
    ? [config.elevationRange[0], config.elevationRange[1]]
    : autoElevationRange ?? [0, 100];

  return {
    viewProjectionMatrix: new Float32Array(camera.viewProjectionMatrix),
    viewMatrix: new Float32Array(camera.viewMatrix),
    projectionMatrix: new Float32Array(camera.projectionMatrix),
    cameraPosition: v3.fromValues(
      camera.position[0],
      camera.position[1],
      camera.position[2],
    ),
    screenHeight: camera.screenHeight,
    pointSize: config.pointSize,
    pointSizeAttenuation: config.pointSizeAttenuation,
    pointShape: config.pointShape,
    colorMode: config.colorMode,
    fixedColor: v3.fromValues(
      config.fixedColor[0],
      config.fixedColor[1],
      config.fixedColor[2],
    ),
    elevationRange: elev,
    elevationAxis,
    clearColor: v4.fromValues(
      config.clearColor[0],
      config.clearColor[1],
      config.clearColor[2],
      config.clearColor[3],
    ),
    clipPlaneCount: clipManager.getClipPlaneCount(),
    clipPlanes: clipManager.getClipPlanesArray(),
    clipBoxEnabled: clipManager.isClipBoxEnabled(),
    clipBoxMin: clipManager.getClipBoxMin(),
    clipBoxMax: clipManager.getClipBoxMax(),
    clipBoxMode: clipManager.getClipBoxMode(),
    fovY: camera.fovY,
    spacing: spacing > 0 ? spacing : config.spacing,
    edlEnabled: config.edlEnabled,
    edlStrength: config.edlStrength,
    edlRadius: config.edlRadius,
    near: camera.near,
    far: camera.far,
  };
}
