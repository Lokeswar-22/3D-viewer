import { Component, inject, computed } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ViewerStateService } from '../../services/viewer-state.service';
import { CollapsibleSectionComponent } from '../shared/collapsible-section/collapsible-section';
import { ToggleSwitchComponent } from '../shared/toggle-switch/toggle-switch';
import { DropdownSelectComponent, SelectOption } from '../shared/dropdown-select/dropdown-select';
import { IconButtonComponent } from '../shared/icon-button/icon-button';

@Component({
  selector: 'app-right-panel',
  standalone: true,
  imports: [
    FormsModule,
    CollapsibleSectionComponent,
    ToggleSwitchComponent,
    DropdownSelectComponent,
    IconButtonComponent,
  ],
  templateUrl: './right-panel.html',
  styleUrl: './right-panel.scss',
})
export class RightPanelComponent {
  protected readonly state = inject(ViewerStateService);

  protected readonly clipModeOptions: readonly SelectOption[] = [
    { value: 'inside', label: 'Inside' },
    { value: 'outside', label: 'Outside' },
  ];

  protected readonly hasPickedPoint = computed(() => {
    const p = this.state.pickedPoint();
    return p !== null && p.hit;
  });

  protected readonly pickedPosition = computed(() => {
    const p = this.state.pickedPoint();
    if (p?.position) {
      return {
        x: p.position[0].toFixed(3),
        y: p.position[1].toFixed(3),
        z: p.position[2].toFixed(3),
      };
    }
    return null;
  });

  protected readonly pickedColor = computed(() => {
    const p = this.state.pickedPoint();
    if (p?.color) {
      return `rgb(${Math.round(p.color[0] * 255)}, ${Math.round(p.color[1] * 255)}, ${Math.round(p.color[2] * 255)})`;
    }
    return null;
  });

  protected onClipBoxMinChange(index: number, event: Event): void {
    const target = event.target as HTMLInputElement;
    const val = Number(target.value);
    const current = [...this.state.clipBoxMin()] as [number, number, number];
    current[index] = val;
    this.state.clipBoxMin.set(current);
  }

  protected onClipBoxMaxChange(index: number, event: Event): void {
    const target = event.target as HTMLInputElement;
    const val = Number(target.value);
    const current = [...this.state.clipBoxMax()] as [number, number, number];
    current[index] = val;
    this.state.clipBoxMax.set(current);
  }

  protected onResetClipping(): void {
    this.state.clipBoxEnabled.set(false);
    this.state.clipBoxMin.set([-50, -50, -50]);
    this.state.clipBoxMax.set([50, 50, 50]);
    this.state.clipBoxMode.set('inside');
  }
}
