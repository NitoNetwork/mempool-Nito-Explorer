import { Component, ChangeDetectionStrategy, Input, OnChanges } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';
import { Transaction } from '@interfaces/electrs.interface';
import { ApiService } from '@app/services/api.service';
import { CacheService } from '@app/services/cache.service';
import { blockFeeMultiple } from '@app/shared/nito-money';

@Component({
  selector: 'app-tx-fee-rating',
  templateUrl: './tx-fee-rating.component.html',
  styleUrls: ['./tx-fee-rating.component.scss'],
  standalone: false,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TxFeeRatingComponent implements OnChanges {
  @Input() tx: Transaction;
  multiple$: Observable<number | null>;

  constructor(private cacheService: CacheService, private apiService: ApiService) {}

  ngOnChanges(): void {
    const tx = this.tx;
    const hash = tx?.status?.block_hash;
    if (!tx?.status?.confirmed || !hash) {
      this.multiple$ = of(null);
      return;
    }
    const cached = this.cacheService.getCachedBlock(tx.status.block_height);
    const block$ = cached?.id === hash ? of(cached) : this.apiService.getBlock$(hash);
    this.multiple$ = block$.pipe(
      map(block => block.id === hash ? blockFeeMultiple(tx, block.extras?.feeRateSample) : null),
      catchError(() => of(null)),
    );
  }
}
