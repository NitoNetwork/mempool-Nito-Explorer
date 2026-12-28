import { Pipe, PipeTransform } from '@angular/core';
import { ApiService } from '@app/services/api.service';
import { map, Observable } from 'rxjs';

@Pipe({ name: 'miningPoolLabel', standalone: false })
export class MiningPoolLabelPipe implements PipeTransform {
  constructor(private api: ApiService) {}

  transform(pool?: { name: string; slug: string; coinbaseLabel?: string }): Observable<string> {
    return this.api.poolLeaders$.pipe(map(leaders => {
      if (!pool) { return ''; }
      const current = leaders.find(item => item.slug === pool.slug);
      if (current) { return current.name; }
      const taken = leaders.some(item => item.name.trim().toLowerCase() === pool.name.trim().toLowerCase());
      if (!taken) { return pool.coinbaseLabel || pool.name; }
      const suffix = pool.slug.match(/_([a-z0-9]{8})$/i);
      return suffix ? '…' + suffix[1] : pool.slug;
    }));
  }
}
