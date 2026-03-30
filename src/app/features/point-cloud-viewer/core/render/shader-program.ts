/**
 * Compiled and linked WebGL2 shader program with uniform caching.
 */

import type { IDisposable } from '../utils/disposable';
import type { Mat4, Vec3, Vec4 } from '../types';

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error('Failed to create shader object');
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'unknown error';
    gl.deleteShader(shader);
    const typeName = type === gl.VERTEX_SHADER ? 'vertex' : 'fragment';
    throw new Error(`${typeName} shader compilation failed:\n${log}`);
  }
  return shader;
}

export class ShaderProgram implements IDisposable {
  readonly gl: WebGL2RenderingContext;
  readonly program: WebGLProgram;

  private readonly _uniformCache = new Map<string, WebGLUniformLocation | null>();

  constructor(
    gl: WebGL2RenderingContext,
    vertSource: string,
    fragSource: string,
  ) {
    this.gl = gl;
    const vert = compileShader(gl, gl.VERTEX_SHADER, vertSource);
    const frag = compileShader(gl, gl.FRAGMENT_SHADER, fragSource);

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vert);
      gl.deleteShader(frag);
      throw new Error('Failed to create program object');
    }

    gl.attachShader(program, vert);
    gl.attachShader(program, frag);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) ?? 'unknown error';
      gl.deleteProgram(program);
      gl.deleteShader(vert);
      gl.deleteShader(frag);
      throw new Error(`Shader program link failed:\n${log}`);
    }

    // Shaders can be detached and deleted after linking
    gl.detachShader(program, vert);
    gl.detachShader(program, frag);
    gl.deleteShader(vert);
    gl.deleteShader(frag);

    this.program = program;
  }

  /** Activate this program. */
  use(): void {
    this.gl.useProgram(this.program);
  }

  /** Get (or cache) a uniform location by name. */
  getUniformLocation(name: string): WebGLUniformLocation | null {
    if (this._uniformCache.has(name)) {
      return this._uniformCache.get(name) ?? null;
    }
    const loc = this.gl.getUniformLocation(this.program, name);
    this._uniformCache.set(name, loc);
    return loc;
  }

  setUniform1i(name: string, value: number): void {
    const loc = this.getUniformLocation(name);
    if (loc !== null) this.gl.uniform1i(loc, value);
  }

  setUniform1f(name: string, value: number): void {
    const loc = this.getUniformLocation(name);
    if (loc !== null) this.gl.uniform1f(loc, value);
  }

  setUniform2f(name: string, x: number, y: number): void {
    const loc = this.getUniformLocation(name);
    if (loc !== null) this.gl.uniform2f(loc, x, y);
  }

  setUniform3f(name: string, x: number, y: number, z: number): void {
    const loc = this.getUniformLocation(name);
    if (loc !== null) this.gl.uniform3f(loc, x, y, z);
  }

  setUniform4f(name: string, x: number, y: number, z: number, w: number): void {
    const loc = this.getUniformLocation(name);
    if (loc !== null) this.gl.uniform4f(loc, x, y, z, w);
  }

  setUniformMatrix4fv(name: string, value: Mat4): void {
    const loc = this.getUniformLocation(name);
    if (loc !== null) this.gl.uniformMatrix4fv(loc, false, value);
  }

  setUniform3fv(name: string, value: Vec3 | Float32Array): void {
    const loc = this.getUniformLocation(name);
    if (loc !== null) this.gl.uniform3fv(loc, value);
  }

  setUniform4fv(name: string, value: Vec4 | Float32Array): void {
    const loc = this.getUniformLocation(name);
    if (loc !== null) this.gl.uniform4fv(loc, value);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this._uniformCache.clear();
  }
}
