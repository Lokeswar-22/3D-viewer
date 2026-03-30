/**
 * Main point cloud fragment shader (GLSL 300 es).
 *
 * Supports clipping discard and smooth anti-aliased circle rendering.
 * Single color output — EDL uses the hardware depth buffer instead of MRT.
 */

export const POINT_FRAG_SOURCE = /* glsl */ `#version 300 es
precision highp float;

uniform int u_pointShape; // 0 = Square, 1 = Circle

in vec3 v_color;
in float v_clipDiscard;

out vec4 fragColor;

void main() {
  if (v_clipDiscard > 0.5) discard;

  float alpha = 1.0;

  if (u_pointShape == 1) {
    vec2 coord = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(coord, coord);
    if (r2 > 1.0) discard;
    alpha = 1.0 - smoothstep(0.6, 1.0, sqrt(r2));
  }

  fragColor = vec4(v_color, alpha);
}
` as const;
