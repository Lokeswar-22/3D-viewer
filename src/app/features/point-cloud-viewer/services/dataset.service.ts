/**
 * Dataset loading service.
 */

import { Injectable, inject, signal } from '@angular/core';
import { ViewerEngineService } from './viewer-engine.service';
import { ViewerStateService } from './viewer-state.service';

@Injectable()
export class DatasetService {
  private readonly engineService = inject(ViewerEngineService);
  private readonly state = inject(ViewerStateService);

  readonly isLoading = signal(false);
  readonly error = signal<string | null>(null);

  /**
   * Trigger loading of the built-in mock dataset.
   * The actual loading is handled by ViewerEngineService.initialize().
   */
  async loadMockDataset(): Promise<void> {
    this.isLoading.set(true);
    this.error.set(null);

    try {
      this.state.datasetName.set('Mock Point Cloud');
      this.state.totalPoints.set(500_000);
      this.state.hierarchyDepth.set(6);
      this.isLoading.set(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error loading dataset';
      this.error.set(message);
      this.isLoading.set(false);
    }
  }

  /**
   * Parse and load a point cloud file (PLY, XYZ, TXT, PTS) into the viewer.
   */
  async loadFromFile(file: File): Promise<void> {
    this.isLoading.set(true);
    this.error.set(null);
    this.state.isLoadingFile.set(true);
    this.state.loadingMessage.set(`Parsing ${file.name}...`);

    try {
      await this.engineService.loadFile(file);
      this.state.loadingMessage.set('');
      this.state.isLoadingFile.set(false);
      this.isLoading.set(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load file';
      this.error.set(message);
      this.state.loadingMessage.set(`Error: ${message}`);
      this.state.isLoadingFile.set(false);
      this.isLoading.set(false);
    }
  }

  /**
   * Future: load a dataset from a remote URL.
   */
  async loadDataset(_url: string): Promise<void> {
    // Placeholder for remote dataset loading
    console.warn('[DatasetService] Remote dataset loading not yet implemented.');
  }
}
