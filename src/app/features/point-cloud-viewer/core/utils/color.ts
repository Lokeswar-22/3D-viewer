/**
 * Colour utility functions for point cloud rendering.
 */

/**
 * Viridis-like perceptually uniform gradient. t in [0, 1], returns RGB in [0, 1].
 * Uses a 16-stop LUT with linear interpolation for accuracy.
 */
const VIRIDIS_LUT: ReadonlyArray<readonly [number, number, number]> = [
  [0.267, 0.004, 0.329],
  [0.283, 0.141, 0.458],
  [0.254, 0.265, 0.530],
  [0.207, 0.372, 0.553],
  [0.164, 0.471, 0.558],
  [0.128, 0.567, 0.551],
  [0.135, 0.659, 0.518],
  [0.267, 0.749, 0.441],
  [0.478, 0.821, 0.318],
  [0.741, 0.873, 0.150],
  [0.993, 0.906, 0.144],
  // Extended stops for smoother gradient
  [0.282, 0.085, 0.420],
  [0.230, 0.322, 0.546],
  [0.147, 0.522, 0.556],
  [0.190, 0.708, 0.479],
  [0.621, 0.854, 0.226],
];

// Sorted 11-stop viridis for correct interpolation
const VIRIDIS: ReadonlyArray<readonly [number, number, number]> = [
  [0.267004, 0.004874, 0.329415],
  [0.282327, 0.140926, 0.457517],
  [0.253935, 0.265254, 0.529983],
  [0.206756, 0.371758, 0.553117],
  [0.163625, 0.471133, 0.558148],
  [0.127568, 0.566949, 0.550556],
  [0.134692, 0.658636, 0.517649],
  [0.266941, 0.748751, 0.440573],
  [0.477504, 0.821444, 0.318195],
  [0.741388, 0.873449, 0.149561],
  [0.993248, 0.906157, 0.143936],
];

export function viridisGradient(t: number): [number, number, number] {
  const tc = Math.max(0, Math.min(1, t));
  const n = VIRIDIS.length - 1;
  const idx = tc * n;
  const i = Math.min(Math.floor(idx), n - 1);
  const f = idx - i;
  const a = VIRIDIS[i];
  const b = VIRIDIS[i + 1];
  return [
    a[0] + f * (b[0] - a[0]),
    a[1] + f * (b[1] - a[1]),
    a[2] + f * (b[2] - a[2]),
  ];
}

/**
 * Standard ASPRS LiDAR classification colours.
 *
 *  0 = Created (never classified) – grey
 *  1 = Unclassified – grey
 *  2 = Ground – brown/earth
 *  3 = Low Vegetation – light green
 *  4 = Medium Vegetation – green
 *  5 = High Vegetation – dark green
 *  6 = Building – red
 *  7 = Low Point (noise) – magenta
 *  8 = Reserved / Model Key-point – purple
 *  9 = Water – blue
 * 10 = Rail – orange
 * 11 = Road Surface – grey
 * 12 = Reserved / Overlap – yellow
 * 13 = Wire – cyan
 * 14 = Wire (conductor) – cyan darker
 * 15 = Transmission Tower – dark orange
 * 16 = Wire-structure connector – light cyan
 * 17 = Bridge Deck – brown
 * 18 = High Noise – magenta dark
 */
const CLASSIFICATION_COLORS: ReadonlyArray<readonly [number, number, number]> = [
  [0.50, 0.50, 0.50], //  0 Created
  [0.50, 0.50, 0.50], //  1 Unclassified
  [0.65, 0.49, 0.24], //  2 Ground
  [0.56, 0.82, 0.31], //  3 Low Vegetation
  [0.24, 0.70, 0.20], //  4 Medium Vegetation
  [0.10, 0.48, 0.10], //  5 High Vegetation
  [0.90, 0.20, 0.20], //  6 Building
  [0.80, 0.00, 0.80], //  7 Low Point (noise)
  [0.60, 0.30, 0.80], //  8 Reserved / Model Key-point
  [0.20, 0.40, 0.90], //  9 Water
  [1.00, 0.60, 0.10], // 10 Rail
  [0.55, 0.55, 0.55], // 11 Road Surface
  [0.90, 0.90, 0.20], // 12 Reserved / Overlap
  [0.00, 0.80, 0.80], // 13 Wire - Guard
  [0.00, 0.60, 0.70], // 14 Wire - Conductor
  [0.80, 0.45, 0.10], // 15 Transmission Tower
  [0.50, 0.90, 0.90], // 16 Wire-structure Connector
  [0.55, 0.35, 0.15], // 17 Bridge Deck
  [0.60, 0.00, 0.50], // 18 High Noise
];

export function classificationColor(classId: number): [number, number, number] {
  const id = Math.max(0, Math.floor(classId));
  if (id < CLASSIFICATION_COLORS.length) {
    const c = CLASSIFICATION_COLORS[id];
    return [c[0], c[1], c[2]];
  }
  // Fallback: deterministic hue from class id
  return hsvToRgb((id * 0.618033988749895) % 1.0, 0.7, 0.85);
}

/**
 * Map an elevation value to a viridis colour.
 */
export function elevationColor(
  z: number,
  minZ: number,
  maxZ: number,
): [number, number, number] {
  const range = maxZ - minZ;
  const t = range > 0 ? (z - minZ) / range : 0.5;
  return viridisGradient(t);
}

/**
 * HSV to RGB conversion. All values in [0, 1].
 */
export function hsvToRgb(
  h: number,
  s: number,
  v: number,
): [number, number, number] {
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  switch (i % 6) {
    case 0: return [v, t, p];
    case 1: return [q, v, p];
    case 2: return [p, v, t];
    case 3: return [p, q, v];
    case 4: return [t, p, v];
    case 5: return [v, p, q];
    default: return [v, v, v]; // unreachable
  }
}
