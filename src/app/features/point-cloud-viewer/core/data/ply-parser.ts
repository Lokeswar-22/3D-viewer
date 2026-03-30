/**
 * PLY (Polygon File Format) parser for point cloud data.
 *
 * Supports ASCII, binary little-endian, and binary big-endian PLY files.
 * Extracts position (x, y, z), color (red, green, blue), intensity,
 * classification, and gracefully handles normals, alpha, faces, and
 * other properties found in exports from MeshLab, CloudCompare, Open3D, etc.
 */

// ─── Public interface ───────────────────────────────────────────────────────

export interface ParsedPointCloud {
  readonly pointCount: number;
  readonly position: Float32Array;
  readonly color: Uint8Array | null;
  readonly intensity: Uint16Array | null;
  readonly classification: Uint8Array | null;
  readonly bounds: { min: [number, number, number]; max: [number, number, number] };
}

// ─── PLY property / element descriptors ─────────────────────────────────────

const enum PlyFormat {
  Ascii = 0,
  BinaryLE = 1,
  BinaryBE = 2,
}

/** Scalar types supported in PLY headers. */
type PlyScalarType =
  | 'char' | 'int8'
  | 'uchar' | 'uint8'
  | 'short' | 'int16'
  | 'ushort' | 'uint16'
  | 'int' | 'int32'
  | 'uint' | 'uint32'
  | 'float' | 'float32'
  | 'double' | 'float64';

interface PlyScalarProperty {
  readonly name: string;
  readonly type: PlyScalarType;
  readonly isList: false;
}

interface PlyListProperty {
  readonly name: string;
  readonly countType: PlyScalarType;
  readonly valueType: PlyScalarType;
  readonly isList: true;
}

type PlyProperty = PlyScalarProperty | PlyListProperty;

interface PlyElement {
  readonly name: string;
  readonly count: number;
  readonly properties: readonly PlyProperty[];
}

interface PlyHeader {
  readonly format: PlyFormat;
  readonly elements: readonly PlyElement[];
  /** Byte offset of the first byte after "end_header\n". */
  readonly headerEndOffset: number;
}

// ─── Type-size helpers ──────────────────────────────────────────────────────

function scalarByteSize(type: PlyScalarType): number {
  switch (type) {
    case 'char': case 'int8': case 'uchar': case 'uint8':
      return 1;
    case 'short': case 'int16': case 'ushort': case 'uint16':
      return 2;
    case 'int': case 'int32': case 'uint': case 'uint32': case 'float': case 'float32':
      return 4;
    case 'double': case 'float64':
      return 8;
  }
}

function readScalarFromView(
  view: DataView,
  offset: number,
  type: PlyScalarType,
  littleEndian: boolean,
): number {
  switch (type) {
    case 'char': case 'int8':
      return view.getInt8(offset);
    case 'uchar': case 'uint8':
      return view.getUint8(offset);
    case 'short': case 'int16':
      return view.getInt16(offset, littleEndian);
    case 'ushort': case 'uint16':
      return view.getUint16(offset, littleEndian);
    case 'int': case 'int32':
      return view.getInt32(offset, littleEndian);
    case 'uint': case 'uint32':
      return view.getUint32(offset, littleEndian);
    case 'float': case 'float32':
      return view.getFloat32(offset, littleEndian);
    case 'double': case 'float64':
      return view.getFloat64(offset, littleEndian);
  }
}

/** Canonical type name (collapse aliases). */
function normalizeType(raw: string): PlyScalarType {
  const t = raw.trim().toLowerCase();
  switch (t) {
    case 'char': case 'int8': return 'int8';
    case 'uchar': case 'uint8': return 'uint8';
    case 'short': case 'int16': return 'int16';
    case 'ushort': case 'uint16': return 'uint16';
    case 'int': case 'int32': return 'int32';
    case 'uint': case 'uint32': return 'uint32';
    case 'float': case 'float32': return 'float32';
    case 'double': case 'float64': return 'float64';
    default:
      throw new Error(`PLY parser: unsupported property type "${raw}"`);
  }
}

// ─── Header parsing ─────────────────────────────────────────────────────────

