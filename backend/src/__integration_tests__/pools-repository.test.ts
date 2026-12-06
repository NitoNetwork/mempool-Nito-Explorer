import PoolsRepository from '../repositories/PoolsRepository';
import DB from '../database';
import { setupTestDatabase, waitForDatabase, cleanupTestData, insertTestBlock, insertTestPool } from './test-helpers';

describe('PoolsRepository Integration Tests', () => {
  beforeAll(async () => {
    await waitForDatabase();
    await setupTestDatabase();
  }, 120000);

  beforeEach(async () => {
    await cleanupTestData();
  });

  afterAll(async () => {
    await cleanupTestData();
  });

  test('counts canonical blocks once per payout identity and preserves network totals and exact rewards', async () => {
    const first = await insertTestPool({ name: 'Shared label', slug: 'first' });
    const second = await insertTestPool({ name: 'Shared label', slug: 'second' });
    const inactive = await insertTestPool({ name: 'Older pool', slug: 'older' });
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000 - 3_600_000);
    await insertTestBlock({ height: 10, hash: 'canonical', poolId: first, tx_count: 1, blockTimestamp: daysAgo(0) });
    await insertTestBlock({ height: 10, hash: 'orphan', poolId: first, tx_count: 1, blockTimestamp: daysAgo(0) });
    await insertTestBlock({ height: 9, hash: 'two-days', poolId: first, blockTimestamp: daysAgo(2) });
    await insertTestBlock({ height: 8, hash: 'six-days', poolId: second, blockTimestamp: daysAgo(6) });
    await insertTestBlock({ height: 7, hash: 'old', poolId: inactive, blockTimestamp: daysAgo(35) });
    await insertTestBlock({ height: 11, hash: 'unattributed', poolId: null, blockTimestamp: daysAgo(0) });
    await DB.query("UPDATE blocks SET stale = 1 WHERE hash = 'orphan'");
    await DB.query("UPDATE blocks SET reward = 9007199254740993 WHERE hash = 'canonical'");
    await DB.query(`INSERT INTO blocks_audits (height, hash, time, missing_txs, added_txs, match_rate)
      VALUES (10, 'canonical', NOW(), '[]', '[]', 88), (10, 'orphan', NOW(), '[]', '[]', 11)`);

    const activity = await PoolsRepository.$getPoolActivity('all');
    expect(activity.pools.map(pool => pool.poolId)).toEqual([first, second]);
    expect(activity.byId.get(first)).toMatchObject({
      blockCount: 2, emptyBlocks: 1, blockCount24h: 1, blockCount3d: 2, blockCount1w: 2,
      totalReward: '9007199254740993', avgMatchRate: 88,
    });
    expect(activity.totals).toEqual({ blockCount: 4, blockCount24h: 2, blockCount3d: 3, blockCount1w: 4 });
  });

  test('should insert and retrieve a pool', async () => {
    const poolData = {
      name: 'Foundry USA',
      slug: 'foundryusa',
      link: 'https://foundrydigital.com',
      addresses: JSON.stringify(['bc1qxhmdufsvnuaaaer4ynz88fspdsxq2h9e9cetdj']),
      regexes: JSON.stringify(['/Foundry USA Pool/'])
    };

    const poolId = await insertTestPool(poolData);
    expect(poolId).toBeGreaterThan(0);

    const pools = await PoolsRepository.$getPools();
    const insertedPool = pools.find(p => p.id === poolId);

    expect(insertedPool).toBeDefined();
    expect(insertedPool?.name).toBe(poolData.name);
    expect(insertedPool?.slug).toBe(poolData.slug);
  });

  test('should get pool by slug', async () => {
    await insertTestPool({
      name: 'AntPool',
      slug: 'antpool',
      link: 'https://antpool.com'
    });

    const pool = await PoolsRepository.$getPool('antpool');

    expect(pool).toBeDefined();
    expect(pool!.name).toBe('AntPool');
    expect(pool!.slug).toBe('antpool');
  });

  test('should get all pools', async () => {
    await insertTestPool({
      name: 'Pool 1',
      slug: 'pool-1'
    });
    await insertTestPool({
      name: 'Pool 2',
      slug: 'pool-2'
    });
    await insertTestPool({
      name: 'Pool 3',
      slug: 'pool-3'
    });

    const pools = await PoolsRepository.$getPools();

    expect(pools.length).toBeGreaterThanOrEqual(3);
  });

  test('should handle pool with addresses', async () => {
    const addresses = ['bc1qtest1', 'bc1qtest2', '3TestAddress'];
    await insertTestPool({
      name: 'Multi Address Pool',
      slug: 'multi-address-pool',
      addresses: JSON.stringify(addresses)
    });

    const pool = await PoolsRepository.$getPool('multi-address-pool', false);

    expect(pool).toBeDefined();
    const poolAddresses = JSON.parse(pool!.addresses);
    expect(poolAddresses).toHaveLength(3);
    expect(poolAddresses).toContain('bc1qtest1');
  });

  test('should handle pool with regexes', async () => {
    const regexes = ['/Pool Name/', '/Alternative Name/'];
    await insertTestPool({
      name: 'Regex Pool',
      slug: 'regex-pool',
      regexes: JSON.stringify(regexes)
    });

    const pool = await PoolsRepository.$getPool('regex-pool', false);

    expect(pool).toBeDefined();
    const poolRegexes = JSON.parse(pool!.regexes);
    expect(poolRegexes).toHaveLength(2);
    expect(poolRegexes[0]).toBe('/Pool Name/');
  });

  test('should handle non-existent pool', async () => {
    const pool = await PoolsRepository.$getPool('non-existent-pool-slug');
    expect(pool).toBeNull();
  });

  test('should update pool information', async () => {
    const poolDbId = await insertTestPool({
      name: 'Original Pool Name',
      slug: 'original-pool'
    });

    // Update the pool name
    await PoolsRepository.$renameMiningPool(poolDbId, 'updated-pool', 'Updated Pool Name');

    const pool = await PoolsRepository.$getPool('updated-pool');
    expect(pool).toBeDefined();
    expect(pool!.name).toBe('Updated Pool Name');
  });
});

