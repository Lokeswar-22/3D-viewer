/**
 * LAS (LiDAR Aerial Survey) file parser.
 *
 * Supports LAS versions 1.0–1.4 and point data record formats 0–10.
 * Extracts position (XYZ), intensity, classification, and RGB colour.
 *
 * Coordinates are stored as int32 in the file and converted to float64 via:
 *   X = X_record × X_scale + X_offset
 * then stored as Float32 for the GPU pipeline. For datasets that require
 * double precision the offset is subtracted to keep values near the origin.
 *
 * Reference: ASPRS LAS Specification 1.4-R15
 */

import type { ParsedPointCloud } from './ply-parser';

// ─── LAS public header offsets ──────────────────────────────────────────────

const HEADER_SIZE_1_0 = 227;
const HEADER_SIZE_1_3 = 235;
const HEADER_SIZE_1_4 = 375;

/** Minimum record sizes per point data record format (formats 0-10). */
const POINT_RECORD_SIZES: readonly number[] = [
  20,  // 0
  28,  // 1
  26,  // 2
  34,  // 3
  57,  // 4
  63,  // 5
  30,  // 6
  36,  // 7
  38,  // 8
  59,  // 9
  67,  // 10
];

/** Which formats carry RGB colour. */
const FORMAT_HAS_RGB = new Set([2, 3, 5, 7, 8, 10]);

/** Which formats use the LAS 1.4 extended layout (formats 6-10). */
const FORMAT_IS_EXTENDED = new Set([6, 7, 8, 9, 10]);

// ─── Parsed header ─────────────────────────────────────────────────────────

interface LasHeader {
  versionMajor: number;
  versionMinor: number;
  headerSize: number;
  offsetToPointData: number;
  numberOfVLRs: number;
  pointDataRecordFormat: number;
  pointDataRecordLength: number;
  legacyPointCount: number;
  legacyPointCountByReturn: Uint32Array;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  maxX: number;
  minX: number;
  maxY: number;
  minY: number;
  maxZ: number;
  minZ: number;
  // LAS 1.4 specific
  pointCount14: number;
}

// ─── Header parsing ─────────────────────────────────────────────────────────

function readHeader(view: DataView): LasHeader {
  // Validate signature "LASF"
  const sig0 = view.getUint8(0);
  const sig1 = view.getUint8(1);
  const sig2 = view.getUint8(2);
  const sig3 = view.getUint8(3);
  if (sig0 !== 0x4c || sig1 !== 0x41 || sig2 !== 0x53 || sig3 !== 0x46) {
    throw new Error('Not a valid LAS file (missing "LASF" signature)');
  }

  const versionMajor = view.getUint8(24);
  const versionMinor = view.getUint8(25);

  if (versionMajor !== 1 || versionMinor > 4) {
    throw new Error(
      `Unsupported LAS version ${versionMajor}.${versionMinor}. Supported: 1.0–1.4`,
    );
  }

  const headerSize = view.getUint16(94, true);
  const offsetToPointData = view.getUint32(96, true);
  const numberOfVLRs = view.getUint32(100, true);
  const pointDataRecordFormat = view.getUint8(104);
  const pointDataRecordLength = view.getUint16(105, true);
  const legacyPointCount = view.getUint32(107, true);

  const legacyPointCountByReturn = new Uint32Array(5);
  for (let i = 0; i < 5; i++) {
    legacyPointCountByReturn[i] = view.getUint32(111 + i * 4, true);
  }

  const scaleX = view.getFloat64(131, true);
  const scaleY = view.getFloat64(139, true);
  const scaleZ = view.getFloat64(147, true);
  const offsetX = view.getFloat64(155, true);
  const offsetY = view.getFloat64(163, true);
  const offsetZ = view.getFloat64(171, true);
  const maxX = view.getFloat64(179, true);
  const minX = view.getFloat64(187, true);
  const maxY = view.getFloat64(195, true);
  const minY = view.getFloat64(203, true);
  const maxZ = view.getFloat64(211, true);
  const minZ = view.getFloat64(219, true);

  // LAS 1.4: 64-bit point count at offset 247
  let pointCount14 = 0;
  if (versionMinor >= 4 && view.byteLength >= HEADER_SIZE_1_4) {
    // Read as two 32-bit parts (JS doesn't have native uint64 in DataView)
    const lo = view.getUint32(247, true);
    const hi = view.getUint32(251, true);
    // Safe up to 2^53 - 1
    pointCount14 = hi * 0x100000000 + lo;
  }

  if (pointDataRecordFormat > 10) {
    throw new Error(
      `Unsupported point data record format ${pointDataRecordFormat}. Supported: 0–10`,
    );
  }

  return {
    versionMajor,
    versionMinor,
    headerSize,
    offsetToPointData,
    numberOfVLRs,
    pointDataRecordFormat,
    pointDataRecordLength,
    legacyPointCount,
    legacyPointCountByReturn,
    scaleX,
    scaleY,
    scaleZ,
    offsetX,
    offsetY,
    offsetZ,
    maxX,
    minX,
    maxY,
    minY,
    maxZ,
    minZ,
    pointCount14,
  };
}

