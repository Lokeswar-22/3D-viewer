import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ViewerStateService } from '../../services/viewer-state.service';
import { ViewerEngineService } from '../../services/viewer-engine.service';
import { CollapsibleSectionComponent } from '../shared/collapsible-section/collapsible-section';
import { SliderControlComponent } from '../shared/slider-control/slider-control';
import { ToggleSwitchComponent } from '../shared/toggle-switch/toggle-switch';

@Component({
  selector: 'app-left-panel',
  standalone: true,
  imports: [
    FormsModule,
    CollapsibleSectionComponent,
    SliderControlComponent,
    ToggleSwitchComponent,
  ],
  templateUrl: './left-panel.html',
  styleUrl: './left-panel.scss',
})
export class LeftPanelComponent {
  protected readonly state = inject(ViewerStateService);
  private readonly engineService = inject(ViewerEngineService);

  protected formatPoints(count: number): string {
    if (count >= 1_000_000) {
      return (count / 1_000_000).toFixed(2) + 'M';
    }
    if (count >= 1_000) {
      return (count / 1_000).toFixed(1) + 'K';
    }
    return count.toString();
  }

  protected onBackgroundColorChange(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.state.backgroundColor.set(target.value);
  }

  protected onResetView(): void {
    this.engineService.resetView();
  }
}
