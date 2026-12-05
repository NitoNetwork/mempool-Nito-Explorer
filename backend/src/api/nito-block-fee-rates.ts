import { Amount, MAX_MONEY, amount, transactionNitoshi } from './nito-values';
import { IBitcoinApi } from './bitcoin/bitcoin-api.interface';
import { reconstructStaleBlockAmounts } from '../repositories/nito-block-amounts';

/** Callers supply only non-coinbase transactions, with fees in integer nitoshis. */
export function observedBlockFeeRates(transactions: { fee: Amount; weight: number }[]) {
  const entries = transactions.map(tx => {
    const fee = BigInt(amount(tx.fee));
    if (fee < 0n || fee > MAX_MONEY || !Number.isSafeInteger(tx.weight) || tx.weight <= 0) {
      throw new Error('Invalid transaction fee or weight for block fee rates');
    }
    return { fee, weight: tx.weight };
  });
  entries.sort((a, b) => {
    const difference = a.fee * BigInt(b.weight) - b.fee * BigInt(a.weight);
    return difference < 0n ? -1 : difference > 0n ? 1 : 0;
  });

  const totalWeight = entries.reduce((sum, tx) => sum + tx.weight, 0);
  let index = 0;
  let cumulativeWeight = entries[0]?.weight ?? 0;
  const percentiles = [0, 10, 25, 50, 75, 90, 100].map(percent => {
    while (cumulativeWeight * 100 < totalWeight * percent) {
      cumulativeWeight += entries[++index].weight;
    }
    return entries[index];
  });
  const feeRange = percentiles.map(tx => tx ? Number(tx.fee * 4n) / tx.weight : 0);
  return {
    medianFee: feeRange[3],
    feeRange,
    feeRateSample: {
      paidTxCount: entries.filter(tx => tx.fee > 0n).length,
      medianTxFee: (percentiles[3]?.fee ?? 0n).toString(),
      medianTxWeight: percentiles[3]?.weight ?? 0,
    },
  };
}

/** Core omits individual fees when undo data is unavailable. @asyncUnsafe */
export async function observedCoreBlockFeeRates(rpc: { getRawTransaction(txid: string, verbose: boolean): Promise<unknown> }, block: IBitcoinApi.VerboseBlock) {
  const ordinary = block.tx.slice(1);
  const fees = ordinary.every(tx => tx.fee != null)
    ? ordinary.map(tx => transactionNitoshi(tx.fee!))
    : (await reconstructStaleBlockAmounts(rpc, block)).transactionFees!;
  return observedBlockFeeRates(ordinary.map((tx, i) => ({ fee: fees[i], weight: tx.weight })));
}
