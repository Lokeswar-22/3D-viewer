import { Component, input, signal } from '@angular/core';

@Component({
  selector: 'app-collapsible-section',
  standalone: true,
  templateUrl: './collapsible-section.html',
  styleUrl: './collapsible-section.scss',
})
export class CollapsibleSectionComponent {
  readonly title = input.required<string>();
  readonly initiallyExpanded = input(true);

  protected readonly expanded = signal(true);

  constructor() {
    // Defer reading the input to after init
    queueMicrotask(() => {
      this.expanded.set(this.initiallyExpanded());
    });
  }

  protected toggle(): void {
    this.expanded.update(v => !v);
  }
}
