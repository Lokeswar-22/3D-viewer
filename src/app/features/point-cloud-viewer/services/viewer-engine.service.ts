/**
 * Manages the PointCloudEngine lifecycle and bridges signals to engine API calls.
 */

import { Injectable, DestroyRef, Injector, effect, inject } from '@angular/core';
import { ViewerStateService } from './viewer-state.service';
import { PointCloudEngine } from '../core/engine';
import { MockDatasetAdapter } from '../core/data/mock-dataset-adapter';
import type { DatasetAdapter } from '../core/data/dataset-adapter';
import type { StatsSnapshot } from '../core/performance/performance-tracker';

@Injectable()
export class ViewerEngineService {
  private readonly state = inject(ViewerStateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);

  private engine: PointCloudEngine | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private _pendingAdapter: DatasetAdapter | null = null;
  private _pendingFile: File | null = null;

  /**
   * Initialize the engine with the given canvas element.
   * Must be called from afterNextRender() to ensure browser environment.
   */
  async initialize(canvas: HTMLCanvasElement): Promise<void> {
    this.canvas = canvas;

    try {
      this.engine = new PointCloudEngine({ canvas });

      // Load mock dataset
      const adapter = new MockDatasetAdapter();
      await this.engine.loadDataset(adapter);

      // Start render loop
      this.engine.start();

      // Update dataset info in state
      this.state.datasetName.set('Mock Octree Dataset');
      const meta = await adapter.getMetadata();
      this.state.totalPoints.set(meta.totalPointCount);

      // Bridge engine events back to signals
      this.engine.events.on('frame', (stats: StatsSnapshot) => {
        this.state.performanceStats.set(stats);
        this.state.cameraPosition.set([
          stats.cameraPosition[0],
          stats.cameraPosition[1],
          stats.cameraPosition[2],
        ]);
        this.state.cameraTarget.set([
          stats.cameraTarget[0],
          stats.cameraTarget[1],
          stats.cameraTarget[2],
        ]);
      });

      // Set up signal-to-engine effects.
      // CRITICAL: pass `injector` because this runs outside the constructor
      // (called from afterNextRender → async). Without the injector, effect()
      // throws NG0203 and no UI control changes ever reach the engine.
      this.setupEffects();

      console.log('[ViewerEngine] Engine initialized successfully.');
    } catch (err) {
      console.error('[ViewerEngine] Failed to initialize engine:', err);
    }
  }

  /** Push Angular signal changes into the engine. */
  private setupEffects(): void {
    const opts = { injector: this.injector };

    effect(() => {
      this.engine?.setColorMode(this.state.colorMode());
    }, opts);

    effect(() => {
      this.engine?.setPointSize(this.state.pointSize());
    }, opts);

    effect(() => {
      this.engine?.setPointShape(this.state.pointShape());
    }, opts);

    effect(() => {
      this.engine?.setPointBudget(this.state.pointBudget());
    }, opts);

    effect(() => {
      this.engine?.setFixedColor(this.state.fixedColor());
    }, opts);

    effect(() => {
      const clip = this.state.clipConfig();
      if (clip.box.enabled) {
        this.engine?.setClipBox({
          min: new Float32Array(clip.box.min),
          max: new Float32Array(clip.box.max),
          enabled: true,
          mode: clip.box.mode,
        });
      } else {
        this.engine?.resetClipping();
      }
    }, opts);

    effect(() => {
      this.engine?.setEdlEnabled(this.state.edlEnabled());
    }, opts);

    effect(() => {
      this.engine?.setEdlStrength(this.state.edlStrength());
    }, opts);

    effect(() => {
      this.engine?.setEdlRadius(this.state.edlRadius());
    }, opts);

    effect(() => {
      this.engine?.setPointSizeAttenuation(this.state.pointSizeAttenuation());
    }, opts);

    effect(() => {
      this.engine?.setSseThreshold(this.state.sseThreshold());
    }, opts);

    effect(() => {
      const hex = this.state.backgroundColor();
      const r = parseInt(hex.slice(1, 3), 16) / 255;
      const g = parseInt(hex.slice(3, 5), 16) / 255;
      const b = parseInt(hex.slice(5, 7), 16) / 255;
      this.engine?.setClearColor(r, g, b);
    }, opts);
  }

  /**
   * Load a point cloud file (LAS, PLY, XYZ, etc.) into the engine.
   * Dynamically imports the parser to keep the initial bundle small.
   */
  async loadFile(file: File): Promise<void> {
    const { parsePointCloudFile, FileDatasetAdapter } = await import(
      '../core/data/file-dataset-adapter'
    );

    const parsed = await parsePointCloudFile(file);
    const adapter = new FileDatasetAdapter(parsed, file.name);

    if (this.engine) {
      this.engine.reset();
      await this.engine.loadDataset(adapter);
      this.engine.start();

      this.state.datasetName.set(file.name);
      this.state.totalPoints.set(parsed.pointCount);
    } else {
      this._pendingAdapter = adapter;
      this._pendingFile = file;
      this.state.datasetName.set(file.name);
      this.state.totalPoints.set(parsed.pointCount);
    }
  }

  /** Resize the engine viewport. */
  resize(width: number, height: number): void {
    this.engine?.resize(width, height);
  }

  /** Reset camera to default view. */
  resetView(): void {
    this.engine?.resetView();
  }

  /** Perform a pick operation at the given canvas coordinates. */
  async performPick(x: number, y: number): Promise<void> {
    if (!this.engine) return;

    try {
      const result = await this.engine.pick({ screenX: x, screenY: y, radius: 5 });
      this.state.pickedPoint.set(result);
    } catch (err) {
      console.error('[ViewerEngine] Pick failed:', err);
    }
  }

  /** Stop and dispose the engine. */
  dispose(): void {
    if (this.engine) {
      this.engine.stop();
      this.engine.dispose();
      this.engine = null;
    }
    this.canvas = null;
  }
}
