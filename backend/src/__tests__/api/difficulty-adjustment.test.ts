import blocks from '../../api/blocks';
import type { BlockExtended } from '../../mempool.interfaces';
import difficultyAdjustment, {
  calcBitsDifference,
  calcDifficultyAdjustment,
  DifficultyAdjustment,
} from '../../api/difficulty-adjustment';

describe('Mempool Difficulty Adjustment', () => {
  test('should calculate Nito per-block difficulty adjustments', () => {
    const vectors = [
      [
        [1000, null, 1060, 100, 5, 'mainnet', 1060],
        {
          progressPercent: 0,
          difficultyChange: 0,
          estimatedRetargetDate: 1120000,
          remainingBlocks: 1,
          remainingTime: 60000,
          previousRetarget: 5,
          previousTime: 1000,
          nextRetargetHeight: 101,
          timeAvg: 60000,
          adjustedTimeAvg: 60000,
          timeOffset: 0,
          expectedBlocks: 1,
        },
      ],
      [
        [2000, null, 2030, 101, -2, 'mainnet', 2030],
        {
          progressPercent: 0,
          difficultyChange: 100,
          estimatedRetargetDate: 2090000,
          remainingBlocks: 1,
          remainingTime: 60000,
          previousRetarget: -2,
          previousTime: 2000,
          nextRetargetHeight: 102,
          timeAvg: 60000,
          adjustedTimeAvg: 60000,
          timeOffset: 0,
          expectedBlocks: 0.5,
        },
      ],
      [
        [3000, null, 3240, 102, 1, 'mainnet', 3240],
        {
          progressPercent: 0,
          difficultyChange: -75,
          estimatedRetargetDate: 3300000,
          remainingBlocks: 1,
          remainingTime: 60000,
          previousRetarget: 1,
          previousTime: 3000,
          nextRetargetHeight: 103,
          timeAvg: 60000,
          adjustedTimeAvg: 60000,
          timeOffset: 0,
          expectedBlocks: 4,
        },
      ],
      [
        [4940, null, 5000, 103, 0, 'testnet', 3800],
        {
          progressPercent: 0,
          difficultyChange: 0,
          estimatedRetargetDate: 3860000,
          remainingBlocks: 1,
          remainingTime: 0,
          previousRetarget: 0,
          previousTime: 4940,
          nextRetargetHeight: 104,
          timeAvg: 60000,
          adjustedTimeAvg: 60000,
          timeOffset: 0,
          expectedBlocks: 1,
        },
      ],
    ] as [[number, number | null, number, number, number, string, number], DifficultyAdjustment][];

    for (const vector of vectors) {
      const result = calcDifficultyAdjustment(...vector[0]);
      // previousRetarget is passed through untouched
      expect(result.previousRetarget).toStrictEqual(vector[0][4]);
      expect(result).toStrictEqual(vector[1]);
    }
  });

  test('uses the Nito testnet target through mining pauses and allows minimum difficulty after two spacings', () => {
    const tip = 3_000_000;
    const estimate = (age: number, bits = 0x1e0fffff) =>
      calcDifficultyAdjustment(tip, tip - 503 * 3976, tip + age, 663, 0, 'testnet', tip,
        undefined, tip, { bits, interval: 120 });
    expect(estimate(15)).toMatchObject({
      estimatedRetargetDate: (tip + 60) * 1000, remainingTime: 45_000,
      adjustedTimeAvg: 60_000, timeOffset: 0, difficultyChange: 0,
    });
    expect(estimate(1800)).toMatchObject({ remainingTime: 0, adjustedTimeAvg: 60_000, timeOffset: 0 });
    expect(estimate(120, 0x1e07ffff).difficultyChange).toBeCloseTo((60 / 67 - 1) * 100);
    expect(estimate(121, 0x1e07ffff).difficultyChange).toBeCloseTo(-50);
    expect(calcBitsDifference(0x1c0fffff, 0x1e0fffff, 'testnet')).toBeCloseTo((1 / 65536 - 1) * 100);
  });

  test('keeps the next-block deadline across refreshes and renews it for the next block', () => {
    const tip = 50_000;
    const at = (now: number, blockTime = tip, height = 1000) =>
      calcDifficultyAdjustment(blockTime, blockTime - 503 * 60, now, height, 20, 'mainnet', blockTime);

    // At this tip the completed intervals imply 60s * 1.2 = 72s.
    for (const elapsed of [0, 6, 13, 71, 72, 90]) {
      const estimate = at(tip + elapsed);
      expect(estimate.estimatedRetargetDate).toBe((tip + 72) * 1000);
      expect(estimate.remainingTime).toBe(Math.max(0, 72 - elapsed) * 1000);
    }

    const next = at(tip + 90, tip + 90, 1001);
    expect(next.nextRetargetHeight).toBe(1002);
    expect(next.estimatedRetargetDate).toBe((tip + 90 + 72) * 1000);
    expect(next.remainingTime).toBe(72_000);
  });

  test('keeps the published deadline during indexing and renews it for a replacement tip', () => {
    const tip = 50_000;
    let block = { id: 'original', height: 1000, timestamp: tip } as BlockExtended;
    jest.useFakeTimers({ now: tip * 1000 });
    try {
      jest.spyOn(blocks, 'getBlocks').mockImplementation(() => [block]);
      jest.spyOn(blocks, 'getPreviousDifficultyRetarget').mockReturnValue(0);
      const history = jest.spyOn(blocks, 'getQuarterEpochBlockTime').mockReturnValue(null);

      expect(difficultyAdjustment.getDifficultyAdjustment()?.remainingTime).toBe(60_000);
      jest.setSystemTime((tip + 6) * 1000);
      history.mockReturnValue(tip + 6 - 503 * 90);
      expect(difficultyAdjustment.getDifficultyAdjustment()?.remainingTime).toBe(54_000);

      block = { ...block, id: 'replacement', timestamp: tip + 6 };
      expect(difficultyAdjustment.getDifficultyAdjustment()?.remainingTime).toBe(90_000);
    } finally {
      jest.restoreAllMocks();
      jest.useRealTimers();
    }
  });

  test('starts at receipt of an older-timestamped tip and keeps the deadline across indexing and polling', () => {
    const parent = { id: 'parent', height: 1000, timestamp: 50_000, bits: 0x1d000200 } as BlockExtended;
    const next = { id: 'child', height: 1001, previousblockhash: parent.id, timestamp: 50_030, bits: 0x1d000100 } as BlockExtended;
    const cached = [parent];
    const receivedAt = next.timestamp + 180;
    jest.useFakeTimers({ now: receivedAt * 1000 });
    try {
      jest.spyOn(blocks, 'getBlocks').mockReturnValue(cached);
      jest.spyOn(blocks, 'getObservedTipTime').mockImplementation(id => id === next.id ? receivedAt : undefined);
      jest.spyOn(blocks, 'getPreviousDifficultyRetarget').mockReturnValue(0);
      const history = jest.spyOn(blocks, 'getQuarterEpochBlockTime').mockReturnValue(next.timestamp - 503 * 60);
      const announced = difficultyAdjustment.getDifficultyAdjustment(next);
      expect(announced).toMatchObject({
        previousTime: next.timestamp, nextRetargetHeight: 1002, previousRetarget: 100, remainingTime: 120_000,
        estimatedRetargetDate: (receivedAt + 120) * 1000,
      });

      expect(difficultyAdjustment.getDifficultyAdjustment()?.nextRetargetHeight).toBe(1001);
      cached.push(next);
      history.mockReturnValue(null);
      jest.setSystemTime((receivedAt + 6) * 1000);
      expect(difficultyAdjustment.getDifficultyAdjustment()).toMatchObject({
        estimatedRetargetDate: announced?.estimatedRetargetDate, remainingTime: 114_000, nextRetargetHeight: 1002,
      });
    } finally {
      jest.restoreAllMocks();
      jest.useRealTimers();
    }
  });

  test('should calculate Difficulty change from bits fields of two blocks', () => {
    // Check same exponent + check min max for output
    expect(calcBitsDifference(0x1d000200, 0x1d000100)).toEqual(100);
    expect(calcBitsDifference(0x1d000400, 0x1d000100)).toEqual(300);
    expect(calcBitsDifference(0x1d000800, 0x1d000100)).toEqual(300); // Actually 700
    expect(calcBitsDifference(0x1d000100, 0x1d000200)).toEqual(-50);
    expect(calcBitsDifference(0x1d000100, 0x1d000400)).toEqual(-75);
    expect(calcBitsDifference(0x1d000100, 0x1d000800)).toEqual(-75); // Actually -87.5
    // Check new higher exponent
    expect(calcBitsDifference(0x1c000200, 0x1d000001)).toEqual(100);
    expect(calcBitsDifference(0x1c000400, 0x1d000001)).toEqual(300);
    expect(calcBitsDifference(0x1c000800, 0x1d000001)).toEqual(300);
    expect(calcBitsDifference(0x1c000100, 0x1d000002)).toEqual(-50);
    expect(calcBitsDifference(0x1c000100, 0x1d000004)).toEqual(-75);
    expect(calcBitsDifference(0x1c000100, 0x1d000008)).toEqual(-75);
    // Check new lower exponent
    expect(calcBitsDifference(0x1d000002, 0x1c000100)).toEqual(100);
    expect(calcBitsDifference(0x1d000004, 0x1c000100)).toEqual(300);
    expect(calcBitsDifference(0x1d000008, 0x1c000100)).toEqual(300);
    expect(calcBitsDifference(0x1d000001, 0x1c000200)).toEqual(-50);
    expect(calcBitsDifference(0x1d000001, 0x1c000400)).toEqual(-75);
    expect(calcBitsDifference(0x1d000001, 0x1c000800)).toEqual(-75);
    // Check error when exponents are too far apart
    expect(() => calcBitsDifference(0x1d000001, 0x1a000800)).toThrow(
      /Impossible exponent difference/
    );
    // Check invalid inputs
    expect(() => calcBitsDifference(0x7f000001, 0x1a000800)).toThrow(
      /Invalid bits/
    );
    expect(() => calcBitsDifference(0, 0x1a000800)).toThrow(/Invalid bits/);
    expect(() => calcBitsDifference(100.2783, 0x1a000800)).toThrow(
      /Invalid bits/
    );
    expect(() => calcBitsDifference(0x00800000, 0x1a000800)).toThrow(
      /Invalid bits/
    );
    expect(() => calcBitsDifference(0x1c000000, 0x1a000800)).toThrow(
      /Invalid bits/
    );
  });
});
