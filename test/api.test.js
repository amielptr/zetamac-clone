const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../server/index');
const { DEFAULTS } = require('../server/defaults');

function postJson(url, body) {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('rest api', async function (t) {
  const server = createServer({ dbPath: ':memory:' });
  await new Promise(function (resolve) {
    server.httpServer.listen(0, resolve);
  });
  const port = server.httpServer.address().port;
  const base = 'http://127.0.0.1:' + port + '/api';
  t.after(function () {
    server.io.close();
    server.httpServer.close();
    server.db.close();
  });

  let res = await fetch(base + '/health');
  assert.equal(res.status, 200);

  res = await postJson(base + '/games', {
    uid: 'u1',
    name: 'Alice',
    settings: DEFAULTS,
    score: 50,
    problems: [
      { op: 'add', problem: '2 + 3', answer: '5', timeMs: 1500 },
      { op: 'mul', problem: '3 * 4', answer: '12', timeMs: 2500 },
    ],
  });
  let body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.isDefault, true);
  assert.ok(body.percentiles && body.percentiles.world !== null);
  assert.ok(body.worldReference && body.worldReference.anchors.length >= 5);

  res = await postJson(base + '/games', {
    uid: 'u1',
    name: 'Alice',
    settings: { ...DEFAULTS, sq: true },
    score: 5,
  });
  body = await res.json();
  assert.equal(body.isDefault, false);
  assert.ok(body.percentiles && body.percentiles.world !== null);
  assert.ok(body.worldReference && body.worldReference.anchors.length >= 5);

  res = await fetch(base + '/stats?uid=u1');
  body = await res.json();
  assert.equal(body.totalGames, 2);
  assert.equal(body.user.name, 'Alice');
  assert.ok(body.worldReference && body.worldReference.anchors.length >= 5);
  assert.equal(body.opBreakdown.length, 2);
  assert.equal(body.slowestProblems[0].timeMs, 2500);

  res = await fetch(base + '/leaderboard?duration=120');
  body = await res.json();
  assert.equal(body.rows.length, 1);
  assert.equal(body.rows[0].best, 50);

  res = await postJson(base + '/games', { score: 5 });
  assert.equal(res.status, 400);

  res = await fetch(base + '/leaderboard?duration=45');
  assert.equal(res.status, 400);

  res = await fetch(base + '/stats');
  assert.equal(res.status, 400);
});
