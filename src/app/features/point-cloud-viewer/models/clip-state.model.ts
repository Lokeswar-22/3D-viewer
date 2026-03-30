/**
 * Clipping configuration types.
 */

export interface ClipBoxConfig {
  enabled: boolean;
  min: [number, number, number];
  max: [number, number, number];
  mode: 'inside' | 'outside';
}

export interface ClipPlaneConfig {
  enabled: boolean;
  normal: [number, number, number];
  distance: number;
}

export interface ClipConfig {
  box: ClipBoxConfig;
  planes: ClipPlaneConfig[];
}
