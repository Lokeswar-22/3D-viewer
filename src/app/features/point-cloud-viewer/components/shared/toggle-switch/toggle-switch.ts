import { Component, input, model } from '@angular/core';

@Component({
  selector: 'app-toggle-switch',
  standalone: true,
  templateUrl: './toggle-switch.html',
  styleUrl: './toggle-switch.scss',
})
export class ToggleSwitchComponent {
  readonly label = input.required<string>();
  readonly checked = model.required<boolean>();

  protected toggle(): void {
    this.checked.update(v => !v);
  }
}
