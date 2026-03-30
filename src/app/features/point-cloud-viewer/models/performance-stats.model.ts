/**
 * Performance statistics snapshot for Angular consumption.
 */

export interface StatsSnapshot {
  readonly fps: number;
  readonly frameTimeMs: number;
  readonly visibleNodeCount: number;
  readonly loadedNodeCount: number;
  readonly totalResidentPoints: number;
  readonly pointBudget: number;
  readonly pointBudgetUsage: number;
  readonly activeRequestCount: number;
  readonly estimatedGpuMemoryMb: number;
  readonly gpuMemoryBudgetMb: number;
  readonly cameraPosition: readonly [number, number, number];
  readonly cameraTarget: readonly [number, number, number];
  readonly currentColorMode: number;
}

export const DEFAULT_STATS: StatsSnapshot = {
  fps: 0,
  frameTimeMs: 0,
  visibleNodeCount: 0,
  loadedNodeCount: 0,
  totalResidentPoints: 0,
  pointBudget: 0,
  pointBudgetUsage: 0,
  activeRequestCount: 0,
  estimatedGpuMemoryMb: 0,
  gpuMemoryBudgetMb: 0,
  cameraPosition: [0, 0, 0],
  cameraTarget: [0, 0, 0],
  currentColorMode: 0,
};
