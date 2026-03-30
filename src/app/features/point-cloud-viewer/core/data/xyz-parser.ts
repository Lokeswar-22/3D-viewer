/**
 * Parser for text-based point cloud formats (XYZ, PTS, TXT).
 *
 * Each non-comment, non-blank line represents a single point.
 * The parser auto-detects the column layout from the first data line:
 *
 *   3 cols:  X Y Z
 *   4 cols:  X Y Z Intensity
 *   6 cols:  X Y Z R G B
 *   7 cols:  X Y Z R G B A           (alpha discarded)
 *            X Y Z Intensity R G B   (auto-detected)
 *            X Y Z R G B Intensity   (auto-detected)
 *   9 cols:  X Y Z NX NY NZ R G B   (normals discarded)
 *
 * PTS format quirk: the first line may be a bare integer (point count) — detected and skipped.
 * Comment lines starting with //, #, or % are skipped.
 * Both space and tab delimiters are handled.
 * RGB range auto-detection: if all values are <= 1.0 and look like floats, they are scaled by 255.
 */

import type { ParsedPointCloud } from './ply-parser';

export type { ParsedPointCloud };

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Layout enum to avoid string comparisons in the hot loop. */
const enum Layout {
  XYZ = 0,
  XYZ_I = 1,
  XYZ_RGB = 2,
  XYZ_RGBA = 3,
  XYZ_I_RGB = 4,
  XYZ_RGB_I = 5,
  XYZ_NX_NY_NZ_RGB = 6,
}

/**
 * Heuristic: given a 7-column row, decide whether it is
 *   X Y Z I R G B   or   X Y Z R G B I   or   X Y Z R G B A.
 *
 * Strategy:
 *  - If col[3] is very large (> 255) it is likely intensity → XYZ_I_RGB
 *  - If col[6] is very large (> 255) it is likely intensity → XYZ_RGB_I
 *  - If col[6] <= 1 and cols 3-5 are all <= 1 → all look like floats, treat as XYZ_RGBA
 *  - Otherwise use column-value ranges across the first N sample lines to make a decision.
 *
 * We check a sample of data lines to improve reliability.
 */
function detect7ColLayout(sampleLines: string[][]): Layout {
  let col3MaxAbove255 = false;
  let col6MaxAbove255 = false;
  let col3to5AllLte1 = true;
  let col6AllLte1 = true;

  for (const tokens of sampleLines) {
    if (tokens.length < 7) continue;
    const v3 = parseFloat(tokens[3]);
    const v4 = parseFloat(tokens[4]);
    const v5 = parseFloat(tokens[5]);
    const v6 = parseFloat(tokens[6]);

    if (v3 > 255) col3MaxAbove255 = true;
    if (v6 > 255) col6MaxAbove255 = true;
    if (v3 > 1 || v4 > 1 || v5 > 1) col3to5AllLte1 = false;
    if (v6 > 1) col6AllLte1 = false;
  }

  // If col 3 has values > 255, it is likely intensity
  if (col3MaxAbove255) return Layout.XYZ_I_RGB;
  // If col 6 has values > 255, it is likely intensity
  if (col6MaxAbove255) return Layout.XYZ_RGB_I;

  // If cols 3-5 are all <= 1 and col 6 <= 1 → likely X Y Z R G B A with float colors
  if (col3to5AllLte1 && col6AllLte1) return Layout.XYZ_RGBA;

  // Default heuristic: if cols 3-5 look like 0-255 color values and col 6 is small,
  // treat as XYZ_RGB_A (alpha). If col 3 looks small but col 6 doesn't, try XYZ_I_RGB.
  // Final fallback: X Y Z R G B A (most common 7-column layout).
  return Layout.XYZ_RGBA;
}

function isComment(line: string): boolean {
  return line.startsWith('//') || line.startsWith('#') || line.startsWith('%');
}

function tokenize(line: string): string[] {
  return line.split(/[\s,;]+/).filter(t => t.length > 0);
}

/** Check whether a string looks like a bare integer (PTS point-count header). */
function isBareInteger(line: string): boolean {
  return /^\d+$/.test(line.trim());
}

// ─── Public API ─────────────────────────────────────────────────────────────

