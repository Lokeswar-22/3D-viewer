import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { ViewerStateService } from '../../services/viewer-state.service';
import { ViewerEngineService } from '../../services/viewer-engine.service';
import { DatasetService } from '../../services/dataset.service';
import { DropdownSelectComponent, SelectOption } from '../shared/dropdown-select/dropdown-select';
import { SliderControlComponent } from '../shared/slider-control/slider-control';
import { IconButtonComponent } from '../shared/icon-button/icon-button';
import { ColorMode, PointShape } from '../../models/viewer-state.model';

@Component({
  selector: 'app-toolbar',
  standalone: true,
  imports: [DropdownSelectComponent, SliderControlComponent, IconButtonComponent],
  templateUrl: './toolbar.html',
  styleUrl: './toolbar.scss',
})
export class ToolbarComponent {
  protected readonly state = inject(ViewerStateService);
  private readonly engineService = inject(ViewerEngineService);
  private readonly datasetService = inject(DatasetService);

  protected readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');

  protected readonly colorModeOptions: readonly SelectOption[] = [
    { value: ColorMode.RGB, label: 'RGB' },
    { value: ColorMode.Elevation, label: 'Elevation' },
    { value: ColorMode.Intensity, label: 'Intensity' },
    { value: ColorMode.Classification, label: 'Classification' },
    { value: ColorMode.SingleColor, label: 'Single Color' },
  ];

  protected readonly pointShapeOptions: readonly SelectOption[] = [
    { value: PointShape.Square, label: 'Square' },
    { value: PointShape.Circle, label: 'Circle' },
  ];

  protected onUploadClick(): void {
    const input = this.fileInput()?.nativeElement;
    if (input) {
      input.click();
    }
  }

  protected onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.datasetService.loadFromFile(file);

    // Reset the input value so the same file can be re-selected
    input.value = '';
  }

  protected onResetView(): void {
    this.engineService.resetView();
  }

  protected onToggleClipping(): void {
    this.state.clipBoxEnabled.update(v => !v);
  }

  protected onToggleHud(): void {
    this.state.hudVisible.update(v => !v);
  }
}
