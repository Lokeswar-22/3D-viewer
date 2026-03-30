import { Component, inject, computed } from '@angular/core';
import { ViewerStateService } from '../../services/viewer-state.service';
import { ColorMode } from '../../models/viewer-state.model';

@Component({
  selector: 'app-performance-hud',
  standalone: true,
  templateUrl: './performance-hud.html',
  styleUrl: './performance-hud.scss',
})
export class PerformanceHudComponent {
  protected readonly state = inject(ViewerStateService);

  protected readonly visible = computed(() => this.state.hudVisible());
  protected readonly stats = computed(() => this.state.performanceStats());

  protected readonly budgetUsagePercent = computed(() => {
    const s = this.stats();
    return (s.pointBudgetUsage * 100).toFixed(1);
  });

  protected readonly gpuMemFormatted = computed(() => {
    const s = this.stats();
    return `${s.estimatedGpuMemoryMb.toFixed(0)} / ${s.gpuMemoryBudgetMb.toFixed(0)} MB`;
  });

  protected readonly cameraFormatted = computed(() => {
    const pos = this.stats().cameraPosition;
    return `${pos[0].toFixed(2)}, ${pos[1].toFixed(2)}, ${pos[2].toFixed(2)}`;
  });

  protected readonly colorModeName = computed(() => {
    const mode = this.stats().currentColorMode;
    switch (mode) {
      case ColorMode.RGB: return 'RGB';
      case ColorMode.Elevation: return 'Elevation';
      case ColorMode.Intensity: return 'Intensity';
      case ColorMode.Classification: return 'Classification';
      case ColorMode.SingleColor: return 'Single Color';
      default: return 'Unknown';
    }
  });

  protected formatCount(count: number): string {
    if (count >= 1_000_000) {
      return (count / 1_000_000).toFixed(2) + 'M';
    }
    if (count >= 1_000) {
      return (count / 1_000).toFixed(1) + 'K';
    }
    return count.toString();
  }
}
