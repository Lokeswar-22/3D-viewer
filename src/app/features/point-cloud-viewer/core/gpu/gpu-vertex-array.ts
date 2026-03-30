/**
 * WebGL2 Vertex Array Object (VAO) wrapper.
 */

import type { IDisposable } from '../utils/disposable';
import type { GpuBuffer } from './gpu-buffer';

export interface VertexAttributeConfig {
  buffer: GpuBuffer;
  index: number;
  size: number;
  type: number;
  normalized: boolean;
  stride: number;
  offset: number;
}

export class GpuVertexArray implements IDisposable {
  readonly vao: WebGLVertexArrayObject;
  readonly pointCount: number;
  private readonly _gl: WebGL2RenderingContext;

  constructor(
    gl: WebGL2RenderingContext,
    attributes: VertexAttributeConfig[],
    pointCount: number,
  ) {
    this._gl = gl;
    this.pointCount = pointCount;

    const vao = gl.createVertexArray();
    if (!vao) {
      throw new Error('Failed to create WebGL vertex array object');
    }
    this.vao = vao;

    gl.bindVertexArray(this.vao);

    for (const attr of attributes) {
      gl.bindBuffer(attr.buffer.target, attr.buffer.glBuffer);
      gl.enableVertexAttribArray(attr.index);

      // Use integer attribute for integer types, float for the rest
      if (
        attr.type === gl.INT ||
        attr.type === gl.UNSIGNED_INT ||
        attr.type === gl.SHORT ||
        attr.type === gl.UNSIGNED_SHORT ||
        attr.type === gl.BYTE ||
        attr.type === gl.UNSIGNED_BYTE
      ) {
        if (attr.normalized) {
          // Normalised integer -> float conversion
          gl.vertexAttribPointer(
            attr.index,
            attr.size,
            attr.type,
            true,
            attr.stride,
            attr.offset,
          );
        } else {
          gl.vertexAttribPointer(
            attr.index,
            attr.size,
            attr.type,
            false,
            attr.stride,
            attr.offset,
          );
        }
      } else {
        gl.vertexAttribPointer(
          attr.index,
          attr.size,
          attr.type,
          attr.normalized,
          attr.stride,
          attr.offset,
        );
      }
    }

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  bind(): void {
    this._gl.bindVertexArray(this.vao);
  }

  unbind(): void {
    this._gl.bindVertexArray(null);
  }

  dispose(): void {
    this._gl.deleteVertexArray(this.vao);
  }
}
