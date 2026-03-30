/**
 * Pick pass vertex shader (GLSL 300 es).
 *
 * Transforms points identically to the main shader (view-space distance
 * attenuation) and outputs vertex ID + node index for readback.
 */

export const PICK_VERT_SOURCE = /* glsl */ `#version 300 es
precision highp float;

uniform mat4 u_viewProjection;
uniform mat4 u_viewMatrix;
uniform mat4 u_modelMatrix;
uniform float u_pointSize;
uniform float u_screenHeight;
uniform float u_fovY;
uniform float u_spacing;
uniform int u_pointSizeAttenuation;
uniform int u_nodeIndex;

layout(location = 0) in vec3 a_position;

flat out int v_vertexId;
flat out int v_nodeIndex;

void main() {
  vec4 worldPos = u_modelMatrix * vec4(a_position, 1.0);
  gl_Position = u_viewProjection * worldPos;

  // Compute view-space distance (same as main shader)
  vec4 viewPos = u_viewMatrix * worldPos;
  float eyeDist = -viewPos.z;

  // Point size: same logic as main shader
  if (u_pointSizeAttenuation == 1) {
    float projFactor = u_screenHeight / (2.0 * tan(u_fovY * 0.5));
    if (u_spacing > 0.0) {
      float worldSize = u_spacing * u_pointSize;
      gl_PointSize = worldSize * projFactor / max(eyeDist, 0.1);
    } else {
      gl_PointSize = u_pointSize * 100.0 / max(eyeDist, 0.1);
    }
  } else {
    gl_PointSize = u_pointSize;
  }
  gl_PointSize = clamp(gl_PointSize, 1.0, 32.0);

  v_vertexId = gl_VertexID;
  v_nodeIndex = u_nodeIndex;
}
` as const;
