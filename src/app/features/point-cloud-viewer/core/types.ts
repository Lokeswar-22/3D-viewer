/**
 * Core enums and type aliases used throughout the point cloud engine.
 */

export const enum ColorMode {
  RGB = 0,
  Elevation = 1,
  Intensity = 2,
  Classification = 3,
  SingleColor = 4,
}

export const enum PointShape {
  Square = 0,
  Circle = 1,
}

export const enum NodeLifecycle {
  Empty = 'empty',
  Queued = 'queued',
  Loading = 'loading',
  Loaded = 'loaded',
  Uploaded = 'uploaded',
  Visible = 'visible',
  Evicted = 'evicted',
}

/** Column-major 4×4 matrix backed by Float32Array (16 elements). */
export type Mat4 = Float32Array;

/** 3-component vector backed by Float32Array. */
export type Vec3 = Float32Array;

/** 4-component vector backed by Float32Array. */
export type Vec4 = Float32Array;

/** Octree node key — path string such as "r", "r0", "r03". */
export type NodeKey = string;

/** Maximum number of user-defined clip planes supported by the shader. */
export const MAX_CLIP_PLANES = 6;

/** Default point budget (number of points rendered per frame). */
export const DEFAULT_POINT_BUDGET = 2_000_000;

/** Default GPU memory budget in megabytes. */
export const DEFAULT_GPU_MEMORY_BUDGET_MB = 512;
