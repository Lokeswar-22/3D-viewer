/**
 * GPU-based picking.
 *
 * Renders the visible set to the offscreen pick FBO using the pick shader,
 * then reads back the RGBA value at the click position to decode
 * nodeIndex and vertexIndex.
 */

import type { PickRequest, PickResult } from './picker';
import type { VisibleSet } from '../scene/visible-set';
import type { WebGL2Pipeline } from '../render/webgl2-pipeline';
import type { SceneGraph } from '../scene/scene-graph';
import type { RenderState } from '../render/render-state';
import type { DrawBatch } from '../render/draw-batch';

/**
 * Perform GPU-based picking.
 */
export async function pickGpu(
  request: PickRequest,
  visibleSet: VisibleSet,
  pipeline: WebGL2Pipeline,
  sceneGraph: SceneGraph,
  renderState: RenderState,
  drawBatch: DrawBatch,
): Promise<PickResult> {
  const noHit: PickResult = { hit: false };

  if (!pipeline.gl || pipeline.isContextLost) {
    return noHit;
  }

  const gl = pipeline.gl;
  const canvasWidth = gl.drawingBufferWidth;
  const canvasHeight = gl.drawingBufferHeight;

  try {
    const pixel = await pipeline.drawPickPass(
      drawBatch,
      renderState,
      Math.round(request.screenX),
      Math.round(request.screenY),
      canvasWidth,
      canvasHeight,
    );

    // Decode RGBA into nodeIndex and pointIndex
    // R,G = nodeIndex (high, low), B,A = vertexId (high, low)
    const nodeIndex = (pixel[0] << 8) | pixel[1];
    const pointIndex = (pixel[2] << 8) | pixel[3];

    // Zero RGBA = background (no hit)
    if (pixel[0] === 0 && pixel[1] === 0 && pixel[2] === 0 && pixel[3] === 0) {
      return noHit;
    }

    // Resolve the hit to actual point data
    const nodes = visibleSet.nodes;
    if (nodeIndex >= nodes.length) {
      return noHit;
    }

    const hitNode = nodes[nodeIndex];
    const nodeInGraph = sceneGraph.getNode(hitNode.key);
    if (!nodeInGraph || !nodeInGraph.chunkData) {
      return noHit;
    }

    const chunk = nodeInGraph.chunkData;
    if (pointIndex >= chunk.pointCount) {
      return noHit;
    }

    const px = chunk.position[pointIndex * 3];
    const py = chunk.position[pointIndex * 3 + 1];
    const pz = chunk.position[pointIndex * 3 + 2];

    let color: readonly [number, number, number] | undefined;
    if (chunk.color) {
      color = [
        chunk.color[pointIndex * 3] / 255,
        chunk.color[pointIndex * 3 + 1] / 255,
        chunk.color[pointIndex * 3 + 2] / 255,
      ];
    }

    let intensity: number | undefined;
    if (chunk.intensity) {
      intensity = chunk.intensity[pointIndex];
    }

    let classification: number | undefined;
    if (chunk.classification) {
      classification = chunk.classification[pointIndex];
    }

    // Distance from camera to hit point
    const dx = px - renderState.cameraPosition[0];
    const dy = py - renderState.cameraPosition[1];
    const dz = pz - renderState.cameraPosition[2];
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);

    return {
      hit: true,
      position: [px, py, pz],
      color,
      intensity,
      classification,
      nodeKey: hitNode.key,
      pointIndex,
      distance,
    };
  } catch {
    return noHit;
  }
}