function parseHeader(buffer: ArrayBuffer): PlyHeader {
  // Read header as ASCII text. The header is always ASCII regardless of the data format.
  // We need to find "end_header\n" — scan up to a generous limit.
  const maxHeaderBytes = Math.min(buffer.byteLength, 1024 * 1024); // 1 MB ceiling
  const headerBytes = new Uint8Array(buffer, 0, maxHeaderBytes);

  // Find the end_header marker. We search for the byte sequence manually for speed.
  let headerEndByte = -1;
  const endMarker = 'end_header';
  for (let i = 0; i < headerBytes.length - endMarker.length; i++) {
    let match = true;
    for (let j = 0; j < endMarker.length; j++) {
      if (headerBytes[i + j] !== endMarker.charCodeAt(j)) {
        match = false;
        break;
      }
    }
    if (match) {
      // Advance past "end_header" and the newline character(s)
      let offset = i + endMarker.length;
      // Skip \r\n or \n
      if (offset < headerBytes.length && headerBytes[offset] === 0x0D) offset++;
      if (offset < headerBytes.length && headerBytes[offset] === 0x0A) offset++;
      headerEndByte = offset;
      break;
    }
  }

  if (headerEndByte === -1) {
    throw new Error('PLY parser: could not find "end_header" in file');
  }

  const headerText = new TextDecoder('ascii').decode(new Uint8Array(buffer, 0, headerEndByte));
  const lines = headerText.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);

  if (lines.length === 0 || lines[0] !== 'ply') {
    throw new Error('PLY parser: file does not start with "ply" magic');
  }

  let format: PlyFormat = PlyFormat.Ascii;
  const elements: PlyElement[] = [];
  let currentElement: { name: string; count: number; properties: PlyProperty[] } | null = null;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('comment') || line.startsWith('obj_info')) continue;
    if (line === 'end_header') break;

    const tokens = line.split(/\s+/);
    const keyword = tokens[0];

    if (keyword === 'format') {
      const fmt = tokens[1];
      if (fmt === 'ascii') format = PlyFormat.Ascii;
      else if (fmt === 'binary_little_endian') format = PlyFormat.BinaryLE;
      else if (fmt === 'binary_big_endian') format = PlyFormat.BinaryBE;
      else throw new Error(`PLY parser: unsupported format "${fmt}"`);
    } else if (keyword === 'element') {
      // Flush previous element
      if (currentElement) {
        elements.push({
          name: currentElement.name,
          count: currentElement.count,
          properties: currentElement.properties,
        });
      }
      currentElement = {
        name: tokens[1],
        count: parseInt(tokens[2], 10),
        properties: [],
      };
    } else if (keyword === 'property' && currentElement) {
      if (tokens[1] === 'list') {
        // list <count_type> <value_type> <name>
        currentElement.properties.push({
          name: tokens[4],
          countType: normalizeType(tokens[2]),
          valueType: normalizeType(tokens[3]),
          isList: true,
        });
      } else {
        currentElement.properties.push({
          name: tokens[2],
          type: normalizeType(tokens[1]),
          isList: false,
        });
      }
    }
  }

  // Flush last element
  if (currentElement) {
    elements.push({
      name: currentElement.name,
      count: currentElement.count,
      properties: currentElement.properties,
    });
  }

  return { format, elements, headerEndOffset: headerEndByte };
}

// ─── Property index lookup helpers ──────────────────────────────────────────

interface VertexPropertyIndices {
  x: number;
  y: number;
  z: number;
  red: number;
  green: number;
  blue: number;
  intensity: number;
  classification: number;
}

/** Return true if the given type is float or double. */
function isFloatType(type: PlyScalarType): boolean {
  return type === 'float32' || type === 'float64';
}

function findVertexProperties(element: PlyElement): VertexPropertyIndices {
  const idx: Record<string, number> = {};
  for (let i = 0; i < element.properties.length; i++) {
    idx[element.properties[i].name.toLowerCase()] = i;
  }

  const find = (names: string[]): number => {
    for (const n of names) {
      if (idx[n] !== undefined) return idx[n];
    }
    return -1;
  };

  return {
    x: find(['x']),
    y: find(['y']),
    z: find(['z']),
    red: find(['red', 'r']),
    green: find(['green', 'g']),
    blue: find(['blue', 'b']),
    intensity: find(['intensity', 'scalar_intensity', 'scalar_field']),
    classification: find(['classification', 'scalar_classification', 'class', 'label']),
  };
}

