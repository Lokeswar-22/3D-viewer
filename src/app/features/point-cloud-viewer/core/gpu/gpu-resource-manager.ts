/**
 * Central GPU resource manager.
 *
 * Creates and destroys VBOs and VAOs for octree nodes, and tracks memory usage.
 */

import type { IDisposable } from '../utils/disposable';
import type { OctreeNode, NodeGpuState } from '../scene/octree-node';
import { GpuBuffer } from './gpu-buffer';
import { GpuVertexArray, type VertexAttributeConfig } from './gpu-vertex-array';
import { MemoryTracker } from './memory-tracker';

export class GpuResourceManager implements IDisposable {
  readonly memoryTracker: MemoryTracker;

  private readonly _allocatedNodes = new Map<string, { buffers: GpuBuffer[]; vao: GpuVertexArray }>();

  constructor(gpuMemoryBudgetMb: number) {
    this.memoryTracker = new MemoryTracker(gpuMemoryBudgetMb);
  }

  /**
   * Create GPU buffers and a VAO for a node's ChunkData.
   * Returns the NodeGpuState to be stored on the node.
   */
  createNodeBuffers(gl: WebGL2RenderingContext, node: OctreeNode): NodeGpuState {
    const chunk = node.chunkData;
    if (!chunk) {
      throw new Error(`Node ${node.key} has no ChunkData`);
    }

    const buffers: GpuBuffer[] = [];
    const attrs: VertexAttributeConfig[] = [];
    let totalBytes = 0;

    // Position buffer (vec3, float32, location 0)
    const posBuf = new GpuBuffer(gl, gl.ARRAY_BUFFER, gl.STATIC_DRAW);
    posBuf.upload(chunk.position);
    buffers.push(posBuf);
    totalBytes += posBuf.byteLength;
    attrs.push({
      buffer: posBuf,
      index: 0,
      size: 3,
      type: gl.FLOAT,
      normalized: false,
      stride: 0,
      offset: 0,
    });

    // Colour buffer (vec3, uint8 normalised, location 1)
    let colorBuf: GpuBuffer | null = null;
    if (chunk.color) {
      colorBuf = new GpuBuffer(gl, gl.ARRAY_BUFFER, gl.STATIC_DRAW);
      colorBuf.upload(chunk.color);
      buffers.push(colorBuf);
      totalBytes += colorBuf.byteLength;
      attrs.push({
        buffer: colorBuf,
        index: 1,
        size: 3,
        type: gl.UNSIGNED_BYTE,
        normalized: true,
        stride: 0,
        offset: 0,
      });
    }

    // Intensity buffer (uint16 normalised, location 2)
    // Upload raw Uint16Array; the GPU normalises uint16 to [0,1] automatically.
    let intensityBuf: GpuBuffer | null = null;
    if (chunk.intensity) {
      intensityBuf = new GpuBuffer(gl, gl.ARRAY_BUFFER, gl.STATIC_DRAW);
      intensityBuf.upload(chunk.intensity);
      buffers.push(intensityBuf);
      totalBytes += intensityBuf.byteLength;
      attrs.push({
        buffer: intensityBuf,
        index: 2,
        size: 1,
        type: gl.UNSIGNED_SHORT,
        normalized: true,
        stride: 0,
        offset: 0,
      });
    }

    // Classification buffer (uint8 normalised, location 3)
    // Upload raw Uint8Array; the GPU normalises uint8 to [0,1] automatically.
    // The shader multiplies by 255.0 to recover the original class ID.
    let classificationBuf: GpuBuffer | null = null;
    if (chunk.classification) {
      classificationBuf = new GpuBuffer(gl, gl.ARRAY_BUFFER, gl.STATIC_DRAW);
      classificationBuf.upload(chunk.classification);
      buffers.push(classificationBuf);
      totalBytes += classificationBuf.byteLength;
      attrs.push({
        buffer: classificationBuf,
        index: 3,
        size: 1,
        type: gl.UNSIGNED_BYTE,
        normalized: true,
        stride: 0,
        offset: 0,
      });
    }

    // VAO
    const vao = new GpuVertexArray(gl, attrs, chunk.pointCount);

    this.memoryTracker.add(totalBytes);
    this._allocatedNodes.set(node.key, { buffers, vao });

    return {
      positionBuffer: posBuf,
      colorBuffer: colorBuf,
      intensityBuffer: intensityBuf,
      classificationBuffer: classificationBuf,
      vao: vao.vao,
      gpuByteSize: totalBytes,
    };
  }

  /**
   * Release all GPU resources associated with a node.
   */
  releaseNodeBuffers(gl: WebGL2RenderingContext, node: OctreeNode): void {
    const entry = this._allocatedNodes.get(node.key);
    if (!entry) return;

    const gpuState = node.gpuState;
    if (gpuState) {
      this.memoryTracker.remove(gpuState.gpuByteSize);
    }

    for (const buf of entry.buffers) {
      buf.dispose();
    }
    entry.vao.dispose();

    this._allocatedNodes.delete(node.key);
    node.gpuState = null;
  }

  /**
   * Release all tracked GPU resources.
   */
  dispose(): void {
    for (const [, entry] of this._allocatedNodes) {
      for (const buf of entry.buffers) {
        buf.dispose();
      }
      entry.vao.dispose();
    }
    this._allocatedNodes.clear();
    this.memoryTracker.allocatedBytes = 0;
  }
}
