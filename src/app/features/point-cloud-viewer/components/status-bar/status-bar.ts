import { Component, inject, computed } from '@angular/core';
import { ViewerStateService } from '../../services/viewer-state.service';
import { DatasetService } from '../../services/dataset.service';
import { ColorMode } from '../../models/viewer-state.model';

@Component({
  selector: 'app-status-bar',
  standalone: true,
  templateUrl: './status-bar.html',
  styleUrl: './status-bar.scss',
})
export class StatusBarComponent {
  protected readonly state = inject(ViewerStateService);
  protected readonly datasetService = inject(DatasetService);

  protected readonly visiblePointsFormatted = computed(() => {
    const count = this.state.performanceStats().totalResidentPoints;
    if (count >= 1_000_000) {
      return (count / 1_000_000).toFixed(2) + 'M';
    }
    if (count >= 1_000) {
      return (count / 1_000).toFixed(1) + 'K';
    }
    return count.toString();
  });

  protected readonly cameraFormatted = computed(() => {
    const pos = this.state.cameraPosition();
    return `${pos[0].toFixed(1)}, ${pos[1].toFixed(1)}, ${pos[2].toFixed(1)}`;
  });

  protected readonly colorModeName = computed(() => {
    const mode = this.state.colorMode();
    switch (mode) {
      case ColorMode.RGB: return 'RGB';
      case ColorMode.Elevation: return 'Elevation';
      case ColorMode.Intensity: return 'Intensity';
      case ColorMode.Classification: return 'Classification';
      case ColorMode.SingleColor: return 'Single Color';
      default: return 'Unknown';
    }
  });

  protected readonly fpsFormatted = computed(() => {
    return this.state.performanceStats().fps.toFixed(0);
  });
}
