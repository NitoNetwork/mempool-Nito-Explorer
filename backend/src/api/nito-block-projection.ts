import type { MempoolTransactionExtended as Tx } from '../mempool.interfaces';
import { PairingHeap } from '../utils/pairing-heap';
import { isTransactionAmount } from './nito-values';

type Usage = { weight: number; sigops: number };
type Candidate = { tx: Tx; waiting: number; earliest: number };

// Nito Core reserves space for the header and coinbase. TestPackage checks
// policy vsize, while AddToBlock charges actual weight.
const reserved = (): Usage => ({ weight: 4000, sigops: 400 });
function charge(usage: Usage, tx: Tx): void {
  usage.weight += tx.weight;
  usage.sigops += tx.sigops ?? 0;
}

/** Leave Core's next block untouched. Estimate only the capacity overflow. */
export function projectNitoBlocks(
  mempool: Record<string, Tx>, selected: Tx[], blockCount: number, weightLimit: number, sigopLimit: number,
): Tx[][] {
  const blocks = [selected];
  if (!selected.length || blockCount < 2) { return blocks; }

  const maxWeight = weightLimit - 4000;
  const fits = (usage: Usage, tx: Tx): boolean =>
    usage.weight + 4 * tx.policy_vsize! < maxWeight && usage.sigops + (tx.sigops ?? 0) < sigopLimit;
  const first = reserved();
  const included = new Set<string>();
  for (const tx of selected) {
    included.add(tx.txid);
    charge(first, tx);
  }

  const ready = new PairingHeap<Candidate>((a, b) => {
    const difference = a.tx.effectiveFeePerVsize - b.tx.effectiveFeePerVsize;
    return difference ? difference > 0 : a.tx.txid < b.tx.txid;
  });
  const children = new Map<string, Candidate[]>();
  const empty = reserved();
  for (const tx of Object.values(mempool)) {
    if (included.has(tx.txid) || tx.status?.confirmed || !tx.wtxid || !isTransactionAmount(tx.fee)
      || !Array.isArray(tx.vin) || !Array.isArray(tx.vout) || !Number.isSafeInteger(tx.size) || tx.size <= 0
      || !Number.isFinite(tx.effectiveFeePerVsize) || tx.effectiveFeePerVsize < 0
      || !Number.isSafeInteger(tx.sigops ?? 0) || (tx.sigops ?? 0) < 0
      || !Number.isSafeInteger(tx.weight) || tx.weight <= 0 || !Number.isSafeInteger(tx.policy_vsize)
      || tx.policy_vsize! < Math.ceil(tx.weight / 4) || !fits(empty, tx)
      || tx.private_metadata_status === 'incomplete'
      || (tx.has_private_bundle && !tx.private_bundle)) {
      continue;
    }

    // An unresolved or excluded parent keeps its children out of the forecast.
    const candidate: Candidate = { tx, waiting: 0, earliest: 1 };
    const parents = new Set(tx.vin.map(input => input.txid));
    for (const id of parents) {
      if (!mempool[id] || included.has(id)) { continue; }
      const dependents = children.get(id) ?? [];
      dependents.push(candidate);
      children.set(id, dependents);
      candidate.waiting++;
    }
    // Do not infer eligibility for an independent transaction Core could
    // still fit but omitted for some other reason.
    if (!candidate.waiting && !fits(first, tx)) { ready.add(candidate); }
  }

  const usage = [first];
  while (!ready.isEmpty()) {
    const { tx, earliest } = ready.pop()!;
    let index = earliest;
    // The last visible slot is the existing overflow stack.
    while (index < blockCount - 1 && usage[index] && !fits(usage[index], tx)) { index++; }
    if (!usage[index]) {
      usage[index] = reserved();
      blocks[index] = [];
    }
    blocks[index].push(tx);
    charge(usage[index], tx);
    for (const child of children.get(tx.txid) ?? []) {
      child.earliest = Math.max(child.earliest, index);
      if (--child.waiting === 0) { ready.add(child); }
    }
  }
  return blocks;
}
