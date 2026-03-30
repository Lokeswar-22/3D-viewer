import { Component, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';

export interface SelectOption<T = string | number> {
  readonly value: T;
  readonly label: string;
}

@Component({
  selector: 'app-dropdown-select',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './dropdown-select.html',
  styleUrl: './dropdown-select.scss',
})
export class DropdownSelectComponent {
  readonly label = input.required<string>();
  readonly options = input.required<readonly SelectOption[]>();
  readonly value = model.required<string | number>();

  protected onSelectionChange(event: Event): void {
    const target = event.target as HTMLSelectElement;
    const raw = target.value;
    // Attempt to preserve number type if the current value is numeric
    const asNum = Number(raw);
    if (!isNaN(asNum) && raw !== '') {
      this.value.set(asNum);
    } else {
      this.value.set(raw);
    }
  }
}
