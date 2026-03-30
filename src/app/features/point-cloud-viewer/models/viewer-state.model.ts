/**
 * UI-layer state types for the point cloud viewer.
 *
 * Note: ColorMode and PointShape are duplicated here as regular enums
 * because the core types use `const enum` which cannot be re-exported.
 * The numeric values are kept in sync with core/types.ts.
 */

export enum ColorMode {
  RGB = 0,
  Elevation = 1,
  Intensity = 2,
  Classification = 3,
  SingleColor = 4,
}

export enum PointShape {
  Square = 0,
  Circle = 1,
}

export interface RenderSettings {
  readonly pointSize: number;
  readonly pointShape: PointShape;
  readonly colorMode: ColorMode;
  readonly fixedColor: [number, number, number];
  readonly pointSizeAttenuation: boolean;
  readonly backgroundColor: string;
}

export interface CameraState {
  readonly position: [number, number, number];
  readonly target: [number, number, number];
}
