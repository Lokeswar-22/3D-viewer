/**
 * WebGL2 rendering backend.
 *
 * When EDL is enabled: renders points to an offscreen FBO, then applies EDL
 * post-processing to the screen.
 * When EDL is disabled: renders points DIRECTLY to the default framebuffer —
 * no offscreen pass, no FBO, just straight to screen. This guarantees correct
 * rendering even if the GPU doesn't support depth textures.
 */

import type { IDisposable } from '../utils/disposable';
import type { EngineConfig } from '../engine-config';
import type { RenderState } from './render-state';
import type { DrawBatch } from './draw-batch';
import { ShaderProgram } from './shader-program';
import { EdlPass } from './edl-pass';
import { POINT_VERT_SOURCE } from '../../shaders/point.vert';
import { POINT_FRAG_SOURCE } from '../../shaders/point.frag';
import { PICK_VERT_SOURCE } from '../../shaders/pick.vert';
import { PICK_FRAG_SOURCE } from '../../shaders/pick.frag';
import { mat4 } from '../utils/math';

export class WebGL2Pipeline implements IDisposable {
  private _gl: WebGL2RenderingContext | null = null;
  private _mainProgram: ShaderProgram | null = null;
  private _pickProgram: ShaderProgram | null = null;
  private _pickFBO: WebGLFramebuffer | null = null;
  private _pickColorTexture: WebGLTexture | null = null;
  private _pickDepthRB: WebGLRenderbuffer | null = null;
  private _pickWidth = 0;
  private _pickHeight = 0;
  private _contextLost = false;
  private _canvas: HTMLCanvasElement | null = null;
  private _identityMatrix: Float32Array;
  private _width = 0;
  private _height = 0;

  private _edlPass: EdlPass | null = null;
  private _edlAvailable = false;

  private _currentState: RenderState | null = null;
  private _usingEdlFBO = false; // tracks whether this frame uses the FBO

  private readonly _onContextLost: (e: Event) => void;
  private readonly _onContextRestored: (e: Event) => void;

  constructor() {
    this._identityMatrix = new Float32Array(16);
    mat4.identity(this._identityMatrix);

    this._onContextLost = (e: Event) => {
      e.preventDefault();
      this._contextLost = true;
    };
    this._onContextRestored = () => {
      this._contextLost = false;
      if (this._canvas && this._gl) {
        this._initShaders();
        this._initEdl();
      }
    };
  }

  get gl(): WebGL2RenderingContext | null {
    return this._contextLost ? null : this._gl;
  }

  get isContextLost(): boolean {
    return this._contextLost;
  }

