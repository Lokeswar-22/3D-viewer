/**
 * Engine configuration and default factory.
 */

import { ColorMode, DEFAULT_GPU_MEMORY_BUDGET_MB, PointShape } from './types';

/**
 * Complete configuration for the PointCloudEngine.
 */
export interface EngineConfig {
  /** Target canvas element. */
  readonly canvas: HTMLCanvasElement;

  /** Maximum number of points to render per frame. */
  readonly pointBudget: number;

  /** GPU memory budget in megabytes. */
  readonly gpuMemoryBudget: number;

  /** Maximum concurrent chunk network/load requests. */
  readonly maxConcurrentLoads: number;

  /** Maximum bytes uploaded to GPU per frame. */
  readonly maxUploadBytesPerFrame: number;

  /** Base point size in pixels. */
  readonly pointSize: number;

  /** Enable distance-based point size attenuation. */
  readonly pointSizeAttenuation: boolean;

  /** Active colour mode. */
  readonly colorMode: ColorMode;

  /** Point rendering shape. */
  readonly pointShape: PointShape;

  /** Fixed colour used with ColorMode.SingleColor (RGB, each 0-1). */
  readonly fixedColor: readonly [number, number, number];

  /** Elevation colour range [min, max]. null = auto-detect from data. */
  readonly elevationRange: readonly [number, number] | null;

  /** LRU chunk cache capacity (number of entries). */
  readonly chunkCacheSize: number;

  /** Screen-space error threshold for LOD decisions. */
  readonly sseThreshold: number;

  /** Enable view-frustum culling during traversal. */
  readonly frustumCulling: boolean;

  /** Background clear colour (RGBA, each 0-1). */
  readonly clearColor: readonly [number, number, number, number];

  /** Device pixel ratio override. null = use window.devicePixelRatio. */
  readonly devicePixelRatio: number | null;

  /** Enable Eye-Dome Lighting post-processing. */
  readonly edlEnabled: boolean;

  /** EDL shading strength. */
  readonly edlStrength: number;

  /** EDL sampling radius in pixels. */
  readonly edlRadius: number;

  /** Dataset point spacing for adaptive sizing (0 = auto-computed from dataset). */
  readonly spacing: number;
}

/**
 * Returns a fully-populated EngineConfig with sensible defaults.
 * The caller must supply at least `canvas`.
 */
export function createDefaultConfig(canvas: HTMLCanvasElement): EngineConfig {
  return {
    canvas,
    pointBudget: 5_000_000,
    gpuMemoryBudget: DEFAULT_GPU_MEMORY_BUDGET_MB,
    maxConcurrentLoads: 4,
    maxUploadBytesPerFrame: 16 * 1024 * 1024, // 16 MB
    pointSize: 0.01,
    pointSizeAttenuation: true,
    colorMode: ColorMode.RGB,
    pointShape: PointShape.Circle,
    fixedColor: [1, 1, 1],
    elevationRange: null,
    chunkCacheSize: 256,
    sseThreshold: 0.5,
    frustumCulling: true,
    clearColor: [0.1, 0.1, 0.1, 1.0],
    devicePixelRatio: null,
    edlEnabled: false,
    edlStrength: 1.4,
    edlRadius: 1.4,
    spacing: 0.0,
  };
}

/**
 * Merge a partial user config into the defaults.
 */
export function mergeConfig(
  partial: Partial<EngineConfig> & { canvas: HTMLCanvasElement },
): EngineConfig {
  const defaults = createDefaultConfig(partial.canvas);
  return { ...defaults, ...partial };
}
