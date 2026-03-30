/**
 * Pick pass fragment shader (GLSL 300 es).
 *
 * Encodes the node index in the R,G channels and the vertex ID in the B,A channels.
 * Each value is encoded as (highByte, lowByte) / 255.0 to fit in an RGBA8 texture.
 * Uses the same point shape as the main shader for consistency.
 */

export const PICK_FRAG_SOURCE = /* glsl */ `#version 300 es
precision highp float;

uniform int u_pointShape; // 0 = Square, 1 = Circle

flat in int v_vertexId;
flat in int v_nodeIndex;

out vec4 fragColor;

void main() {
  // Shape discard matching main shader
  if (u_pointShape == 1) {
    vec2 coord = gl_PointCoord * 2.0 - 1.0;
    if (dot(coord, coord) > 1.0) {
      discard;
    }
  }

  // Encode node index as 2 bytes (supports up to 65535 nodes)
  int nodeHi = (v_nodeIndex >> 8) & 0xFF;
  int nodeLo = v_nodeIndex & 0xFF;

  // Encode vertex ID as 2 bytes (supports up to 65535 per node)
  int vertHi = (v_vertexId >> 8) & 0xFF;
  int vertLo = v_vertexId & 0xFF;

  fragColor = vec4(
    float(nodeHi) / 255.0,
    float(nodeLo) / 255.0,
    float(vertHi) / 255.0,
    float(vertLo) / 255.0
  );
}
` as const;