// ─── ASCII parser ───────────────────────────────────────────────────────────

function parseAscii(
  buffer: ArrayBuffer,
  header: PlyHeader,
): ParsedPointCloud {
  const text = new TextDecoder('ascii').decode(new Uint8Array(buffer, header.headerEndOffset));
  const lines = text.split(/\r?\n/);

  // Find vertex element
  const vertexElement = header.elements.find(e => e.name === 'vertex');
  if (!vertexElement || vertexElement.count === 0) {
    throw new Error('PLY parser: no vertex element found');
  }

  const indices = findVertexProperties(vertexElement);
  if (indices.x === -1 || indices.y === -1 || indices.z === -1) {
    throw new Error('PLY parser: vertex element lacks x/y/z properties');
  }

  const count = vertexElement.count;
  const position = new Float32Array(count * 3);
  const hasColor = indices.red !== -1 && indices.green !== -1 && indices.blue !== -1;
  const hasIntensity = indices.intensity !== -1;
  const hasClassification = indices.classification !== -1;
  const color = hasColor ? new Uint8Array(count * 3) : null;
  const intensity = hasIntensity ? new Uint16Array(count) : null;
  const classification = hasClassification ? new Uint8Array(count) : null;

  // Determine if color properties are float type (0-1 range) vs uchar (0-255)
  let colorIsFloat = false;
  if (hasColor) {
    const rProp = vertexElement.properties[indices.red];
    if (!rProp.isList && isFloatType(rProp.type)) {
      colorIsFloat = true;
    }
  }

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  // We need to skip lines belonging to non-vertex elements that precede the vertex element.
  // Determine the line offset for the vertex element.
  let lineOffset = 0;
  for (const elem of header.elements) {
    if (elem.name === 'vertex') break;
    lineOffset += elem.count;
  }

  let parsed = 0;
  for (let li = lineOffset; li < lines.length && parsed < count; li++) {
    const line = lines[li].trim();
    if (line.length === 0) continue;

    const tokens = line.split(/\s+/);
    // Safety: some lines could be from subsequent elements if we over-read.
    // Just consume exactly `count` vertex lines.

    const x = parseFloat(tokens[indices.x]);
    const y = parseFloat(tokens[indices.y]);
    const z = parseFloat(tokens[indices.z]);

    position[parsed * 3] = x;
    position[parsed * 3 + 1] = y;
    position[parsed * 3 + 2] = z;

    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;

    if (color) {
      let r = parseFloat(tokens[indices.red]);
      let g = parseFloat(tokens[indices.green]);
      let b = parseFloat(tokens[indices.blue]);
      if (colorIsFloat) {
        r = r * 255;
        g = g * 255;
        b = b * 255;
      }
      color[parsed * 3] = Math.max(0, Math.min(255, Math.round(r)));
      color[parsed * 3 + 1] = Math.max(0, Math.min(255, Math.round(g)));
      color[parsed * 3 + 2] = Math.max(0, Math.min(255, Math.round(b)));
    }

    if (intensity) {
      const rawIntensity = parseFloat(tokens[indices.intensity]);
      intensity[parsed] = Math.max(0, Math.min(65535, Math.round(rawIntensity)));
    }

    if (classification) {
      classification[parsed] = Math.max(0, Math.min(255, Math.round(parseFloat(tokens[indices.classification]))));
    }

    parsed++;
  }

  return {
    pointCount: parsed,
    position: parsed < count ? position.subarray(0, parsed * 3) : position,
    color: color ? (parsed < count ? color.subarray(0, parsed * 3) : color) : null,
    intensity: intensity ? (parsed < count ? intensity.subarray(0, parsed) : intensity) : null,
    classification: classification ? (parsed < count ? classification.subarray(0, parsed) : classification) : null,
    bounds: {
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    },
  };
}

// ─── Binary parser ──────────────────────────────────────────────────────────

/**
 * Compute the byte stride for a single row of an element with all-scalar properties.
 * Returns -1 if the element contains list properties (variable-length rows).
 */
