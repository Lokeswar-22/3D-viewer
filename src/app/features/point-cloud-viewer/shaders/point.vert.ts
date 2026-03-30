/**
 * Main point cloud vertex shader (GLSL 300 es).
 *
 * Supports multiple colour modes, correct view-space point size attenuation,
 * adaptive sizing, clip plane / clip box discarding, and EDL depth output.
 */

export const POINT_VERT_SOURCE = /* glsl */ `#version 300 es
precision highp float;

// ── Uniforms ───────────────────────────────────────────────────────────────────

uniform mat4 u_viewProjection;
uniform mat4 u_viewMatrix;
uniform mat4 u_modelMatrix;
uniform float u_pointSize;
uniform float u_screenHeight;
uniform float u_fovY;
uniform float u_spacing;
uniform int u_pointSizeAttenuation;  // 0 = off, 1 = on
uniform int u_colorMode;             // 0=RGB, 1=Elevation, 2=Intensity, 3=Classification, 4=SingleColor
uniform vec3 u_fixedColor;
uniform vec2 u_elevationRange;       // (minElev, maxElev)
uniform int u_elevationAxis;         // 0 = Y, 1 = Z

// Clip planes (up to 6)
uniform int u_clipPlaneCount;
uniform vec4 u_clipPlanes[6];        // (nx, ny, nz, d)

// Clip box
uniform int u_clipBoxEnabled;
uniform vec3 u_clipBoxMin;
uniform vec3 u_clipBoxMax;
uniform int u_clipBoxMode;           // 0 = keep inside, 1 = keep outside

// ── Attributes ─────────────────────────────────────────────────────────────────

layout(location = 0) in vec3 a_position;
layout(location = 1) in vec3 a_color;
layout(location = 2) in float a_intensity;
layout(location = 3) in float a_classification;

// ── Varyings ───────────────────────────────────────────────────────────────────

out vec3 v_color;
out float v_clipDiscard;

// ── Viridis colour map (6-stop approximation) ─────────────────────────────────

vec3 viridisApprox(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c0 = vec3(0.267004, 0.004874, 0.329415);
  vec3 c1 = vec3(0.282327, 0.140926, 0.457517);
  vec3 c2 = vec3(0.128929, 0.563265, 0.551229);
  vec3 c3 = vec3(0.267004, 0.748751, 0.440573);
  vec3 c4 = vec3(0.741388, 0.873449, 0.149561);
  vec3 c5 = vec3(0.993248, 0.906157, 0.143936);

  float s = t * 5.0;
  if (s < 1.0) return mix(c0, c1, s);
  if (s < 2.0) return mix(c1, c2, s - 1.0);
  if (s < 3.0) return mix(c2, c3, s - 2.0);
  if (s < 4.0) return mix(c3, c4, s - 3.0);
  return mix(c4, c5, s - 4.0);
}

// ── ASPRS Classification LUT ─────────────────────────────────────────────────

vec3 classificationLUT(float classId) {
  int id = int(classId + 0.5);
  if (id == 0)  return vec3(0.50, 0.50, 0.50); // Never Classified — medium gray
  if (id == 1)  return vec3(0.55, 0.55, 0.55); // Unclassified — medium gray
  if (id == 2)  return vec3(0.65, 0.49, 0.24); // Ground — warm brown
  if (id == 3)  return vec3(0.56, 0.82, 0.31); // Low Vegetation — light green
  if (id == 4)  return vec3(0.24, 0.70, 0.20); // Medium Vegetation — medium green
  if (id == 5)  return vec3(0.10, 0.48, 0.10); // High Vegetation — dark green
  if (id == 6)  return vec3(0.85, 0.25, 0.22); // Building — red/brick
  if (id == 7)  return vec3(0.80, 0.00, 0.80); // Low Point — magenta
  if (id == 8)  return vec3(0.60, 0.30, 0.80); // Model Key-point
  if (id == 9)  return vec3(0.20, 0.40, 0.90); // Water — blue
  if (id == 10) return vec3(1.00, 0.85, 0.10); // Rail — yellow
  if (id == 11) return vec3(0.35, 0.35, 0.35); // Road Surface — dark gray
  if (id == 12) return vec3(1.00, 0.55, 0.10); // Overlap — orange
  if (id == 13) return vec3(0.00, 0.80, 0.80); // Wire Guard
  if (id == 14) return vec3(0.00, 0.60, 0.70); // Wire Conductor
  if (id == 15) return vec3(0.80, 0.45, 0.10); // Transmission Tower
  if (id == 16) return vec3(0.50, 0.90, 0.90); // Wire Connector
  if (id == 17) return vec3(0.44, 0.57, 0.75); // Bridge Deck — steel blue
  if (id == 18) return vec3(0.60, 0.00, 0.50); // High Noise
  // Fallback: derive colour from class id using golden-ratio hashing
  float hue = fract(float(id) * 0.618033988749895);
  float c = 0.7;
  float x = c * (1.0 - abs(mod(hue * 6.0, 2.0) - 1.0));
  int hi = int(hue * 6.0);
  if (hi == 0) return vec3(c, x, 0.0);
  if (hi == 1) return vec3(x, c, 0.0);
  if (hi == 2) return vec3(0.0, c, x);
  if (hi == 3) return vec3(0.0, x, c);
  if (hi == 4) return vec3(x, 0.0, c);
  return vec3(c, 0.0, x);
}

// ── Main ───────────────────────────────────────────────────────────────────────

void main() {
  vec4 worldPos = u_modelMatrix * vec4(a_position, 1.0);
  gl_Position = u_viewProjection * worldPos;

  // ── Compute view-space distance (correct way) ────────────────────────────
  vec4 viewPos = u_viewMatrix * worldPos;
  float eyeDist = -viewPos.z;  // negative Z is forward in OpenGL view space

  // ── Colour mode ──────────────────────────────────────────────────────────
  if (u_colorMode == 0) {
    // RGB
    v_color = a_color;
  } else if (u_colorMode == 1) {
    // Elevation — pick axis based on uniform (engine determines Y-up vs Z-up)
    float elevValue = (u_elevationAxis == 1) ? worldPos.z : worldPos.y;
    float elevT = clamp(
      (elevValue - u_elevationRange.x) / max(u_elevationRange.y - u_elevationRange.x, 0.001),
      0.0, 1.0
    );
    v_color = viridisApprox(elevT);
  } else if (u_colorMode == 2) {
    // Intensity (greyscale)
    float i = clamp(a_intensity, 0.0, 1.0);
    v_color = vec3(i, i, i);
  } else if (u_colorMode == 3) {
    // Classification — a_classification is uint8 normalised to [0,1]; scale back to class ID
    v_color = classificationLUT(a_classification * 255.0);
  } else {
    // SingleColor
    v_color = u_fixedColor;
  }

  // ── Point size ───────────────────────────────────────────────────────────
  if (u_pointSizeAttenuation == 1) {
    float projFactor = u_screenHeight / (2.0 * tan(u_fovY * 0.5));

    if (u_spacing > 0.0) {
      // Spacing-based: pointSize is a multiplier (1.0 = cover spacing exactly)
      float worldSize = u_spacing * u_pointSize;
      gl_PointSize = worldSize * projFactor / max(eyeDist, 0.1);
    } else {
      // No spacing info: pointSize is pixels at a reference distance
      gl_PointSize = u_pointSize * 100.0 / max(eyeDist, 0.1);
    }
  } else {
    // Fixed pixel size
    gl_PointSize = u_pointSize;
  }
  gl_PointSize = clamp(gl_PointSize, 1.0, 32.0);

  // ── Clip planes ──────────────────────────────────────────────────────────
  v_clipDiscard = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= u_clipPlaneCount) break;
    float d = dot(u_clipPlanes[i].xyz, worldPos.xyz) + u_clipPlanes[i].w;
    if (d < 0.0) {
      v_clipDiscard = 1.0;
      break;
    }
  }

  // ── Clip box ─────────────────────────────────────────────────────────────
  if (u_clipBoxEnabled == 1 && v_clipDiscard < 0.5) {
    bool insideBox =
      worldPos.x >= u_clipBoxMin.x && worldPos.x <= u_clipBoxMax.x &&
      worldPos.y >= u_clipBoxMin.y && worldPos.y <= u_clipBoxMax.y &&
      worldPos.z >= u_clipBoxMin.z && worldPos.z <= u_clipBoxMax.z;

    if (u_clipBoxMode == 0) {
      // Keep inside: discard points outside
      if (!insideBox) v_clipDiscard = 1.0;
    } else {
      // Keep outside: discard points inside
      if (insideBox) v_clipDiscard = 1.0;
    }
  }
}
` as const;
