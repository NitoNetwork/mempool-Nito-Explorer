import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import type { PoolMovement } from '@app/shared/pipes/nito-pool-movement.pipe';

@Component({
  selector: 'app-nito-pool-amount',
  standalone: false,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (showTooltip) {
      <button type="button" [ngbTooltip]="movement.label" triggers="click" container="body"
              [attr.aria-label]="movement.value + ' — ' + movement.label">
        <bdi dir="ltr">{{ movement.value }}</bdi>
      </button>
    } @else {
      <bdi dir="ltr">{{ movement.value }}</bdi>
    }
  `,
  styles: [`
    :host {
      font-variant-numeric: tabular-nums;
      white-space: normal;
      overflow-wrap: anywhere;
    }
    button {
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: inherit;
      white-space: inherit;
      overflow-wrap: inherit;
      max-width: 100%;
    }
    button:hover { text-decoration: underline; }
    button:focus-visible { outline: 2px solid currentColor !important; }
  `],
})
export class NitoPoolAmountComponent {
  @Input({ required: true }) movement: PoolMovement;
  @Input() showTooltip = true;
}
