import { observedBlockFeeRates } from '../../api/nito-block-fee-rates';

test('preserves the fractional rate of the heavier transaction in block 1129280', () => {
  const rate = 4 * 1832 / 3665;
  expect(observedBlockFeeRates([{ fee: '2295', weight: 1836 }, { fee: '1832', weight: 3665 }])).toEqual({
    feeRange: [rate, rate, rate, rate, 5, 5, 5],
    medianFee: rate,
    feeRateSample: { paidTxCount: 2, medianTxFee: '1832', medianTxWeight: 3665 },
  });
  expect(observedBlockFeeRates([{ fee: '3765', weight: 3012 }]).feeRange).toEqual(Array(7).fill(5));
});

test('distinguishes the minimum from p10 and counts only paying transactions', () => {
  const stats = observedBlockFeeRates([{ fee: '0', weight: 40 }, { fee: '200', weight: 400 }, { fee: '240', weight: 400 }]);
  expect(stats.feeRange).toEqual([0, 2, 2, 2, 2.4, 2.4, 2.4]);
  expect(stats.feeRateSample.paidTxCount).toBe(2);
  expect(observedBlockFeeRates([]).feeRange).toEqual(Array(7).fill(0));
});

test('orders nearly equal fees beyond JavaScript integer precision before choosing the median', () => {
  const entries = ['9007199254740993', '9007199254740992'].map(fee => ({ fee, weight: 400 }));
  expect(observedBlockFeeRates(entries).feeRateSample.medianTxFee).toBe('9007199254740992');
});
