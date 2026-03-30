/**
 * Fullscreen quad vertex shader for the EDL post-processing pass (GLSL 300 es).
 *
 * Generates a fullscreen triangle from gl_VertexID — no VBO needed.
 */

export const EDL_VERT_SOURCE = /* glsl */ `#version 300 es
precision highp float;

// Fullscreen triangle (no VBO needed)
out vec2 v_uv;

void main() {
  // Generate fullscreen triangle from vertex ID
  float x = float((gl_VertexID & 1) << 2) - 1.0;
  float y = float((gl_VertexID & 2) << 1) - 1.0;
  gl_Position = vec4(x, y, 0.0, 1.0);
  v_uv = vec2(x * 0.5 + 0.5, y * 0.5 + 0.5);
}
` as const;
