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

  const solo = db.percentilesFor(50, 120);
  assert.equal(solo.userBaseSample, 1);
  assert.equal(solo.userBase, 50);
  assert.ok(solo.world !== null);

  db.upsertUser('u2', 'Bob');
  db.recordGame({ userId: 'u2', name: 'Bob', settings: DEFAULTS, score: 80 });

  const at50 = db.percentile(50, 120);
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
  db.close();
});

test('world reference is seeded into and read from the database', function () {
  const db = createDb(':memory:');
  const reference = db.worldReference(120);
  assert.ok(reference.anchors.length >= 5);
  assert.ok(reference.version);
  assert.ok(reference.source.indexOf('ZetaLog') !== -1);

  const fromDb = db.percentilesFor(45, 120);
  assert.equal(fromDb.world, worldPercentile(45, 120));
  assert.ok(db.percentilesFor(120, 120).world > fromDb.world);

  const ref60 = db.worldReference(60);
  assert.ok(ref60.anchors.length >= 5);
  db.close();
});
