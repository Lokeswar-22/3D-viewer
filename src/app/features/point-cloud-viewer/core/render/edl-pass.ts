/**
 * Eye-Dome Lighting (EDL) render pass.
 *
 * Uses an offscreen FBO with a single color attachment (RGBA8) and a
 * depth TEXTURE (DEPTH_COMPONENT32F) that can be sampled in the EDL shader.
 * This avoids MRT so alpha blending works correctly on the color output.
 */

import type { IDisposable } from '../utils/disposable';
import { ShaderProgram } from './shader-program';
import { EDL_VERT_SOURCE } from '../../shaders/edl.vert';
import { EDL_FRAG_SOURCE } from '../../shaders/edl.frag';

export class EdlPass implements IDisposable {
  private _gl: WebGL2RenderingContext | null = null;
  private _program: ShaderProgram | null = null;

  // Offscreen FBO for point rendering
  private _fbo: WebGLFramebuffer | null = null;
  private _colorTexture: WebGLTexture | null = null;       // RGBA8
  private _depthTexture: WebGLTexture | null = null;        // DEPTH_COMPONENT32F (sampleable)

  // Empty VAO for fullscreen triangle
  private _emptyVAO: WebGLVertexArrayObject | null = null;

  private _width = 0;
  private _height = 0;

  init(gl: WebGL2RenderingContext): void {
    this._gl = gl;

    // Required for float depth textures
    gl.getExtension('EXT_color_buffer_float');

    this._program = new ShaderProgram(gl, EDL_VERT_SOURCE, EDL_FRAG_SOURCE);
    this._emptyVAO = gl.createVertexArray();
  }

  resize(width: number, height: number): void {
    const gl = this._gl;
    if (!gl || (width === this._width && height === this._height)) return;

    this._width = width;
    this._height = height;

    // Cleanup old
    if (this._fbo) gl.deleteFramebuffer(this._fbo);
    if (this._colorTexture) gl.deleteTexture(this._colorTexture);
    if (this._depthTexture) gl.deleteTexture(this._depthTexture);

    // ── Color texture (RGBA8) ──────────────────────────────────────────────
    this._colorTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this._colorTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // ── Depth texture (DEPTH_COMPONENT24 — sampleable in shader, wide GPU support) ─
    this._depthTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this._depthTexture);
    gl.texImage2D(
      gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24,
      width, height, 0,
      gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // ── FBO ────────────────────────────────────────────────────────────────
    this._fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this._colorTexture, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this._depthTexture, 0);

    // Single color output — no drawBuffers needed
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      throw new Error(`EdlPass: FBO not complete (status=${status}). EDL unavailable on this GPU.`);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /**
   * Bind the offscreen FBO. Points will render here with correct depth testing.
   * Alpha blending only affects the single color attachment — depth is hardware-managed.
   */
  bindPointFBO(clearColor: readonly [number, number, number, number]): void {
    const gl = this._gl;
    if (!gl || !this._fbo) return;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this._fbo);
    gl.viewport(0, 0, this._width, this._height);

    // Clear with alpha=0 so the EDL shader can detect empty pixels
    gl.clearColor(clearColor[0], clearColor[1], clearColor[2], 0.0);
    gl.clearDepth(1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  unbindPointFBO(): void {
    const gl = this._gl;
    if (!gl) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * Run EDL post-process: read color + depth textures, output to screen.
   */
  apply(
    edlStrength: number,
    edlRadius: number,
    edlEnabled: boolean,
    clearColor: readonly [number, number, number, number],
    near: number,
    far: number,
  ): void {
    const gl = this._gl;
    if (!gl || !this._program || !this._colorTexture || !this._depthTexture || !this._emptyVAO) {
      return;
    }

    // Render to screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this._width, this._height);

    // Clear screen with background color
    gl.clearColor(clearColor[0], clearColor[1], clearColor[2], clearColor[3]);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);

    const prog = this._program;
    prog.use();

    // Bind textures
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._colorTexture);
    prog.setUniform1i('u_colorTexture', 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this._depthTexture);
    prog.setUniform1i('u_depthTexture', 1);

    // Uniforms
    prog.setUniform2f('u_screenSize', this._width, this._height);
    prog.setUniform1f('u_edlStrength', edlStrength);
    prog.setUniform1f('u_edlRadius', edlRadius);
    prog.setUniform1f('u_edlEnabled', edlEnabled ? 1.0 : 0.0);
    prog.setUniform1f('u_near', near);
    prog.setUniform1f('u_far', far);

    // Draw fullscreen triangle
    gl.bindVertexArray(this._emptyVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);

    // Restore state
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  dispose(): void {
    const gl = this._gl;
    if (gl) {
      this._program?.dispose();
      if (this._fbo) gl.deleteFramebuffer(this._fbo);
      if (this._colorTexture) gl.deleteTexture(this._colorTexture);
      if (this._depthTexture) gl.deleteTexture(this._depthTexture);
      if (this._emptyVAO) gl.deleteVertexArray(this._emptyVAO);
    }
    this._program = null;
    this._fbo = null;
    this._colorTexture = null;
    this._depthTexture = null;
    this._emptyVAO = null;
    this._gl = null;
  }
}
