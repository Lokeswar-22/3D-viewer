/**
 * PointCloudEngine — the composition root that wires every subsystem together.
 *
 * This is the single public facade of the engine. Angular components interact
 * with the point cloud viewer exclusively through this class.
 */

import {
  type NodeKey,
  ColorMode,
  PointShape,
  NodeLifecycle,
} from './types';
import { type EngineConfig, mergeConfig } from './engine-config';
import type { IDisposable } from './utils/disposable';
import { TypedEventEmitter } from './utils/event-emitter';
import { vec3 } from './utils/math';
import { aabbCenter, aabbRadius } from './utils/aabb';

import { Camera } from './camera/camera';
import { OrbitalController } from './camera/orbital-controller';

import { SceneGraph } from './scene/scene-graph';
import { type VisibleSet, createVisibleSet } from './scene/visible-set';

import { FrameTimer } from './performance/frame-timer';
import { PerformanceTracker, type StatsSnapshot } from './performance/performance-tracker';

import { buildRenderState, type RenderState } from './render/render-state';
import { DrawBatch, type DrawCommand } from './render/draw-batch';
import { WebGL2Pipeline } from './render/webgl2-pipeline';

import { GpuResourceManager } from './gpu/gpu-resource-manager';
import { BufferUploadScheduler } from './gpu/buffer-upload-scheduler';

import type { DatasetAdapter, DatasetMetadata } from './data/dataset-adapter';
import { ChunkLoader } from './data/chunk-loader';
import { ChunkCache } from './data/chunk-cache';

import { traverseOctree } from './lod/octree-traversal';
import { enforcePointBudget } from './lod/point-budget';

import { ClipManager } from './clipping/clip-state';
import type { ClipPlaneState } from './clipping/clip-plane';
import type { ClipBoxState } from './clipping/clip-box';

import { type PickRequest, type PickResult, pick } from './picking/picker';
import { mat4 } from './utils/math';

// ─── Event types ──────────────────────────────────────────────────────────────

export type EngineEvents = {
  [key: string]: unknown;
  frame: StatsSnapshot;
  pick: PickResult;
  error: { source: string; error: Error };
};

// ─── Engine ───────────────────────────────────────────────────────────────────

export class PointCloudEngine implements IDisposable {
  readonly events = new TypedEventEmitter<EngineEvents>();

  // Subsystems
  private _config: EngineConfig;
  private readonly _camera: Camera;
  private readonly _controller: OrbitalController;
  private readonly _sceneGraph: SceneGraph;
  private readonly _pipeline: WebGL2Pipeline;
  private readonly _gpuResourceManager: GpuResourceManager;
  private readonly _uploadScheduler: BufferUploadScheduler;
  private readonly _chunkLoader: ChunkLoader;
  private readonly _chunkCache: ChunkCache;
  private readonly _clipManager: ClipManager;
  private readonly _frameTimer: FrameTimer;
  private readonly _perfTracker: PerformanceTracker;
  private readonly _drawBatch: DrawBatch;
  private readonly _identityMatrix: Float32Array;

  // State
  private _adapter: DatasetAdapter | null = null;
  private _metadata: DatasetMetadata | null = null;
  private _rafId: number | null = null;
  private _frameNumber = 0;
  private _running = false;
  private _lastTimestamp = 0;
  private _visibleSet: VisibleSet;
  private _autoElevationRange: [number, number] | null = null;
  private _elevationAxis = 1; // 0=Y, 1=Z (default Z for LiDAR)
  private _renderState: RenderState | null = null;
  private _spacing = 0;

