/**
 * Typed WebGL2 buffer wrapper.
 */

import type { IDisposable } from '../utils/disposable';

export class GpuBuffer implements IDisposable {
  readonly gl: WebGL2RenderingContext;
  readonly glBuffer: WebGLBuffer;
  readonly target: number;
  byteLength = 0;

  private readonly _usage: number;

  constructor(gl: WebGL2RenderingContext, target: number, usage: number) {
    this.gl = gl;
    this.target = target;
    this._usage = usage;

    const buf = gl.createBuffer();
    if (!buf) {
      throw new Error('Failed to create WebGL buffer');
    }
    this.glBuffer = buf;
  }

  /**
   * Upload data to the buffer. If byteOffset is provided, performs a sub-data update.
   */
  upload(data: ArrayBufferView, byteOffset?: number): void {
    const gl = this.gl;
    gl.bindBuffer(this.target, this.glBuffer);

    if (byteOffset !== undefined && byteOffset > 0) {
      gl.bufferSubData(this.target, byteOffset, data);
    } else {
      gl.bufferData(this.target, data, this._usage);
      this.byteLength = data.byteLength;
    }

    gl.bindBuffer(this.target, null);
  }

  dispose(): void {
    this.gl.deleteBuffer(this.glBuffer);
    this.byteLength = 0;
  }
}
