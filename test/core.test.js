const test = require('node:test');
const assert = require('node:assert');
const { DEFAULTS, isDefault, settingsKey } = require('../server/defaults');
const { worldPercentile } = require('../server/world');
const { createDb } = require('../server/db');

test('default settings detection', function () {
  assert.equal(isDefault(DEFAULTS), true);
  assert.equal(isDefault({ ...DEFAULTS, duration: 600 }), false);
  assert.equal(isDefault({ ...DEFAULTS, sq: true }), false);
  assert.equal(isDefault({ ...DEFAULTS, add_left_min: 1 }), false);
  assert.equal(isDefault({ ...DEFAULTS, sub: false }), false);
  assert.equal(isDefault({ ...DEFAULTS, duration: 60 }), true);
});

test('settings key is stable and sensitive', function () {
  assert.equal(settingsKey(DEFAULTS), settingsKey({ ...DEFAULTS }));
  assert.notEqual(settingsKey(DEFAULTS), settingsKey({ ...DEFAULTS, duration: 60 }));
  assert.notEqual(settingsKey(DEFAULTS), settingsKey({ ...DEFAULTS, mul_left_max: 13 }));
});

test('world percentile is monotonic and bounded', function () {
  assert.equal(worldPercentile(0, 120), 0);
  assert.equal(worldPercentile(1000000, 120), 100);
  const a = worldPercentile(30, 120);
  const b = worldPercentile(50, 120);
  const c = worldPercentile(100, 120);
  assert.ok(a < b && b < c);
  assert.ok(a >= 0 && c <= 100);
  assert.ok(worldPercentile(10, 30) > worldPercentile(10, 120));
});

test('database records, ranks and excludes custom scores', function () {
  const db = createDb(':memory:');
  db.upsertUser('u1', 'Alice');
  const recorded = db.recordGame({
    userId: 'u1',
    name: 'Alice',
    settings: DEFAULTS,
    score: 50,
  });
  assert.equal(recorded.isDefault, true);

  const solo = db.percentilesFor(50, DEFAULTS);
  assert.equal(solo.userBaseSample, 1);
  assert.equal(solo.userBase, 50);
  assert.ok(solo.world !== null);

  db.upsertUser('u2', 'Bob');
  db.recordGame({ userId: 'u2', name: 'Bob', settings: DEFAULTS, score: 80 });

  const at50 = db.percentile(50, DEFAULTS);
  assert.ok(at50.percentile < 50);

  let board = db.leaderboard(120, 10);
  assert.equal(board.length, 2);
  assert.equal(board[0].name, 'Bob');
  assert.equal(board[0].best, 80);

  db.recordGame({
    userId: 'u1',
    name: 'Alice',
    settings: { ...DEFAULTS, sq: true },
    score: 999,
  });
  board = db.leaderboard(120, 10);
  assert.equal(board[0].best, 80);

  const stats = db.computeStats('u1');
  assert.equal(stats.totalGames, 2);
  assert.equal(stats.bestByDuration[120], 999);
  assert.equal(stats.defaultPercentiles.score, 50);
  assert.equal(stats.distribution.length > 0, true);

  db.recordGame({
    userId: 'u1',
    name: 'Alice',
    settings: DEFAULTS,
    score: 3,
    problems: [
      { op: 'add', problem: '2 + 3', answer: '5', timeMs: 1200, wrong: 1 },
      { op: 'mul', problem: '3 * 4', answer: '12', timeMs: 3400 },
      { op: 'sub', problem: '9 - 4', answer: '5', timeMs: 800 },
    ],
  });
  const withProblems = db.computeStats('u1');
  assert.equal(withProblems.opBreakdown.length, 3);
  const add = withProblems.opBreakdown.find(function (row) {
    return row.op === 'add';
  });
  assert.equal(add.count, 1);
  assert.equal(add.avgMs, 1200);
  assert.equal(add.wrong, 1);
  assert.equal(add.accuracy, 50);
  assert.equal(withProblems.slowestProblems[0].timeMs, 3400);
  assert.ok(withProblems.recentMisses.length >= 1);
  assert.equal(withProblems.recentMisses[0].problem, '2 + 3');
  assert.ok(withProblems.percentileHistory.length >= 1);
  db.close();
});

test('elo ratings update from party results', function () {
  const db = createDb(':memory:');
  db.upsertUser('x', 'X');
  db.upsertUser('y', 'Y');
  assert.equal(db.getRating('x').rating, 1000);
  const updates = db.applyElo([
    { userId: 'x', score: 55 },
    { userId: 'y', score: 40 },
  ]);
  assert.equal(updates.x.after, 1016);
  assert.equal(updates.y.after, 984);
  const board = db.rankedLeaderboard(10);
  assert.equal(board[0].userId, 'x');
  assert.equal(board[0].rating, 1016);
  db.close();
});

test('world reference is seeded into and read from the database', function () {
  const db = createDb(':memory:');
  const reference = db.worldReference(DEFAULTS);
  assert.ok(reference.anchors.length >= 5);
  assert.ok(reference.version);
  assert.ok(reference.source.indexOf('ZetaLog') !== -1);

  const fromDb = db.percentilesFor(45, DEFAULTS);
  assert.equal(fromDb.world, worldPercentile(45, 120));
  assert.ok(db.percentilesFor(120, DEFAULTS).world > fromDb.world);

  const ref60 = db.worldReference({ ...DEFAULTS, duration: 60 });
  assert.ok(ref60.anchors.length >= 5);
  db.close();
});

test('different settings produce different world distributions', function () {
  const db = createDb(':memory:');
  const base = db.worldReference(DEFAULTS);
  const custom = db.worldReference({ ...DEFAULTS, sq: true, cube: true });
  const baseMedian = base.anchors.find(function (a) {
    return a.percentile === 50;
  }).score;
  const customMedian = custom.anchors.find(function (a) {
    return a.percentile === 50;
  }).score;
  assert.notEqual(baseMedian, customMedian);
  assert.ok(customMedian < baseMedian, 'harder settings should scale scores down');

  const easy = db.worldReference({
    ...DEFAULTS,
    add_left_max: 20,
    add_right_max: 20,
    mul_left_max: 6,
    mul_right_max: 20,
  });
  const easyMedian = easy.anchors.find(function (a) {
    return a.percentile === 50;
  }).score;
  assert.ok(easyMedian > baseMedian, 'easier settings should scale scores up');
  db.close();
});
