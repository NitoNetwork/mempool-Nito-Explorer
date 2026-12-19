import { Inject, LOCALE_ID, Pipe, PipeTransform } from '@angular/core';
import { money, Nitoshi } from '../nito-money';

interface PoolTransaction {
  has_private_bundle?: boolean;
  private_bundle?: { value_balance?: Nitoshi };
  private_metadata_status?: 'transparent' | 'complete' | 'incomplete';
  fee?: Nitoshi;
  vin?: { prevout?: { value: Nitoshi }; is_coinbase?: boolean }[];
  vout?: { value: Nitoshi }[];
}

const MAX_MONEY = 128456589000000000n;

function poolMovement(tx: PoolTransaction): bigint | null {
  const balance = tx.private_bundle?.value_balance;
  if (tx.private_metadata_status === 'incomplete' || tx.private_metadata_status === 'transparent'
      || (typeof balance !== 'string' && typeof balance !== 'number')) {
    return null;
  }
  try {
    const signedBalance = money.atoms(money.fromCoins(balance));
    if (signedBalance < -MAX_MONEY || signedBalance > MAX_MONEY || tx.vin?.some(input => input.is_coinbase)) {
      return null;
    }
    // Check Core's public accounting when all amounts are available, without
    // using fees or transparent outputs to derive the pool movement.
    if (tx.vin?.every(input => input.prevout?.value != null) && tx.vout?.every(output => output.value != null)) {
      const inputs = tx.vin.reduce((sum, input) => sum + money.atoms(input.prevout.value), 0n);
      const outputs = tx.vout.reduce((sum, output) => sum + money.atoms(output.value), 0n);
      const impliedFee = inputs + signedBalance - outputs;
      const fee = tx.fee == null ? -1n : money.atoms(tx.fee);
      if (impliedFee < 0n || impliedFee > MAX_MONEY || (fee >= 0n && impliedFee !== fee)) {
        return null;
      }
    }
    return -signedBalance;
  } catch {
    return null;
  }
}

export interface PoolFlow {
  nitoshis: string | null;
  side: 'input' | 'output' | null;
}

export interface PoolMovement extends PoolFlow {
  label: string;
  value: string;
}

export function getPoolFlow(tx: PoolTransaction | null | undefined): PoolFlow | null {
  if (!(tx?.has_private_bundle || tx?.private_bundle || tx?.private_metadata_status === 'incomplete' || tx?.private_metadata_status === 'complete')) {
    return null;
  }
  const movement = poolMovement(tx);
  if (movement == null) {
    return { nitoshis: null, side: null };
  }
  // Only the net deposit (destination) or withdrawal (source) is public.
  return {
    nitoshis: (movement < 0n ? -movement : movement).toString(),
    side: movement > 0n ? 'output' : movement < 0n ? 'input' : null,
  };
}

export function poolLabel(side: PoolFlow['side']): string {
  if (side === 'output') {
    return $localize`:@@nito.pool-entry:Net entry into the private Orchard pool`;
  }
  if (side === 'input') {
    return $localize`:@@nito.pool-exit:Net exit from the private Orchard pool`;
  }
  return $localize`:@@nito.pool-movement:Net private Orchard pool movement`;
}

@Pipe({ name: 'nitoPoolMovement', standalone: false })
export class NitoPoolMovementPipe implements PipeTransform {
  constructor(@Inject(LOCALE_ID) private readonly locale: string = 'en-US') {}

  transform(tx: PoolTransaction | null | undefined, orchardActivated: boolean | null): PoolMovement | null {
    const flow = getPoolFlow(tx);
    if (!flow) { return null; }
    const label = orchardActivated ? poolLabel(flow.side) : $localize`:@@nito.public-pool-flow:Public net pool flow`;
    if (flow.nitoshis == null) {
      return { ...flow, label, value: $localize`:@@nito.pool-movement-unavailable:Unavailable` };
    }
    const amount = this.locale === 'en-US' ? money.coins(flow.nitoshis) : money.format(flow.nitoshis, this.locale);
    return { ...flow, label, value: amount + ' NITO' };
  }
}