  constructor(partial: Partial<EngineConfig> & { canvas: HTMLCanvasElement }) {
    this._config = mergeConfig(partial);

    // Camera
    this._camera = new Camera();
    this._controller = new OrbitalController(this._camera);

    // Scene
    this._sceneGraph = new SceneGraph();
    this._visibleSet = createVisibleSet([], 0);

    // Performance
    this._frameTimer = new FrameTimer();
    this._perfTracker = new PerformanceTracker();

    // Rendering
    this._pipeline = new WebGL2Pipeline();
    this._drawBatch = new DrawBatch();
    this._identityMatrix = new Float32Array(16);
    mat4.identity(this._identityMatrix);

    // GPU resources
    this._gpuResourceManager = new GpuResourceManager(this._config.gpuMemoryBudget);
    this._uploadScheduler = new BufferUploadScheduler();

    // Data
    this._chunkCache = new ChunkCache(this._config.chunkCacheSize);
    this._chunkLoader = new ChunkLoader(this._config.maxConcurrentLoads, this._chunkCache);

    // Clipping
    this._clipManager = new ClipManager();

    // Init WebGL
    try {
      this._pipeline.init(this._config.canvas, this._config);
      const dpr = this._config.devicePixelRatio ?? window.devicePixelRatio;
      const w = this._config.canvas.clientWidth * dpr;
      const h = this._config.canvas.clientHeight * dpr;
      this._config.canvas.width = w;
      this._config.canvas.height = h;
      this._pipeline.resize(w, h, dpr);
      this._camera.aspect = w / h;
      this._camera.screenHeight = h;
      this._camera.update();
    } catch (err) {
      this.events.emit('error', {
        source: 'WebGL2Pipeline.init',
        error: err instanceof Error ? err : new Error(String(err)),
      });
    }

    // Attach controls
    this._controller.attach(this._config.canvas);

    // Bind the tick function
    this.tick = this.tick.bind(this);
  }

  // ─── Reset (for loading new datasets) ─────────────────────────────────────

  /**
   * Reset the engine state so a new dataset can be loaded.
   * Stops the render loop, releases GPU resources, clears the scene graph and
   * chunk cache, disposes the old adapter, and resets the chunk loader.
   * The WebGL pipeline, camera, and controller are preserved for reuse.
   */
  reset(): void {
    // Stop the render loop
    this.stop();

    // Release all GPU resources for currently loaded nodes
    const gl = this._pipeline.gl;
    if (gl) {
      for (const node of this._sceneGraph.getAllNodes()) {
        if (node.gpuState) {
          this._gpuResourceManager.releaseNodeBuffers(gl, node);
        }
      }
    }

    // Clear the upload scheduler's pending queue
    this._uploadScheduler.clear();

    // Clear the scene graph (preserves the object for reuse)
    this._sceneGraph.clear();

    // Clear the chunk cache
    this._chunkCache.clear();

    // Reset the chunk loader (aborts in-flight requests, clears queue)
    this._chunkLoader.reset();

    // Dispose the old adapter
    this._adapter?.dispose();
    this._adapter = null;
    this._metadata = null;

    // Reset frame state
    this._visibleSet = createVisibleSet([], 0);
    this._autoElevationRange = null;
    this._renderState = null;
    this._frameNumber = 0;
    this._spacing = 0;
  }

  // ─── Dataset loading ──────────────────────────────────────────────────────

  /**
   * Load a dataset from the given adapter. Fetches metadata and hierarchy,
   * constructs the scene graph, and fits the camera to the dataset bounds.
   */
  async loadDataset(adapter: DatasetAdapter): Promise<void> {
    this._adapter = adapter;
    this._chunkLoader.setAdapter(adapter);

    try {
      this._metadata = await adapter.getMetadata();
      const hierarchy = await adapter.getHierarchy(this._metadata.rootNodeKey);
      this._sceneGraph.buildFromHierarchy(hierarchy);

      // Store spacing from metadata
      this._spacing = this._metadata.spacing;

      // Compute auto elevation range from bounding box
      // Use the axis with the largest extent as elevation (handles Y-up and Z-up)
      const bb = this._metadata.boundingBox;
      const extentY = bb.max[1] - bb.min[1];
      const extentZ = bb.max[2] - bb.min[2];
      if (extentZ >= extentY) {
        // Z-up (common for LAS/LiDAR)
        this._autoElevationRange = [bb.min[2], bb.max[2]];
        this._elevationAxis = 1;
      } else {
        // Y-up
        this._autoElevationRange = [bb.min[1], bb.max[1]];
        this._elevationAxis = 0;
      }

      // Fit camera to bounding box
      this._fitCameraToBounds();
    } catch (err) {
      this.events.emit('error', {
        source: 'loadDataset',
        error: err instanceof Error ? err : new Error(String(err)),
      });
    }
  }

  // ─── Render loop ──────────────────────────────────────────────────────────

  /**
   * Start the animation loop.
   */
  start(): void {
    if (this._running) return;
    this._running = true;
    this._lastTimestamp = performance.now();
    this._rafId = requestAnimationFrame(this.tick);
  }

