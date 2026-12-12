import config from '../config';
import { BlockExtended, IDifficultyAdjustment } from '../mempool.interfaces';
import blocks from './blocks';

export interface DifficultyAdjustment {
  progressPercent: number;       // Percent: 0 to 100
  difficultyChange: number;      // Percent, including minimum-difficulty transitions on testnet
  estimatedRetargetDate: number; // Unix time in ms
  remainingBlocks: number;       // Block count
  remainingTime: number;         // Duration of time in ms
  previousRetarget: number;      // Percent
  previousTime: number;          // Unix time in ms
  nextRetargetHeight: number;    // Block Height
  timeAvg: number;               // Duration of time in ms
  adjustedTimeAvg: number;       // Estimated block interval in ms
  timeOffset: number;            // Legacy ETA offset in ms
  expectedBlocks: number;         // Block count
}

function compactTarget(bits: number): number {
  return (bits & 0x007fffff) * 256 ** ((bits >>> 24) - 3);
}

/**
 * Calculate the difficulty increase/decrease by using the `bits` integer contained in two
 * block headers.
 *
 * Warning: Only compare `bits` from blocks in two adjacent difficulty periods. This code
 * assumes the maximum difference is x4 or /4 (as per the protocol) and will throw an
 * error if an exponent difference of 2 or more is seen.
 *
 * @param {number} oldBits The 32 bit `bits` integer from a block header.
 * @param {number} newBits The 32 bit `bits` integer from a block header in the next difficulty period.
 * @returns {number} A floating point decimal of the difficulty change from old to new.
 *          (ie. 21.3 means 21.3% increase in difficulty, -21.3 is a 21.3% decrease in difficulty)
 */
export function calcBitsDifference(oldBits: number, newBits: number, network = config.MEMPOOL.NETWORK): number {
  // Must be
  // - integer
  // - highest exponent is 0x20, so max value (as integer) is 0x207fffff
  // - min value is 1 (exponent = 0)
  // - highest bit of the number-part is +- sign, it must not be 1
  const verifyBits = (bits: number): void => {
    if (
      Math.floor(bits) !== bits ||
      bits > 0x207fffff ||
      bits < 1 ||
      (bits & 0x00800000) !== 0 ||
      (bits & 0x007fffff) === 0
    ) {
      throw new Error('Invalid bits');
    }
  };
  verifyBits(oldBits);
  verifyBits(newBits);

  // A testnet miner may resume at minimum difficulty after an arbitrarily large drop.
  if (network === 'testnet') {
    return (compactTarget(oldBits) / compactTarget(newBits) - 1) * 100;
  }

  // No need to mask exponents because we checked the bounds above
  const oldExp = oldBits >> 24;
  const newExp = newBits >> 24;
  const oldNum = oldBits & 0x007fffff;
  const newNum = newBits & 0x007fffff;
  // The diff can only possibly be 1, 0, -1
  // (because maximum difficulty change is x4 or /4 (2 bits up or down))
  let result: number;
  switch (newExp - oldExp) {
    // New less than old, target lowered, difficulty increased
    case -1:
      result = ((oldNum << 8) * 100) / newNum - 100;
      break;
    // Same exponent, compare numbers as is.
    case 0:
      result = (oldNum * 100) / newNum - 100;
      break;
    // Old less than new, target raised, difficulty decreased
    case 1:
      result = (oldNum * 100) / (newNum << 8) - 100;
      break;
    default:
      throw new Error('Impossible exponent difference');
  }

  // Min/Max values
  return result > 300 ? 300 : result < -75 ? -75 : result;
}

const BLOCK_SECONDS_TARGET = 60;

// Nito Core's testnet can sit idle for days. Long gaps do not imply that
// the next retarget uses the average of the past 504 blocks.
function testnetDifficultyChange(bits: number, interval: number | undefined, age: number): number {
  const target = compactTarget(bits);
  const powLimit = compactTarget(0x1e0fffff);
  if (age > 2 * BLOCK_SECONDS_TARGET) {
    return (target / powLimit - 1) * 100;
  }
  if (interval == null) {
    return 0;
  }
  // GetNextWorkRequired dampens the last completed interval by 1/8.
  const damped = BLOCK_SECONDS_TARGET + Math.trunc((interval - BLOCK_SECONDS_TARGET) / 8);
  const timespan = Math.max(45, Math.min(90, damped));
  const nextTarget = Math.min(powLimit, target * timespan / BLOCK_SECONDS_TARGET);
  return (target / nextTarget - 1) * 100;
}

