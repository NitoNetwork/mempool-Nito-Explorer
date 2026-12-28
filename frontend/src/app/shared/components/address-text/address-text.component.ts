import { Component, Input } from '@angular/core';
import { ApiService } from '@app/services/api.service';
import { AddressMatch, AddressTypeInfo } from '@app/shared/address-utils';

@Component({
  selector: 'app-address-text',
  templateUrl: './address-text.component.html',
  styleUrls: ['./address-text.component.scss'],
  standalone: false,
})
export class AddressTextComponent {
  constructor(public apiService: ApiService) {}

  @Input() address: string;
  @Input() info: AddressTypeInfo | null;
  @Input() similarity: { score: number, match: AddressMatch, group: number } | null;

  min = Math.min;

  groupColors: string[] = [
    'var(--primary)',
    'var(--success)',
    'var(--info)',
    'white',
  ];
}
