import {
  Component,
  ElementRef,
  DestroyRef,
  afterNextRender,
  inject,
  viewChild,
} from '@angular/core';
import { ViewerEngineService } from '../../services/viewer-engine.service';
import { ViewerStateService } from '../../services/viewer-state.service';
import { PerformanceHudComponent } from '../performance-hud/performance-hud';

@Component({
  selector: 'app-canvas-viewport',
  standalone: true,
  imports: [PerformanceHudComponent],
  templateUrl: './canvas-viewport.html',
  styleUrl: './canvas-viewport.scss',
})
export class CanvasViewportComponent {
  private readonly engineService = inject(ViewerEngineService);
  private readonly state = inject(ViewerStateService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly glCanvas = viewChild.required<ElementRef<HTMLCanvasElement>>('glCanvas');

  private resizeObserver: ResizeObserver | null = null;

  constructor() {
    afterNextRender(() => {
      const canvas = this.glCanvas().nativeElement;

      // Initialize the engine with the canvas
      this.engineService.initialize(canvas);

      // Set up ResizeObserver on the canvas parent to track size changes
      const container = canvas.parentElement;
      if (container) {
        this.resizeObserver = new ResizeObserver((entries) => {
          for (const entry of entries) {
            const { width, height } = entry.contentRect;
            if (width > 0 && height > 0) {
              this.engineService.resize(width, height);
            }
          }
        });
        this.resizeObserver.observe(container);
      }

      // Cleanup on destroy
      this.destroyRef.onDestroy(() => {
        this.resizeObserver?.disconnect();
        this.resizeObserver = null;
        this.engineService.dispose();
      });
    });
  }

  protected onCanvasClick(event: MouseEvent): void {
    const canvas = this.glCanvas().nativeElement;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    this.engineService.performPick(x, y);
  }
}
