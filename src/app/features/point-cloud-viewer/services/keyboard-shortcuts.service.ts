/**
 * Global keyboard shortcut handler for the viewer.
 */

import { Injectable, DestroyRef, inject } from '@angular/core';
import { ViewerStateService } from './viewer-state.service';
import { ViewerEngineService } from './viewer-engine.service';
import { ColorMode } from '../models/viewer-state.model';

@Injectable()
export class KeyboardShortcutsService {
  private readonly state = inject(ViewerStateService);
  private readonly engineService = inject(ViewerEngineService);
  private readonly destroyRef = inject(DestroyRef);

  private boundHandler: ((event: KeyboardEvent) => void) | null = null;

  /** Register keyboard shortcuts on the document. */
  initialize(): void {
    this.boundHandler = (event: KeyboardEvent) => this.handleKeydown(event);
    document.addEventListener('keydown', this.boundHandler);

    this.destroyRef.onDestroy(() => {
      if (this.boundHandler) {
        document.removeEventListener('keydown', this.boundHandler);
        this.boundHandler = null;
      }
    });
  }

  private handleKeydown(event: KeyboardEvent): void {
    // Ignore when typing in input fields
    const target = event.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') {
      return;
    }

    switch (event.key) {
      case 'F3':
        event.preventDefault();
        this.state.hudVisible.update(v => !v);
        break;

      case 'p':
      case 'P':
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault();
          this.state.hudVisible.update(v => !v);
        }
        break;

      case '[':
        event.preventDefault();
        this.state.leftPanelVisible.update(v => !v);
        break;

      case ']':
        event.preventDefault();
        this.state.rightPanelVisible.update(v => !v);
        break;

      case '1':
        this.state.colorMode.set(ColorMode.RGB);
        break;

      case '2':
        this.state.colorMode.set(ColorMode.Elevation);
        break;

      case '3':
        this.state.colorMode.set(ColorMode.Intensity);
        break;

      case '4':
        this.state.colorMode.set(ColorMode.Classification);
        break;

      case '5':
        this.state.colorMode.set(ColorMode.SingleColor);
        break;

      case 'Home':
        event.preventDefault();
        this.engineService.resetView();
        break;
    }
  }
}
