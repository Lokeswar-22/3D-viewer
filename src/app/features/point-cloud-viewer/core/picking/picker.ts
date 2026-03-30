/**
 * Picking orchestrator.
 *
 * Delegates to GPU-based picking (primary) or CPU ray-cast (fallback).
 */

import type { NodeKey } from '../types';
import type { VisibleSet } from '../scene/visible-set';
import type { WebGL2Pipeline } from '../render/webgl2-pipeline';
import type { SceneGraph } from '../scene/scene-graph';
import type { RenderState } from '../render/render-state';
import type { DrawBatch } from '../render/draw-batch';
import { pickGpu } from './gpu-picker';
import { pickCpu } from './cpu-picker';
import type { Camera } from '../camera/camera';

export interface PickRequest {
  readonly screenX: number;
  readonly screenY: number;
  readonly radius: number;
}

export interface PickResult {
  readonly hit: boolean;
  readonly position?: readonly [number, number, number];
  readonly color?: readonly [number, number, number];
  readonly intensity?: number;
  readonly classification?: number;
  readonly nodeKey?: NodeKey;
  readonly pointIndex?: number;
  readonly distance?: number;
}

/**
 * Perform a pick operation. Tries GPU picking first, falls back to CPU.
 */
export async function pick(
  request: PickRequest,
  visibleSet: VisibleSet,
  pipeline: WebGL2Pipeline,
  sceneGraph: SceneGraph,
  renderState: RenderState,
  drawBatch: DrawBatch,
  camera: Camera,
): Promise<PickResult> {
  // Try GPU picking first
  const gpuResult = await pickGpu(
    request,
    visibleSet,
    pipeline,
    sceneGraph,
    renderState,
    drawBatch,
  );

  if (gpuResult.hit) {
    return gpuResult;
  }

  // Fallback to CPU ray-cast
  return pickCpu(request, visibleSet, sceneGraph, camera);
}