export function calcDifficultyAdjustment(
  DATime: number,
  quarterEpochTime: number | null,
  nowSeconds: number,
  blockHeight: number,
  previousRetarget: number,
  network: string,
  latestBlockTimestamp: number,
  tipDeadline?: number,
  countdownStart = latestBlockTimestamp,
  testnetTip?: { bits: number; interval?: number },
): DifficultyAdjustment {
  const EPOCH_BLOCK_LENGTH = 1; // Nito: per-block retarget

  const diffSeconds = Math.max(0, nowSeconds - DATime);
  const blocksInEpoch = (blockHeight >= 0) ? blockHeight % EPOCH_BLOCK_LENGTH : 0;
  const progressPercent = (blockHeight >= 0) ? blocksInEpoch / EPOCH_BLOCK_LENGTH * 100 : 100;
  const remainingBlocks = EPOCH_BLOCK_LENGTH - blocksInEpoch;
  const nextRetargetHeight = (blockHeight >= 0) ? blockHeight + remainingBlocks : 0;
  const expectedBlocks = diffSeconds / BLOCK_SECONDS_TARGET;
  const actualTimespan = (blocksInEpoch === 2015 ? latestBlockTimestamp : nowSeconds) - DATime;

  let difficultyChange = 0;
  const timeAvgSecs = blocksInEpoch ? diffSeconds / blocksInEpoch : BLOCK_SECONDS_TARGET;
  let adjustedTimeAvgSecs = timeAvgSecs;
  let intervalAtTipSecs = BLOCK_SECONDS_TARGET;

  if (network === 'testnet') {
    // Use the target spacing for the countdown. A minimum-difficulty block
    // becomes possible after two spacings, but mining may still take longer.
    if (testnetTip?.bits) {
      difficultyChange = testnetDifficultyChange(testnetTip.bits, testnetTip.interval, nowSeconds - latestBlockTimestamp);
    }
  } else if (quarterEpochTime && blocksInEpoch < 503) {
    const timeLastEpoch = DATime - quarterEpochTime;
    const adjustedTimeLastEpoch = timeLastEpoch * (1 + (previousRetarget / 100));
    if (adjustedTimeLastEpoch > 0) {
      intervalAtTipSecs = adjustedTimeLastEpoch / 503;
    }
    const adjustedTimeSpan = diffSeconds + adjustedTimeLastEpoch;
    adjustedTimeAvgSecs = adjustedTimeSpan / 503;
    difficultyChange = (BLOCK_SECONDS_TARGET / (adjustedTimeSpan / 504) - 1) * 100;
  } else {
    difficultyChange = (BLOCK_SECONDS_TARGET / (actualTimespan / (blocksInEpoch + 1)) - 1) * 100;
  }

  // Max increase is x4 (+300%)
  if (difficultyChange > 300) {
    difficultyChange = 300;
  }
  // Max decrease is /4 (-75%)
  if (network !== 'testnet' && difficultyChange < -75) {
    difficultyChange = -75;
  }

  const timeAvg = Math.floor(timeAvgSecs * 1000);
  const adjustedTimeAvg = Math.floor(adjustedTimeAvgSecs * 1000);
  // Nito retargets at the next block. Only completed intervals set its deadline.
  const estimatedRetargetDate = tipDeadline ?? (Math.floor(countdownStart * 1000) + Math.floor(intervalAtTipSecs * 1000));
  const remainingTime = Math.max(0, estimatedRetargetDate - nowSeconds * 1000);

  return {
    progressPercent,
    difficultyChange,
    estimatedRetargetDate,
    remainingBlocks,
    remainingTime,
    previousRetarget,
    previousTime: DATime,
    nextRetargetHeight,
    timeAvg,
    adjustedTimeAvg,
    timeOffset: 0,
    expectedBlocks,
  };
}

class DifficultyAdjustmentApi {
  private readonly deadlines = new WeakMap<BlockExtended, number>();

  public getDifficultyAdjustment(announcedBlock?: BlockExtended): IDifficultyAdjustment | null {
    const blocksCache = blocks.getBlocks();
    const cachedTip = blocksCache[blocksCache.length - 1];
    const tip = announcedBlock ?? cachedTip;
    if (!tip) {
      return null;
    }

    // The block callback runs before the announced tip is appended to the cache.
    const parent = tip.id === cachedTip?.id ? blocksCache[blocksCache.length - 2] : cachedTip;
    const network = config.MEMPOOL.NETWORK;
    let previousRetarget = blocks.getPreviousDifficultyRetarget();
    if (parent && parent.id === tip.previousblockhash && parent.bits && tip.bits && !['liquid', 'liquidtestnet'].includes(network)) {
      previousRetarget = calcBitsDifference(parent.bits, tip.bits);
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    const firstSeen = tip.extras?.firstSeen;
    const observedAt = firstSeen != null && firstSeen > 1 ? firstSeen : blocks.getObservedTipTime(tip.id);
    const countdownStart = observedAt != null ? Math.min(observedAt, nowSeconds) : tip.timestamp;
    const adjustment = calcDifficultyAdjustment(
      tip.timestamp, blocks.getQuarterEpochBlockTime(), nowSeconds,
      tip.height, previousRetarget, network, tip.timestamp, this.deadlines.get(tip), countdownStart,
      network === 'testnet' ? {
        bits: tip.bits,
        interval: parent && parent.id === tip.previousblockhash ? tip.timestamp - parent.timestamp : undefined,
      } : undefined,
    );
    this.deadlines.set(tip, adjustment.estimatedRetargetDate);
    return adjustment;
  }
}

export default new DifficultyAdjustmentApi();
