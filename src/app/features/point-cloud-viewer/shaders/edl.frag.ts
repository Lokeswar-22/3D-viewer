/**
 * Eye-Dome Lighting (EDL) fragment shader (GLSL 300 es).
 *
 * Reads the hardware depth buffer (as a texture) and linearizes it
 * to compute depth discontinuities for ambient-occlusion-like shading.
 * This avoids MRT, so alpha blending on the color output works correctly.
 */

export const EDL_FRAG_SOURCE = /* glsl */ `#version 300 es
precision highp float;

uniform sampler2D u_colorTexture;
uniform sampler2D u_depthTexture;
uniform vec2 u_screenSize;
uniform float u_edlStrength;
uniform float u_edlRadius;
uniform float u_edlEnabled;
uniform float u_near;
uniform float u_far;

in vec2 v_uv;
out vec4 fragColor;

// Linearize a [0,1] depth buffer value to view-space distance
float linearizeDepth(float d) {
  return u_near * u_far / (u_far - d * (u_far - u_near));
}

const int N = 8;
const vec2 OFFSETS[8] = vec2[8](
  vec2(-1.0,  0.0),
  vec2( 1.0,  0.0),
  vec2( 0.0, -1.0),
  vec2( 0.0,  1.0),
  vec2(-1.0, -1.0),
  vec2( 1.0, -1.0),
  vec2(-1.0,  1.0),
  vec2( 1.0,  1.0)
);

void main() {
  vec4 color = texture(u_colorTexture, v_uv);

  // No point rendered here — discard (let clear color show through)
  if (color.a < 0.01) {
    discard;
  }

  // EDL disabled — pass through
  if (u_edlEnabled < 0.5) {
    fragColor = vec4(color.rgb, 1.0);
    return;
  }

  float rawDepth = texture(u_depthTexture, v_uv).r;

  // Background pixels (depth at far plane)
  if (rawDepth >= 0.9999) {
    fragColor = vec4(color.rgb, 1.0);
    return;
  }

  float centerDepth = log2(linearizeDepth(rawDepth));
  vec2 texelSize = u_edlRadius / u_screenSize;

  float response = 0.0;
  for (int i = 0; i < N; i++) {
    vec2 neighborUV = v_uv + OFFSETS[i] * texelSize;
    float nRawDepth = texture(u_depthTexture, neighborUV).r;

    if (nRawDepth < 0.9999) {
      float nDepth = log2(linearizeDepth(nRawDepth));
      response += max(0.0, centerDepth - nDepth);
    } else {
      response += 0.5;
    }
  }

  response /= float(N);

  float shade = exp(-response * u_edlStrength * 300.0);
  shade = clamp(shade, 0.0, 1.0);

  fragColor = vec4(color.rgb * shade, 1.0);
}
` as const;
