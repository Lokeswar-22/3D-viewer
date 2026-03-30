import { Component, input, model, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-slider-control',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './slider-control.html',
  styleUrl: './slider-control.scss',
})
export class SliderControlComponent {
  readonly label = input.required<string>();
  readonly min = input(0);
  readonly max = input(100);
  readonly step = input(1);
  readonly value = model.required<number>();

  /** Whether the user is currently editing the text input */
  protected readonly editing = signal(false);
  protected readonly editText = signal('');

  protected readonly displayValue = computed(() => {
    const val = this.value();
    const s = this.step();
    if (s < 0.01) {
      return val.toPrecision(3);
    }
    if (s < 1) {
      const decimals = Math.max(0, -Math.floor(Math.log10(s)));
      return val.toFixed(decimals);
    }
    if (val >= 1_000_000) {
      return (val / 1_000_000).toFixed(1) + 'M';
    }
    if (val >= 1_000) {
      return (val / 1_000).toFixed(0) + 'K';
    }
    return val.toString();
  });

  protected onSliderInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.value.set(Number(target.value));
  }

  protected startEditing(): void {
    this.editText.set(String(this.value()));
    this.editing.set(true);
  }

  protected onEditInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.editText.set(target.value);
  }

  protected commitEdit(): void {
    const parsed = Number(this.editText());
    if (!isNaN(parsed)) {
      // Allow any value the user types — don't clamp to slider range
      this.value.set(parsed);
    }
    this.editing.set(false);
  }

  protected onEditKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      this.commitEdit();
    } else if (event.key === 'Escape') {
      this.editing.set(false);
    }
  }
}
