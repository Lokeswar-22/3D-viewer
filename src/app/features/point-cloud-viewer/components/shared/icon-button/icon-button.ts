import { Component, input, output } from '@angular/core';

@Component({
  selector: 'app-icon-button',
  standalone: true,
  templateUrl: './icon-button.html',
  styleUrl: './icon-button.scss',
})
export class IconButtonComponent {
  readonly icon = input.required<string>();
  readonly tooltip = input('');
  readonly active = input(false);
  readonly clicked = output<void>();

  protected onClick(): void {
    this.clicked.emit();
  }
}
