import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TOP_LIMIT,
  MemoryLeaderboardStore,
  LeaderboardError,
  sanitizePlayerName,
  validateFinishPayload
} from '../lib/leaderboard.js';

function createFakeClock(start = 1_700_000_000_000) {
  let now = start;
  return {
    now: () => now,
    advance: (ms) => {
      now += ms;
    }
  };
}

test('sanitizePlayerName trims, collapses whitespace, removes control chars, and enforces 1-16 chars', () => {
  assert.equal(sanitizePlayerName('  闪电   小哥\u0007 '), '闪电 小哥');
  assert.equal(sanitizePlayerName('   '), null);
  assert.equal(sanitizePlayerName(''), null);
  assert.equal(sanitizePlayerName('1234567890123456'), '1234567890123456');
  assert.equal(sanitizePlayerName('12345678901234567'), null);
  assert.equal(sanitizePlayerName(123), null);
});

test('validateFinishPayload enforces score ranges and consistency', () => {
  const valid = validateFinishPayload({
    sessionId: '11111111-1111-4111-8111-111111111111',
    money: 215.67,
    delivered: 12,
    onTimeRate: 92,
    maxCombo: 7,
    strategy: 'optimal'
  });
  assert.equal(valid.money, 215.7);
  assert.equal(valid.strategy, 'optimal');

  assert.throws(
    () =>
      validateFinishPayload({
        sessionId: '11111111-1111-4111-8111-111111111111',
        money: 50,
        delivered: 0,
        onTimeRate: 100,
        maxCombo: 0,
        strategy: 'greedy'
      }),
    LeaderboardError
  );

  assert.throws(
    () =>
      validateFinishPayload({
        sessionId: '11111111-1111-4111-8111-111111111111',
        money: 2000,
        delivered: 10,
        onTimeRate: 100,
        maxCombo: 5,
        strategy: 'greedy'
      }),
    LeaderboardError
  );
});

test('Top 30 ranking computes exact ranks across 35 runs, handles ties, and restricts name claims to #1-#30', async () => {
  const clock = createFakeClock();
  const store = new MemoryLeaderboardStore({ clock: clock.now });

  const results = [];
  // Insert 30 runs with earnings from 300 down to 10 (step 10)
  for (let i = 0; i < 30; i++) {
    const { sessionId } = await store.startSession();
    clock.advance(180_000);
    const money = 300 - i * 10;
    const res = await store.finishRun({
      sessionId,
      money,
      delivered: 10,
      onTimeRate: 80,
      maxCombo: 5,
      strategy: 'greedy'
    });
    assert.equal(res.canSubmitName, true);
    assert.ok(res.claimToken);
    results.push(res);
  }

  // Run #31: below Top 30 cutoff (10 RMB) -> exact rank 31, cannot submit name, gap = 5.0
  const s31 = await store.startSession();
  clock.advance(180_000);
  const r31 = await store.finishRun({
    sessionId: s31.sessionId,
    money: 5,
    delivered: 1,
    onTimeRate: 100,
    maxCombo: 1,
    strategy: 'urgent'
  });
  assert.equal(r31.rank, 31);
  assert.equal(r31.totalRuns, 31);
  assert.equal(r31.canSubmitName, false);
  assert.equal(r31.claimToken, null);
  assert.equal(r31.cutoffMoney, 10);
  assert.equal(r31.gapToTop30, 5);
  assert.equal(r31.beatPercent, 0);

  // Attempting to claim name on rank 31 must fail with 403
  await assert.rejects(
    () =>
      store.claimName({
        runId: r31.runId,
        claimToken: '00000000000000000000000000000000',
        playerName: '违规玩家'
      }),
    (err) => err instanceof LeaderboardError && err.statusCode === 403
  );

  // Run #32 ties #1 money (300) with HIGHER onTimeRate (95 > 80) -> takes rank #1!
  const s32 = await store.startSession();
  clock.advance(180_000);
  const r32 = await store.finishRun({
    sessionId: s32.sessionId,
    money: 300,
    delivered: 12,
    onTimeRate: 95,
    maxCombo: 10,
    strategy: 'optimal'
  });
  assert.equal(r32.rank, 1);
  assert.equal(r32.totalRuns, 32);
  assert.equal(r32.canSubmitName, true);
  assert.equal(r32.beatPercent, 100);
  assert.equal(r32.leaderboard.entries.length, TOP_LIMIT);

  // Wrong token fails
  await assert.rejects(
    () =>
      store.claimName({
        runId: r32.runId,
        claimToken: 'deadbeefdeadbeefdeadbeefdeadbeef',
        playerName: '冒充者'
      }),
    (err) => err instanceof LeaderboardError && err.statusCode === 403
  );

  // Valid claim updates leaderboard immediately (cache invalidated)
  const claimed = await store.claimName({
    runId: r32.runId,
    claimToken: r32.claimToken,
    playerName: '  风驰  电掣  '
  });
  assert.equal(claimed.playerName, '风驰 电掣');
  assert.equal(claimed.leaderboard.entries[0].playerName, '风驰 电掣');
  assert.equal(claimed.leaderboard.entries[0].runId, r32.runId);

  // Duplicate submission of same session fails with 409
  await assert.rejects(
    () =>
      store.finishRun({
        sessionId: s32.sessionId,
        money: 300,
        delivered: 12,
        onTimeRate: 95,
        maxCombo: 10,
        strategy: 'optimal'
      }),
    (err) => err instanceof LeaderboardError && err.statusCode === 409
  );
});

test('finishRun rejects missing sessions and too-short rounds', async () => {
  const clock = createFakeClock();
  const store = new MemoryLeaderboardStore({ clock: clock.now });

  await assert.rejects(
    () =>
      store.finishRun({
        sessionId: '22222222-2222-4222-8222-222222222222',
        money: 100,
        delivered: 5,
        onTimeRate: 100,
        maxCombo: 5,
        strategy: 'greedy'
      }),
    LeaderboardError
  );

  const { sessionId } = await store.startSession();
  clock.advance(20_000); // Only 20s elapsed < 160s
  await assert.rejects(
    () =>
      store.finishRun({
        sessionId,
        money: 100,
        delivered: 5,
        onTimeRate: 100,
        maxCombo: 5,
        strategy: 'greedy'
      }),
    LeaderboardError
  );
});
