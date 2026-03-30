import { Component, afterNextRender, inject } from '@angular/core';
import { ViewerStateService } from '../services/viewer-state.service';
import { ViewerEngineService } from '../services/viewer-engine.service';
import { DatasetService } from '../services/dataset.service';
import { KeyboardShortcutsService } from '../services/keyboard-shortcuts.service';
import { ToolbarComponent } from '../components/toolbar/toolbar';
import { LeftPanelComponent } from '../components/left-panel/left-panel';
import { CanvasViewportComponent } from '../components/canvas-viewport/canvas-viewport';
import { RightPanelComponent } from '../components/right-panel/right-panel';
import { StatusBarComponent } from '../components/status-bar/status-bar';

@Component({
  selector: 'app-viewer-page',
  standalone: true,
  providers: [
    ViewerStateService,
    ViewerEngineService,
    DatasetService,
    KeyboardShortcutsService,
  ],
  imports: [
    ToolbarComponent,
    LeftPanelComponent,
    CanvasViewportComponent,
    RightPanelComponent,
    StatusBarComponent,
  ],
  templateUrl: './viewer-page.html',
  styleUrl: './viewer-page.scss',
})
export class ViewerPageComponent {
  protected readonly state = inject(ViewerStateService);
  private readonly datasetService = inject(DatasetService);
  private readonly shortcuts = inject(KeyboardShortcutsService);

  constructor() {
    afterNextRender(() => {
      this.shortcuts.initialize();
      this.datasetService.loadMockDataset();
    });
  }
}
