import { poolLeaders } from '../../api/mining/pool-display-names';

const candidate = (id: number, recentBlocks: number, lastHeight: number, name = 'Pool') => ({
  id, unique_id: id, slug: 'slug' + id, name, addresses: ['address' + id], recentBlocks, lastHeight,
});

describe('exclusive live pool names', () => {
  it('uses the highest count, then the latest block, without transferring old addresses', () => {
    const a = candidate(1, 3, 104);
    const b = candidate(2, 2, 105, ' POOL ');
    expect(poolLeaders([b, a])).toEqual([a]);
    const tied = { ...b, recentBlocks: 3, lastHeight: 106 };
    expect(poolLeaders([a, tied])).toEqual([tied]);
    expect(poolLeaders([{ ...a, recentBlocks: 4, lastHeight: 107 }, tied])[0].addresses).toEqual(['address1']);
    expect(poolLeaders([b, a])).toEqual([a]);
  });

  it('keeps a deterministic inactive entry and rejects placeholders and missing addresses', () => {
    const a = candidate(1, 0, -1), b = candidate(2, 0, -1);
    const c = candidate(3, 1, 100, 'Other');
    expect(poolLeaders([b, a, c, candidate(0, 8, 102), candidate(4, 5, 101, 'abc...def'),
      { ...candidate(5, 9, 103), addresses: [] }])).toEqual([a, c]);
  });
});
