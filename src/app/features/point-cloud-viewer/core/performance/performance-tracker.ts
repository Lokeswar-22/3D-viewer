/**
 * Aggregates all performance metrics into a StatsSnapshot.
 */

import type { FrameTimer } from './frame-timer';
import type { VisibleSet } from '../scene/visible-set';
import type { MemoryTracker } from '../gpu/memory-tracker';
import type { ChunkLoader } from '../data/chunk-loader';
import type { Camera } from '../camera/camera';
import type { EngineConfig } from '../engine-config';
import type { SceneGraph } from '../scene/scene-graph';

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

export class PerformanceTracker {
  private _snapshot: StatsSnapshot | null = null;

  /**
   * Record a snapshot of the current frame's performance metrics.
   */
  record(
    timer: FrameTimer,
    visibleSet: VisibleSet,
    memoryTracker: MemoryTracker,
    chunkLoader: ChunkLoader,
    camera: Camera,
    config: EngineConfig,
    sceneGraph: SceneGraph,
  ): void {
    const loadedNodes = sceneGraph.getLoadedNodes();
    let totalResidentPoints = 0;
    for (const node of loadedNodes) {
      totalResidentPoints += node.hierarchyInfo.pointCount;
    }

    this._snapshot = {
      fps: timer.fps,
      frameTimeMs: timer.smoothDeltaMs,
      visibleNodeCount: visibleSet.nodes.length,
      loadedNodeCount: loadedNodes.length,
      totalResidentPoints,
      pointBudget: config.pointBudget,
      pointBudgetUsage: config.pointBudget > 0
        ? visibleSet.totalPoints / config.pointBudget
        : 0,
      activeRequestCount: chunkLoader.activeRequestCount,
      estimatedGpuMemoryMb: memoryTracker.usageMb,
      gpuMemoryBudgetMb: memoryTracker.budgetMb,
      cameraPosition: [
        camera.position[0],
        camera.position[1],
        camera.position[2],
      ],
      cameraTarget: [
        camera.target[0],
        camera.target[1],
        camera.target[2],
      ],
      currentColorMode: config.colorMode as number,
    };
  }

  /**
   * Get the most recently recorded snapshot.
   */
  getSnapshot(): StatsSnapshot {
    if (this._snapshot) {
      return this._snapshot;
    }
    // Return zeroed snapshot before first frame
    return {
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
  }
}