// ─── Point count resolution ─────────────────────────────────────────────────

function resolvePointCount(header: LasHeader, bufferLength: number): number {
  // LAS 1.4 with point formats 6-10 MUST use the 64-bit count
  if (header.versionMinor >= 4 && FORMAT_IS_EXTENDED.has(header.pointDataRecordFormat)) {
    if (header.pointCount14 > 0) {
      return header.pointCount14;
    }
  }

  // Use legacy count if available
  if (header.legacyPointCount > 0) {
    return header.legacyPointCount;
  }

  // Fallback: compute from file size
  const dataBytes = bufferLength - header.offsetToPointData;
  if (header.pointDataRecordLength > 0) {
    return Math.floor(dataBytes / header.pointDataRecordLength);
  }

  return 0;
}

// ─── RGB offset computation ─────────────────────────────────────────────────

/**
 * Returns the byte offset of the Red field within a point record,
 * or -1 if the format does not include RGB.
 */
function rgbOffset(format: number): number {
  if (!FORMAT_HAS_RGB.has(format)) return -1;
  switch (format) {
    case 2: return 20;   // after format 0 fields
    case 3: return 28;   // after format 1 fields (format 0 + GPS time)
    case 5: return 28;   // after format 3 base (same offset as 3 for RGB)
    case 7: return 30;   // after format 6 fields
    case 8: return 30;   // after format 6 fields (same as 7, then NIR follows)
    case 10: return 30;  // after format 6 fields
    default: return -1;
  }
}

/**
 * Returns the byte offset of the Classification field within a point record.
 */
function classificationOffset(format: number): number {
  if (FORMAT_IS_EXTENDED.has(format)) {
    // Formats 6-10: classification is at offset 16
    return 16;
  }
  // Formats 0-5: classification is at offset 15
  return 15;
}

/**
 * Returns the byte offset of the Intensity field (always at offset 12 for all formats).
 */
function intensityOffset(_format: number): number {
  return 12;
}

// ─── Main parser ────────────────────────────────────────────────────────────

/**
 * Parse a LAS file from an ArrayBuffer.
 *
 * Extracts position (XYZ), intensity, classification, and RGB colour
 * (when available in the point format).
 *
 * Coordinates are translated so the centroid is near the origin,
 * preventing float32 precision loss for large UTM/state-plane coordinates.
 */