  /**
   * Stop the animation loop.
   */
  stop(): void {
    this._running = false;
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  /**
   * Main frame function. Orchestrates the full frame pipeline.
   */
  tick(timestamp: number): void {
    if (!this._running) return;
    this._rafId = requestAnimationFrame(this.tick);

    try {
      // 1. Frame timing
      this._frameTimer.begin();
      const dt = (timestamp - this._lastTimestamp) * 0.001; // seconds
      this._lastTimestamp = timestamp;
      this._frameNumber++;

      // 2. Update controller and camera
      this._controller.update(dt);
      this._camera.update();

      // 3. LOD traversal -> visible set
      if (this._sceneGraph.root) {
        this._visibleSet = traverseOctree(
          this._sceneGraph,
          this._camera,
          this._config.pointBudget,
          this._config.sseThreshold,
          this._config.frustumCulling,
          this._frameNumber,
        );

        // Point budget enforcement
        this._visibleSet = enforcePointBudget(
          this._visibleSet,
          this._config.pointBudget,
        );
      } else {
        this._visibleSet = createVisibleSet([], this._frameNumber);
      }

      // 4. Schedule chunk loading for visible nodes that lack data
      const needLoading = this._visibleSet.nodes.filter(
        (n) =>
          n.lifecycle === NodeLifecycle.Empty ||
          n.lifecycle === NodeLifecycle.Queued,
      );
      if (needLoading.length > 0) {
        this._chunkLoader.schedule(needLoading);
      }
      this._chunkLoader.processQueue();

      // Cancel loads for nodes no longer visible
      const visibleKeys = new Set<NodeKey>();
      for (const n of this._visibleSet.nodes) {
        visibleKeys.add(n.key);
      }
      this._chunkLoader.cancelUnneeded(visibleKeys);

      // 5. Upload loaded chunks to GPU (throttled)
      const gl = this._pipeline.gl;
      if (gl) {
        // Find nodes that are loaded but not yet uploaded
        for (const node of this._visibleSet.nodes) {
          if (node.lifecycle === NodeLifecycle.Loaded && node.chunkData && !node.gpuState) {
            this._uploadScheduler.schedule(node);
          }
        }
        this._uploadScheduler.uploadPending(
          gl,
          this._config.maxUploadBytesPerFrame,
          this._gpuResourceManager,
        );
      }

      // 6. Build RenderState
      this._renderState = buildRenderState(
        this._camera,
        this._config,
        this._clipManager,
        this._autoElevationRange,
        this._spacing,
        this._elevationAxis,
      );

      // 7. Begin frame
      this._pipeline.beginFrame(this._renderState);

      // 8. Build DrawBatch from visible nodes with GPU state
      this._drawBatch.clear();
      let nodeIndex = 0;
      for (const node of this._visibleSet.nodes) {
        if (node.gpuState && node.gpuState.vao) {
          const cmd: DrawCommand = {
            vao: node.gpuState.vao as WebGLVertexArrayObject,
            pointCount: node.hierarchyInfo.pointCount,
            nodeIndex,
            modelMatrix: this._identityMatrix,
          };
          this._drawBatch.add(cmd);
          node.lifecycle = NodeLifecycle.Visible;
        }
        nodeIndex++;
      }

      // 9. Draw
      this._pipeline.drawBatch(this._drawBatch);

      // 10. End frame
      this._pipeline.endFrame();

      // 11. Performance tracking
      this._frameTimer.end();
      this._perfTracker.record(
        this._frameTimer,
        this._visibleSet,
        this._gpuResourceManager.memoryTracker,
        this._chunkLoader,
        this._camera,
        this._config,
        this._sceneGraph,
      );

      // 12. Emit frame event
      this.events.emit('frame', this._perfTracker.getSnapshot());
    } catch (err) {
      this.events.emit('error', {
        source: 'tick',
        error: err instanceof Error ? err : new Error(String(err)),
      });
    }
  }

  // ─── Viewport ─────────────────────────────────────────────────────────────

  /**
   * Resize the viewport. Call when the canvas container size changes.
   */
  resize(width: number, height: number): void {
    const dpr = this._config.devicePixelRatio ?? window.devicePixelRatio;
    const w = Math.floor(width * dpr);
    const h = Math.floor(height * dpr);
    this._config.canvas.width = w;
    this._config.canvas.height = h;
    this._pipeline.resize(w, h, dpr);
    this._camera.aspect = w / h;
    this._camera.screenHeight = h;
  }

  // ─── Configuration setters ────────────────────────────────────────────────

  setColorMode(mode: ColorMode | number): void {
    this._config = { ...this._config, colorMode: mode as ColorMode };
  }

  setPointSize(size: number): void {
    this._config = { ...this._config, pointSize: size };
  }

  setPointBudget(budget: number): void {
    this._config = { ...this._config, pointBudget: budget };
  }

  setPointShape(shape: PointShape | number): void {
    this._config = { ...this._config, pointShape: shape as PointShape };
  }

  setFixedColor(color: readonly [number, number, number]): void {
    this._config = { ...this._config, fixedColor: color };
  }

  setPointSizeAttenuation(enabled: boolean): void {
    this._config = { ...this._config, pointSizeAttenuation: enabled };
  }

  setEdlEnabled(enabled: boolean): void {
    this._config = { ...this._config, edlEnabled: enabled };
  }

  setEdlStrength(strength: number): void {
    this._config = { ...this._config, edlStrength: strength };
  }

  setEdlRadius(radius: number): void {
    this._config = { ...this._config, edlRadius: radius };
  }

  setSseThreshold(threshold: number): void {
    this._config = { ...this._config, sseThreshold: threshold };
  }

  setClearColor(r: number, g: number, b: number): void {
    this._config = { ...this._config, clearColor: [r, g, b, 1.0] };
  }

  // ─── Clipping ─────────────────────────────────────────────────────────────

  setClipBox(box: ClipBoxState | null): void {
    this._clipManager.setBox(box);
  }

  setClipPlanes(planes: ClipPlaneState[]): void {
    this._clipManager.planes = planes;
  }

  resetClipping(): void {
    this._clipManager.resetAll();
  }

  // ─── Camera ───────────────────────────────────────────────────────────────

  /**
   * Reset the camera view to fit the dataset bounding box.
   */
  resetView(): void {
    this._fitCameraToBounds();
  }

  // ─── Picking ──────────────────────────────────────────────────────────────

  async pick(request: PickRequest): Promise<PickResult> {
    if (!this._renderState) {
      return { hit: false };
    }
    const result = await pick(
      request,
      this._visibleSet,
      this._pipeline,
      this._sceneGraph,
      this._renderState,
      this._drawBatch,
      this._camera,
    );
    this.events.emit('pick', result);
    return result;
  }

  // ─── Accessors ────────────────────────────────────────────────────────────

  get config(): EngineConfig {
    return this._config;
  }

  get stats(): StatsSnapshot {
    return this._perfTracker.getSnapshot();
  }

  get camera(): Camera {
    return this._camera;
  }

  get controller(): OrbitalController {
    return this._controller;
  }

  get isRunning(): boolean {
    return this._running;
  }

  // ─── Disposal ─────────────────────────────────────────────────────────────

  dispose(): void {
    this.stop();
    this._controller.dispose();
    this._chunkLoader.dispose();
    this._adapter?.dispose();
    this._gpuResourceManager.dispose();
    this._pipeline.dispose();
    this._sceneGraph.dispose();
    this._chunkCache.clear();
    this.events.removeAllListeners();
  }

  // ─── Internal helpers ─────────────────────────────────────────────────────

  /**
   * Position the camera to see the whole dataset bounding box.
   */
  private _fitCameraToBounds(): void {
    if (!this._metadata) return;

    const bb = this._metadata.boundingBox;
    const center = vec3.create();
    aabbCenter(bb, center);
    const radius = aabbRadius(bb);

    // Position camera at 2 * radius from centre, looking at centre
    const distance = radius * 2;
    vec3.set(this._camera.target, center[0], center[1], center[2]);
    vec3.set(
      this._camera.position,
      center[0],
      center[1] + distance * 0.3,
      center[2] + distance,
    );
    vec3.set(this._camera.up, 0, 1, 0);

    // Adjust near/far to encompass the scene
    this._camera.near = Math.max(0.01, radius * 0.001);
    this._camera.far = radius * 20;

    this._camera.update();
    this._controller.syncFromCamera();
  }
}