/**
 * Parse a text-based point cloud file (XYZ / PTS / TXT).
 *
 * @param text The full file content as a string.
 * @returns A ParsedPointCloud with position, optional color/intensity/classification, and bounds.
 * @throws Error if the file contains no parseable points.
 */
export function parseXYZ(text: string): ParsedPointCloud {
  // Split into lines and filter out comments / blanks
  const rawLines = text.split(/\r?\n/);
  const dataLines: string[] = [];
  let skippedFirst = false;

  for (let i = 0; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    if (trimmed.length === 0) continue;
    if (isComment(trimmed)) continue;

    // PTS: the very first non-comment line might be a bare point count
    if (!skippedFirst) {
      skippedFirst = true;
      if (isBareInteger(trimmed)) continue; // skip PTS header line
    }

    dataLines.push(trimmed);
  }

  if (dataLines.length === 0) {
    throw new Error('XYZ parser: file contains no data lines');
  }

  // Determine column count from the first data line
  const firstTokens = tokenize(dataLines[0]);
  const colCount = firstTokens.length;

  if (colCount < 3) {
    throw new Error(`XYZ parser: expected at least 3 columns, got ${colCount}`);
  }

  // Detect layout
  let layout: Layout;
  switch (colCount) {
    case 3:
      layout = Layout.XYZ;
      break;
    case 4:
      layout = Layout.XYZ_I;
      break;
    case 6:
      layout = Layout.XYZ_RGB;
      break;
    case 7: {
      // Need to sample lines to disambiguate
      const sampleCount = Math.min(100, dataLines.length);
      const samples: string[][] = [];
      for (let i = 0; i < sampleCount; i++) {
        samples.push(tokenize(dataLines[i]));
      }
      layout = detect7ColLayout(samples);
      break;
    }
    case 9:
      layout = Layout.XYZ_NX_NY_NZ_RGB;
      break;
    default:
      // For 5 columns: treat as X Y Z I <something> — take first 4
      // For 8+ columns: treat as X Y Z ... R G B with color in cols colCount-3..colCount-1
      if (colCount === 5) {
        layout = Layout.XYZ_I;
      } else if (colCount >= 8) {
        // Best guess: X Y Z ... followed by extra data ... with R G B as last 3
        // This is a common layout in extended formats.
        layout = Layout.XYZ_NX_NY_NZ_RGB;
      } else {
        layout = Layout.XYZ;
      }
      break;
  }

  // Determine which attributes we will extract
  const hasColor = layout === Layout.XYZ_RGB
    || layout === Layout.XYZ_RGBA
    || layout === Layout.XYZ_I_RGB
    || layout === Layout.XYZ_RGB_I
    || layout === Layout.XYZ_NX_NY_NZ_RGB;

  const hasIntensity = layout === Layout.XYZ_I
    || layout === Layout.XYZ_I_RGB
    || layout === Layout.XYZ_RGB_I;

  // Pre-allocate arrays at the full data-line count (we may parse fewer if some lines are malformed)
  const maxCount = dataLines.length;
  const position = new Float32Array(maxCount * 3);
  const color = hasColor ? new Uint8Array(maxCount * 3) : null;
  const intensity = hasIntensity ? new Uint16Array(maxCount) : null;

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  // First pass: parse all points, collecting color values to detect float-range later
  // For performance, we track whether we have seen any color value > 1 as we go.
  let anyColorAbove1 = false;
  let parsed = 0;

  // Temporary color storage as floats (before we know the range)
  const colorTempR = hasColor ? new Float32Array(maxCount) : null;
  const colorTempG = hasColor ? new Float32Array(maxCount) : null;
  const colorTempB = hasColor ? new Float32Array(maxCount) : null;

  for (let i = 0; i < dataLines.length; i++) {
    const tokens = tokenize(dataLines[i]);
    // Skip lines that don't have enough columns
    if (tokens.length < 3) continue;

    const x = parseFloat(tokens[0]);
    const y = parseFloat(tokens[1]);
    const z = parseFloat(tokens[2]);

    if (!isFinite(x) || !isFinite(y) || !isFinite(z)) continue;

    position[parsed * 3] = x;
    position[parsed * 3 + 1] = y;
    position[parsed * 3 + 2] = z;

    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;

    switch (layout) {
      case Layout.XYZ:
        break;

      case Layout.XYZ_I:
        if (intensity && tokens.length >= 4) {
          intensity[parsed] = Math.max(0, Math.min(65535, Math.round(parseFloat(tokens[3]))));
        }
        break;

      case Layout.XYZ_RGB:
        if (colorTempR && colorTempG && colorTempB && tokens.length >= 6) {
          const r = parseFloat(tokens[3]);
          const g = parseFloat(tokens[4]);
          const b = parseFloat(tokens[5]);
          colorTempR[parsed] = r;
          colorTempG[parsed] = g;
          colorTempB[parsed] = b;
          if (r > 1 || g > 1 || b > 1) anyColorAbove1 = true;
        }
        break;

      case Layout.XYZ_RGBA:
        if (colorTempR && colorTempG && colorTempB && tokens.length >= 7) {
          const r = parseFloat(tokens[3]);
          const g = parseFloat(tokens[4]);
          const b = parseFloat(tokens[5]);
          // tokens[6] is alpha — discarded
          colorTempR[parsed] = r;
          colorTempG[parsed] = g;
          colorTempB[parsed] = b;
          if (r > 1 || g > 1 || b > 1) anyColorAbove1 = true;
        }
        break;

      case Layout.XYZ_I_RGB:
        if (tokens.length >= 7) {
          if (intensity) {
            intensity[parsed] = Math.max(0, Math.min(65535, Math.round(parseFloat(tokens[3]))));
          }
          if (colorTempR && colorTempG && colorTempB) {
            const r = parseFloat(tokens[4]);
            const g = parseFloat(tokens[5]);
            const b = parseFloat(tokens[6]);
            colorTempR[parsed] = r;
            colorTempG[parsed] = g;
            colorTempB[parsed] = b;
            if (r > 1 || g > 1 || b > 1) anyColorAbove1 = true;
          }
        }
        break;

      case Layout.XYZ_RGB_I:
        if (tokens.length >= 7) {
          if (colorTempR && colorTempG && colorTempB) {
            const r = parseFloat(tokens[3]);
            const g = parseFloat(tokens[4]);
            const b = parseFloat(tokens[5]);
            colorTempR[parsed] = r;
            colorTempG[parsed] = g;
            colorTempB[parsed] = b;
            if (r > 1 || g > 1 || b > 1) anyColorAbove1 = true;
          }
          if (intensity) {
            intensity[parsed] = Math.max(0, Math.min(65535, Math.round(parseFloat(tokens[6]))));
          }
        }
        break;

      case Layout.XYZ_NX_NY_NZ_RGB:
        // cols 3-5 are normals (ignored), cols 6-8 are R G B
        if (colorTempR && colorTempG && colorTempB && tokens.length >= 9) {
          const r = parseFloat(tokens[6]);
          const g = parseFloat(tokens[7]);
          const b = parseFloat(tokens[8]);
          colorTempR[parsed] = r;
          colorTempG[parsed] = g;
          colorTempB[parsed] = b;
          if (r > 1 || g > 1 || b > 1) anyColorAbove1 = true;
        }
        break;
    }

    parsed++;
  }

  if (parsed === 0) {
    throw new Error('XYZ parser: no valid points could be parsed');
  }

  // Convert temporary color floats to Uint8, scaling from [0,1] if needed
  if (color && colorTempR && colorTempG && colorTempB) {
    const scale = anyColorAbove1 ? 1 : 255;
    for (let i = 0; i < parsed; i++) {
      color[i * 3] = Math.max(0, Math.min(255, Math.round(colorTempR[i] * scale)));
      color[i * 3 + 1] = Math.max(0, Math.min(255, Math.round(colorTempG[i] * scale)));
      color[i * 3 + 2] = Math.max(0, Math.min(255, Math.round(colorTempB[i] * scale)));
    }
  }

  // Trim arrays if we parsed fewer points than allocated
  const trimmedPosition = parsed < maxCount ? position.subarray(0, parsed * 3) : position;
  const trimmedColor = color ? (parsed < maxCount ? color.subarray(0, parsed * 3) : color) : null;
  const trimmedIntensity = intensity ? (parsed < maxCount ? intensity.subarray(0, parsed) : intensity) : null;

  return {
    pointCount: parsed,
    position: trimmedPosition,
    color: trimmedColor,
    intensity: trimmedIntensity,
    classification: null,
    bounds: {
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    },
  };
}
