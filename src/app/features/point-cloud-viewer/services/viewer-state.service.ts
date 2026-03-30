/**
 * Central signal-based state store for the viewer UI.
 * Provided at the ViewerPage component level so each viewer instance gets its own state.
 */

import { Injectable, computed, signal } from '@angular/core';
import { ColorMode, PointShape } from '../models/viewer-state.model';
import { StatsSnapshot, DEFAULT_STATS } from '../models/performance-stats.model';
import { PickResult } from '../models/pick-result.model';
import type { RenderSettings } from '../models/viewer-state.model';
import type { ClipConfig } from '../models/clip-state.model';

@Injectable()
export class ViewerStateService {
  // ── Render settings ──────────────────────────────────────────────
  readonly colorMode = signal<ColorMode>(ColorMode.RGB);
  readonly pointSize = signal(1);
  readonly pointShape = signal<PointShape>(PointShape.Circle);
  readonly pointSizeAttenuation = signal(true);
  readonly fixedColor = signal<[number, number, number]>([1, 1, 1]);
  readonly backgroundColor = signal('#0d1117');

  // ── LOD / budget ─────────────────────────────────────────────────
  readonly pointBudget = signal(5_000_000);
  readonly sseThreshold = signal(0.5);

  // ── EDL (Eye-Dome Lighting) ─────────────────────────────────────
  readonly edlEnabled = signal(false);
  readonly edlStrength = signal(1.4);
  readonly edlRadius = signal(1.4);

  // ── Clipping ─────────────────────────────────────────────────────
  readonly clipBoxEnabled = signal(false);
  readonly clipBoxMin = signal<[number, number, number]>([-50, -50, -50]);
  readonly clipBoxMax = signal<[number, number, number]>([50, 50, 50]);
  readonly clipBoxMode = signal<'inside' | 'outside'>('inside');
  readonly clipPlanesEnabled = signal(false);

  // ── Camera (written by engine) ───────────────────────────────────
  readonly cameraPosition = signal<[number, number, number]>([0, 0, 100]);
  readonly cameraTarget = signal<[number, number, number]>([0, 0, 0]);

  // ── Picking ──────────────────────────────────────────────────────
  readonly pickedPoint = signal<PickResult | null>(null);

  // ── Performance ──────────────────────────────────────────────────
  readonly performanceStats = signal<StatsSnapshot>(DEFAULT_STATS);

  // ── UI visibility ────────────────────────────────────────────────
  readonly leftPanelVisible = signal(true);
  readonly rightPanelVisible = signal(true);
  readonly hudVisible = signal(false);

  // ── Dataset ──────────────────────────────────────────────────────
  readonly datasetName = signal('');
  readonly totalPoints = signal(0);
  readonly hierarchyDepth = signal(0);

  // ── File loading ────────────────────────────────────────────────
  readonly isLoadingFile = signal(false);
  readonly loadingMessage = signal('');

  // ── Computed aggregates ──────────────────────────────────────────
  readonly renderSettings = computed<RenderSettings>(() => ({
    pointSize: this.pointSize(),
    pointShape: this.pointShape(),
    colorMode: this.colorMode(),
    fixedColor: this.fixedColor(),
    pointSizeAttenuation: this.pointSizeAttenuation(),
    backgroundColor: this.backgroundColor(),
  }));

  readonly clipConfig = computed<ClipConfig>(() => ({
    box: {
      enabled: this.clipBoxEnabled(),
      min: this.clipBoxMin(),
      max: this.clipBoxMax(),
      mode: this.clipBoxMode(),
    },
    planes: [],
  }));
}