function computeElementStride(element: PlyElement): number {
  let stride = 0;
  for (const prop of element.properties) {
    if (prop.isList) return -1;
    stride += scalarByteSize(prop.type);
  }
  return stride;
}

/**
 * Skip a binary element that precedes the vertex element.
 * Returns the new byte offset after skipping all rows.
 */
function skipBinaryElement(
  view: DataView,
  offset: number,
  element: PlyElement,
  littleEndian: boolean,
): number {
  const fixedStride = computeElementStride(element);
  if (fixedStride >= 0) {
    // Fast path: fixed-size rows
    return offset + fixedStride * element.count;
  }

  // Slow path: variable-length rows (has list properties)
  let off = offset;
  for (let row = 0; row < element.count; row++) {
    for (const prop of element.properties) {
      if (prop.isList) {
        const listCount = readScalarFromView(view, off, prop.countType, littleEndian);
        off += scalarByteSize(prop.countType);
        off += scalarByteSize(prop.valueType) * listCount;
      } else {
        off += scalarByteSize(prop.type);
      }
    }
  }
  return off;
}

function parseBinary(
  buffer: ArrayBuffer,
  header: PlyHeader,
): ParsedPointCloud {
  const littleEndian = header.format === PlyFormat.BinaryLE;
  const view = new DataView(buffer, header.headerEndOffset);

  // Find the vertex element and compute the byte offset to it
  let byteOffset = 0;
  let vertexElement: PlyElement | undefined;

  for (const elem of header.elements) {
    if (elem.name === 'vertex') {
      vertexElement = elem;
      break;
    }
    // Skip this non-vertex element in the binary stream
    byteOffset = skipBinaryElement(view, byteOffset, elem, littleEndian);
  }

  if (!vertexElement || vertexElement.count === 0) {
    throw new Error('PLY parser: no vertex element found');
  }

  const indices = findVertexProperties(vertexElement);
  if (indices.x === -1 || indices.y === -1 || indices.z === -1) {
    throw new Error('PLY parser: vertex element lacks x/y/z properties');
  }

  const count = vertexElement.count;
  const position = new Float32Array(count * 3);
  const hasColor = indices.red !== -1 && indices.green !== -1 && indices.blue !== -1;
  const hasIntensity = indices.intensity !== -1;
  const hasClassification = indices.classification !== -1;
  const color = hasColor ? new Uint8Array(count * 3) : null;
  const intensity = hasIntensity ? new Uint16Array(count) : null;
  const classification = hasClassification ? new Uint8Array(count) : null;

  // Determine if color properties are float type
  let colorIsFloat = false;
  if (hasColor) {
    const rProp = vertexElement.properties[indices.red];
    if (!rProp.isList && isFloatType(rProp.type)) {
      colorIsFloat = true;
    }
  }

  // Precompute byte offsets for each scalar property within a vertex row.
  // This avoids recomputing offsets on every point.
  const propOffsets: number[] = [];
  const props = vertexElement.properties;
  let propAccum = 0;
  let hasListProp = false;
  for (const prop of props) {
    if (prop.isList) {
      hasListProp = true;
      propOffsets.push(-1); // placeholder — handled in slow path
    } else {
      propOffsets.push(propAccum);
      propAccum += scalarByteSize(prop.type);
    }
  }
  const vertexStride = hasListProp ? -1 : propAccum;

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  if (vertexStride > 0 && !hasListProp) {
    // ── Fast path: all properties are scalar, fixed stride ──────────────
    const xProp = props[indices.x] as PlyScalarProperty;
    const yProp = props[indices.y] as PlyScalarProperty;
    const zProp = props[indices.z] as PlyScalarProperty;
    const xOff = propOffsets[indices.x];
    const yOff = propOffsets[indices.y];
    const zOff = propOffsets[indices.z];

    for (let i = 0; i < count; i++) {
      const rowStart = byteOffset + i * vertexStride;

      const x = readScalarFromView(view, rowStart + xOff, xProp.type, littleEndian);
      const y = readScalarFromView(view, rowStart + yOff, yProp.type, littleEndian);
      const z = readScalarFromView(view, rowStart + zOff, zProp.type, littleEndian);

      position[i * 3] = x;
      position[i * 3 + 1] = y;
      position[i * 3 + 2] = z;

      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;

      if (color) {
        const rProp = props[indices.red] as PlyScalarProperty;
        const gProp = props[indices.green] as PlyScalarProperty;
        const bProp = props[indices.blue] as PlyScalarProperty;
        let r = readScalarFromView(view, rowStart + propOffsets[indices.red], rProp.type, littleEndian);
        let g = readScalarFromView(view, rowStart + propOffsets[indices.green], gProp.type, littleEndian);
        let b = readScalarFromView(view, rowStart + propOffsets[indices.blue], bProp.type, littleEndian);
        if (colorIsFloat) { r *= 255; g *= 255; b *= 255; }
        color[i * 3] = Math.max(0, Math.min(255, Math.round(r)));
        color[i * 3 + 1] = Math.max(0, Math.min(255, Math.round(g)));
        color[i * 3 + 2] = Math.max(0, Math.min(255, Math.round(b)));
      }

      if (intensity) {
        const iProp = props[indices.intensity] as PlyScalarProperty;
        const rawVal = readScalarFromView(view, rowStart + propOffsets[indices.intensity], iProp.type, littleEndian);
        intensity[i] = Math.max(0, Math.min(65535, Math.round(rawVal)));
      }

      if (classification) {
        const cProp = props[indices.classification] as PlyScalarProperty;
        const rawVal = readScalarFromView(view, rowStart + propOffsets[indices.classification], cProp.type, littleEndian);
        classification[i] = Math.max(0, Math.min(255, Math.round(rawVal)));
      }
    }
  } else {
    // ── Slow path: element has list properties — parse row by row ────────
    let off = byteOffset;
    for (let i = 0; i < count; i++) {
      const rowValues: number[] = [];
      for (let p = 0; p < props.length; p++) {
        const prop = props[p];
        if (prop.isList) {
          const listCount = readScalarFromView(view, off, prop.countType, littleEndian);
          off += scalarByteSize(prop.countType);
          // Skip list values
          off += scalarByteSize(prop.valueType) * listCount;
          rowValues.push(0); // placeholder value for list properties
        } else {
          const val = readScalarFromView(view, off, prop.type, littleEndian);
          off += scalarByteSize(prop.type);
          rowValues.push(val);
        }
      }

      const x = rowValues[indices.x];
      const y = rowValues[indices.y];
      const z = rowValues[indices.z];
      position[i * 3] = x;
      position[i * 3 + 1] = y;
      position[i * 3 + 2] = z;

      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;

      if (color) {
        let r = rowValues[indices.red];
        let g = rowValues[indices.green];
        let b = rowValues[indices.blue];
        if (colorIsFloat) { r *= 255; g *= 255; b *= 255; }
        color[i * 3] = Math.max(0, Math.min(255, Math.round(r)));
        color[i * 3 + 1] = Math.max(0, Math.min(255, Math.round(g)));
        color[i * 3 + 2] = Math.max(0, Math.min(255, Math.round(b)));
      }

      if (intensity) {
        intensity[i] = Math.max(0, Math.min(65535, Math.round(rowValues[indices.intensity])));
      }

      if (classification) {
        classification[i] = Math.max(0, Math.min(255, Math.round(rowValues[indices.classification])));
      }
    }
  }

  return {
    pointCount: count,
    position,
    color,
    intensity,
    classification,
    bounds: {
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    },
  };
}

// ─── Public API ─────────────────────────────────────────────────────────────

/**
 * Parse a PLY file from a raw ArrayBuffer.
 *
 * Supports ASCII, binary little-endian, and binary big-endian PLY files
 * as produced by MeshLab, CloudCompare, Open3D, PCL, Blender, etc.
 *
 * @throws Error if the buffer is not a valid PLY file or lacks vertex xyz data.
 */
export function parsePLY(buffer: ArrayBuffer): ParsedPointCloud {
  if (buffer.byteLength < 4) {
    throw new Error('PLY parser: buffer too small to be a PLY file');
  }

  const header = parseHeader(buffer);

  if (header.format === PlyFormat.Ascii) {
    return parseAscii(buffer, header);
  }
  return parseBinary(buffer, header);
}