  init(canvas: HTMLCanvasElement, _config: EngineConfig): void {
    this._canvas = canvas;
    canvas.addEventListener('webglcontextlost', this._onContextLost);
    canvas.addEventListener('webglcontextrestored', this._onContextRestored);

    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: true,
      stencil: false,
      preserveDrawingBuffer: false,
    });

    if (!gl) {
      throw new Error('WebGL2 is not supported by this browser/device');
    }

    this._gl = gl;
    this._width = canvas.width || 1;
    this._height = canvas.height || 1;

    this._initShaders();
    this._initPickFBO(gl, this._width, this._height);
    this._initEdl();

    // Global GL state
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);
  }

  resize(width: number, height: number, _dpr: number): void {
    const gl = this._gl;
    if (!gl || this._contextLost) return;
    this._width = width;
    this._height = height;
    gl.viewport(0, 0, width, height);
    this._resizePickFBO(gl, width, height);
    this._edlPass?.resize(width, height);
  }

  /**
   * Begin frame. If EDL is enabled AND the EDL pass is available, render to
   * offscreen FBO. Otherwise render directly to the default framebuffer.
   */
  beginFrame(state: RenderState): void {
    const gl = this._gl;
    if (!gl || this._contextLost || !this._mainProgram) return;

    this._currentState = state;

    // Decide whether to use EDL offscreen FBO this frame
    this._usingEdlFBO = state.edlEnabled && this._edlAvailable && this._edlPass !== null;

    if (this._usingEdlFBO) {
      this._edlPass!.bindPointFBO([
        state.clearColor[0],
        state.clearColor[1],
        state.clearColor[2],
        state.clearColor[3],
      ]);
    } else {
      // Render directly to screen — simple, reliable
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this._width, this._height);
      gl.clearColor(
        state.clearColor[0],
        state.clearColor[1],
        state.clearColor[2],
        state.clearColor[3],
      );
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    }

    const prog = this._mainProgram;
    prog.use();

    // Global uniforms
    prog.setUniformMatrix4fv('u_viewProjection', state.viewProjectionMatrix);
    prog.setUniformMatrix4fv('u_viewMatrix', state.viewMatrix);
    prog.setUniform1f('u_pointSize', state.pointSize);
    prog.setUniform1f('u_screenHeight', state.screenHeight);
    prog.setUniform1f('u_fovY', state.fovY);
    prog.setUniform1f('u_spacing', state.spacing);
    prog.setUniform1i('u_pointSizeAttenuation', state.pointSizeAttenuation ? 1 : 0);
    prog.setUniform1i('u_colorMode', state.colorMode as number);
    prog.setUniform3fv('u_fixedColor', state.fixedColor);
    prog.setUniform2f('u_elevationRange', state.elevationRange[0], state.elevationRange[1]);
    prog.setUniform1i('u_elevationAxis', state.elevationAxis);
    prog.setUniform1i('u_pointShape', state.pointShape as number);

    // Clip planes
    prog.setUniform1i('u_clipPlaneCount', state.clipPlaneCount);
    if (state.clipPlaneCount > 0) {
      for (let i = 0; i < state.clipPlaneCount; i++) {
        const loc = prog.getUniformLocation(`u_clipPlanes[${i}]`);
        if (loc !== null) {
          gl.uniform4f(
            loc,
            state.clipPlanes[i * 4],
            state.clipPlanes[i * 4 + 1],
            state.clipPlanes[i * 4 + 2],
            state.clipPlanes[i * 4 + 3],
          );
        }
      }
    }

    // Clip box
    prog.setUniform1i('u_clipBoxEnabled', state.clipBoxEnabled ? 1 : 0);
    if (state.clipBoxEnabled) {
      prog.setUniform3fv('u_clipBoxMin', state.clipBoxMin);
      prog.setUniform3fv('u_clipBoxMax', state.clipBoxMax);
      prog.setUniform1i('u_clipBoxMode', state.clipBoxMode);
    }
  }

  drawBatch(batch: DrawBatch): void {
    const gl = this._gl;
    if (!gl || this._contextLost || !this._mainProgram) return;

    const prog = this._mainProgram;
    for (let i = 0; i < batch.commands.length; i++) {
      const cmd = batch.commands[i];
      prog.setUniformMatrix4fv('u_modelMatrix', cmd.modelMatrix);
      gl.bindVertexArray(cmd.vao);
      gl.drawArrays(gl.POINTS, 0, cmd.pointCount);
    }
    gl.bindVertexArray(null);
  }

  /**
   * End frame. If using EDL FBO, run the EDL post-process to the screen.
   * If rendering directly to screen, this is a no-op.
   */
  endFrame(): void {
    if (!this._usingEdlFBO || !this._edlPass || !this._currentState) {
      this._currentState = null;
      return;
    }

    const state = this._currentState;

    this._edlPass.unbindPointFBO();
    this._edlPass.apply(
      state.edlStrength,
      state.edlRadius,
      state.edlEnabled,
      [state.clearColor[0], state.clearColor[1], state.clearColor[2], state.clearColor[3]],
      state.near,
      state.far,
    );

    // Restore viewport (EDL apply sets its own)
    const gl = this._gl;
    if (gl) {
      gl.viewport(0, 0, this._width, this._height);
    }

    this._currentState = null;
  }

  // ─── Pick pass ────────────────────────────────────────────────────────────

  async drawPickPass(
    batch: DrawBatch,
    state: RenderState,
    x: number,
    y: number,
    _width: number,
    _height: number,
  ): Promise<Uint8Array> {
    const gl = this._gl;
    if (!gl || this._contextLost || !this._pickProgram || !this._pickFBO) {
      return new Uint8Array(4);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, this._pickFBO);
    gl.viewport(0, 0, this._pickWidth, this._pickHeight);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const prog = this._pickProgram;
    prog.use();
    prog.setUniformMatrix4fv('u_viewProjection', state.viewProjectionMatrix);
    prog.setUniformMatrix4fv('u_viewMatrix', state.viewMatrix);
    prog.setUniform1f('u_pointSize', state.pointSize);
    prog.setUniform1f('u_screenHeight', state.screenHeight);
    prog.setUniform1f('u_fovY', state.fovY);
    prog.setUniform1f('u_spacing', state.spacing);
    prog.setUniform1i('u_pointSizeAttenuation', state.pointSizeAttenuation ? 1 : 0);
    prog.setUniform1i('u_pointShape', state.pointShape as number);

    for (let i = 0; i < batch.commands.length; i++) {
      const cmd = batch.commands[i];
      prog.setUniformMatrix4fv('u_modelMatrix', cmd.modelMatrix);
      prog.setUniform1i('u_nodeIndex', cmd.nodeIndex);
      gl.bindVertexArray(cmd.vao);
      gl.drawArrays(gl.POINTS, 0, cmd.pointCount);
    }
    gl.bindVertexArray(null);

    const result = await this._asyncReadPixel(gl, x, this._pickHeight - y - 1);

    gl.enable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this._width, this._height);

    return result;
  }

  readPickResult(x: number, y: number): Promise<Uint8Array> {
    const gl = this._gl;
    if (!gl || this._contextLost || !this._pickFBO) {
      return Promise.resolve(new Uint8Array(4));
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._pickFBO);
    const result = this._asyncReadPixel(gl, x, this._pickHeight - y - 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return result;
  }

  // ─── Disposal ─────────────────────────────────────────────────────────────

  dispose(): void {
    const gl = this._gl;
    if (gl) {
      this._mainProgram?.dispose();
      this._pickProgram?.dispose();
      if (this._pickFBO) gl.deleteFramebuffer(this._pickFBO);
      if (this._pickColorTexture) gl.deleteTexture(this._pickColorTexture);
      if (this._pickDepthRB) gl.deleteRenderbuffer(this._pickDepthRB);
    }
    this._mainProgram = null;
    this._pickProgram = null;
    this._pickFBO = null;
    this._pickColorTexture = null;
    this._pickDepthRB = null;

    this._edlPass?.dispose();
    this._edlPass = null;
    this._edlAvailable = false;

    if (this._canvas) {
      this._canvas.removeEventListener('webglcontextlost', this._onContextLost);
      this._canvas.removeEventListener('webglcontextrestored', this._onContextRestored);
      this._canvas = null;
    }
    this._gl = null;
    this._currentState = null;
  }

  // ─── Private helpers ──────────────────────────────────────────────────────

  private _initShaders(): void {
    const gl = this._gl;
    if (!gl) return;
    this._mainProgram?.dispose();
    this._pickProgram?.dispose();
    this._mainProgram = new ShaderProgram(gl, POINT_VERT_SOURCE, POINT_FRAG_SOURCE);
    this._pickProgram = new ShaderProgram(gl, PICK_VERT_SOURCE, PICK_FRAG_SOURCE);
  }

  private _initEdl(): void {
    const gl = this._gl;
    if (!gl) return;

    this._edlPass?.dispose();
    try {
      const edl = new EdlPass();
      edl.init(gl);
      edl.resize(this._width, this._height);
      this._edlPass = edl;
      this._edlAvailable = true;
    } catch {
      console.warn('EDL not available on this device — rendering without EDL.');
      this._edlPass = null;
      this._edlAvailable = false;
    }
  }

  private _initPickFBO(gl: WebGL2RenderingContext, width: number, height: number): void {
    this._pickWidth = width;
    this._pickHeight = height;

    this._pickColorTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this._pickColorTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this._pickDepthRB = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this._pickDepthRB);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);

    this._pickFBO = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._pickFBO);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this._pickColorTexture, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this._pickDepthRB);

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      console.warn('Pick FBO not complete:', status);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  }

  private _resizePickFBO(gl: WebGL2RenderingContext, width: number, height: number): void {
    if (width === this._pickWidth && height === this._pickHeight) return;
    this._pickWidth = width;
    this._pickHeight = height;

    if (this._pickColorTexture) {
      gl.bindTexture(gl.TEXTURE_2D, this._pickColorTexture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    if (this._pickDepthRB) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, this._pickDepthRB);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    }
  }

  private _asyncReadPixel(gl: WebGL2RenderingContext, x: number, y: number): Promise<Uint8Array> {
    const pixel = new Uint8Array(4);

    const pbo = gl.createBuffer();
    if (!pbo) {
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return Promise.resolve(pixel);
    }

    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, 4, gl.STREAM_READ);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);

    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixel);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteBuffer(pbo);
      return Promise.resolve(pixel);
    }

    gl.flush();

    return new Promise<Uint8Array>((resolve) => {
      const check = (): void => {
        const status = gl.clientWaitSync(sync, 0, 0);
        if (status === gl.CONDITION_SATISFIED || status === gl.ALREADY_SIGNALED) {
          gl.deleteSync(sync);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
          gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixel);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          gl.deleteBuffer(pbo);
          resolve(pixel);
        } else if (status === gl.WAIT_FAILED) {
          gl.deleteSync(sync);
          gl.deleteBuffer(pbo);
          resolve(pixel);
        } else {
          requestAnimationFrame(check);
        }
      };
      requestAnimationFrame(check);
    });
  }
}