export function parseLAS(buffer: ArrayBuffer): ParsedPointCloud {
  const view = new DataView(buffer);
  const header = readHeader(view);
  const pointCount = resolvePointCount(header, buffer.byteLength);

  if (pointCount === 0) {
    return {
      pointCount: 0,
      position: new Float32Array(0),
      color: null,
      intensity: null,
      classification: null,
      bounds: { min: [0, 0, 0], max: [0, 0, 0] },
    };
  }

  // Clamp to what we can reasonably handle in the browser
  // (Float32Array max length is ~536M elements, so ~178M points for xyz)
  const MAX_POINTS = 50_000_000;
  const count = Math.min(pointCount, MAX_POINTS);

  const format = header.pointDataRecordFormat;
  const recordLen = header.pointDataRecordLength;
  const hasRGB = FORMAT_HAS_RGB.has(format);
  const rgbOff = rgbOffset(format);
  const classOff = classificationOffset(format);
  const intOff = intensityOffset(format);

  // Allocate output arrays
  const position = new Float32Array(count * 3);
  const color = hasRGB ? new Uint8Array(count * 3) : null;
  const intensity = new Uint16Array(count);
  const classification = new Uint8Array(count);

  // For float32 precision: translate coordinates so the center of the
  // bounding box is at the origin. We use the header's min/max for this.
  const centerX = (header.minX + header.maxX) * 0.5;
  const centerY = (header.minY + header.maxY) * 0.5;
  const centerZ = (header.minZ + header.maxZ) * 0.5;

  // Track actual bounds (after centering)
  let bMinX = Infinity, bMinY = Infinity, bMinZ = Infinity;
  let bMaxX = -Infinity, bMaxY = -Infinity, bMaxZ = -Infinity;

  const offset = header.offsetToPointData;

  // ── Pre-scan: sample colour values to determine 8-bit vs 16-bit range ───
  // LAS spec stores 16-bit colour, but some writers pack 8-bit values in the
  // low byte. We sample the first N points and decide uniformly for the file.
  let isColor16Bit = false;
  if (hasRGB && rgbOff >= 0) {
    const sampleCount = Math.min(count, 1000);
    let maxColorValue = 0;
    for (let s = 0; s < sampleCount; s++) {
      const sBase = offset + s * recordLen;
      if (sBase + recordLen > buffer.byteLength) break;
      const sr = view.getUint16(sBase + rgbOff, true);
      const sg = view.getUint16(sBase + rgbOff + 2, true);
      const sb = view.getUint16(sBase + rgbOff + 4, true);
      if (sr > maxColorValue) maxColorValue = sr;
      if (sg > maxColorValue) maxColorValue = sg;
      if (sb > maxColorValue) maxColorValue = sb;
    }
    isColor16Bit = maxColorValue > 255;
  }

  for (let i = 0; i < count; i++) {
    const base = offset + i * recordLen;

    // Ensure we don't read past the buffer
    if (base + recordLen > buffer.byteLength) break;

    // XYZ: stored as int32, convert via scale + offset
    const rawX = view.getInt32(base, true);
    const rawY = view.getInt32(base + 4, true);
    const rawZ = view.getInt32(base + 8, true);

    const x = rawX * header.scaleX + header.offsetX - centerX;
    const y = rawY * header.scaleY + header.offsetY - centerY;
    const z = rawZ * header.scaleZ + header.offsetZ - centerZ;

    position[i * 3] = x;
    position[i * 3 + 1] = y;
    position[i * 3 + 2] = z;

    // Track bounds
    if (x < bMinX) bMinX = x;
    if (y < bMinY) bMinY = y;
    if (z < bMinZ) bMinZ = z;
    if (x > bMaxX) bMaxX = x;
    if (y > bMaxY) bMaxY = y;
    if (z > bMaxZ) bMaxZ = z;

    // Intensity: uint16 at fixed offset
    intensity[i] = view.getUint16(base + intOff, true);

    // Classification: uint8
    classification[i] = view.getUint8(base + classOff);

    // RGB: uint16 per channel, stored as R,G,B consecutive
    // Convert to 8-bit using the uniform strategy determined by sampling above.
    if (color && rgbOff >= 0) {
      const r16 = view.getUint16(base + rgbOff, true);
      const g16 = view.getUint16(base + rgbOff + 2, true);
      const b16 = view.getUint16(base + rgbOff + 4, true);

      if (isColor16Bit) {
        color[i * 3] = r16 >> 8;
        color[i * 3 + 1] = g16 >> 8;
        color[i * 3 + 2] = b16 >> 8;
      } else {
        color[i * 3] = r16 & 0xFF;
        color[i * 3 + 1] = g16 & 0xFF;
        color[i * 3 + 2] = b16 & 0xFF;
      }
    }
  }

  // Handle degenerate bounds
  if (!isFinite(bMinX)) {
    bMinX = bMinY = bMinZ = 0;
    bMaxX = bMaxY = bMaxZ = 0;
  }

  return {
    pointCount: count,
    position,
    color,
    intensity,
    classification,
    bounds: {
      min: [bMinX, bMinY, bMinZ],
      max: [bMaxX, bMaxY, bMaxZ],
    },
  };
}
