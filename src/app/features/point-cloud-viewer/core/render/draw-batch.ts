/**
 * DrawBatch groups draw commands for the rendering pipeline.
 */

import type { Mat4 } from '../types';

export interface DrawCommand {
  readonly vao: WebGLVertexArrayObject;
  readonly pointCount: number;
  readonly nodeIndex: number;
  readonly modelMatrix: Mat4;
}

export class DrawBatch {
  readonly commands: DrawCommand[] = [];

  add(cmd: DrawCommand): void {
    this.commands.push(cmd);
  }

  clear(): void {
    this.commands.length = 0;
  }

  get totalPoints(): number {
    let sum = 0;
    for (let i = 0; i < this.commands.length; i++) {
      sum += this.commands[i].pointCount;
    }
    return sum;
  }
}
