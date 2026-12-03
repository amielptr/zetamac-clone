const test = require('node:test');
const assert = require('node:assert');
const { io } = require('socket.io-client');
const { createServer } = require('../server/index');
const { DEFAULTS } = require('../server/defaults');

function connect(url, uid, name) {
  return new Promise(function (resolve, reject) {
    const socket = io(url, {
      auth: { uid: uid, name: name },
      transports: ['websocket'],
      forceNew: true,
    });
    socket.on('connect', function () {
      resolve(socket);
    });
    socket.on('connect_error', reject);
  });
}

function emitAck(socket, event, payload) {
  return new Promise(function (resolve) {
    socket.emit(event, payload, resolve);
  });
}

function once(socket, event) {
  return new Promise(function (resolve) {
    socket.once(event, resolve);
  });
}

test('tournament rounds accumulate totals', async function (t) {
  const server = createServer({ dbPath: ':memory:' });
  await new Promise(function (resolve) {
    server.httpServer.listen(0, resolve);
  });
  const port = server.httpServer.address().port;
  const url = 'http://127.0.0.1:' + port;
  const a = await connect(url, 'ta', 'Ann');
  const b = await connect(url, 'tb', 'Ben');
  t.after(function () {
    a.close();
    b.close();
    server.io.close();
    server.httpServer.close();
    server.db.close();
  });

  const created = await emitAck(a, 'room:create', { settings: DEFAULTS });
  const code = created.code;
  await emitAck(b, 'room:join', { code: code });
  const tournament = await emitAck(a, 'room:tournament', { rounds: 2 });
  assert.equal(tournament.ok, true);

  await emitAck(a, 'room:ready', { ready: true, settings: DEFAULTS });
  await emitAck(b, 'room:ready', { ready: true, settings: DEFAULTS });
  await emitAck(a, 'room:start', {});

  let resultsP = once(a, 'match:results');
  await emitAck(a, 'room:finish', { score: 10 });
  await emitAck(b, 'room:finish', { score: 5 });
  let res = await resultsP;
  assert.equal(res.tournament.round, 1);
  assert.equal(res.tournament.complete, false);
  assert.equal(res.tournament.totals.ta, 10);
  assert.equal(res.tournament.totals.tb, 5);

  const next = await emitAck(a, 'room:next', {});
  assert.equal(next.ok, true);
  await emitAck(a, 'room:ready', { ready: true, settings: DEFAULTS });
  await emitAck(b, 'room:ready', { ready: true, settings: DEFAULTS });
  await emitAck(a, 'room:start', {});

  resultsP = once(a, 'match:results');
  await emitAck(a, 'room:finish', { score: 1 });
  await emitAck(b, 'room:finish', { score: 8 });
  res = await resultsP;
  assert.equal(res.tournament.round, 2);
  assert.equal(res.tournament.complete, true);
  assert.equal(res.tournament.totals.ta, 11);
  assert.equal(res.tournament.totals.tb, 13);
});

test('bot opponent and party chat', async function (t) {
  const server = createServer({ dbPath: ':memory:' });
  await new Promise(function (resolve) {
    server.httpServer.listen(0, resolve);
  });
  const port = server.httpServer.address().port;
  const url = 'http://127.0.0.1:' + port;
  const a = await connect(url, 'ba', 'Ann');
  t.after(function () {
    a.close();
    server.io.close();
    server.httpServer.close();
    server.db.close();
  });

  const created = await emitAck(a, 'room:create', { settings: DEFAULTS });
  const code = created.code;

  const stateP = once(a, 'room:state');
  const add = await emitAck(a, 'room:addBot', { difficulty: 'hard' });
  assert.equal(add.ok, true);
  const state = await stateP;
  assert.equal(state.players.length, 2);
  assert.ok(state.players.some(function (p) { return p.isBot; }));
  assert.ok(state.bot && state.bot.difficulty === 'hard');

  const chatP = once(a, 'room:chat');
  a.emit('room:chat', { text: 'hello' });
  const message = await chatP;
  assert.equal(message.name, 'Ann');
  assert.equal(message.text, 'hello');

  assert.equal((await emitAck(a, 'room:ready', { ready: true, settings: DEFAULTS })).ok, true);
  const resultsP = once(a, 'match:results');
  const start = await emitAck(a, 'room:start', {});
  assert.equal(start.ok, true);
  await emitAck(a, 'room:finish', { score: 10 });
  const results = await resultsP;
  assert.equal(results.results.length, 2);
  assert.ok(results.results.some(function (r) { return r.isBot; }));
  const human = results.results.find(function (r) { return !r.isBot; });
  assert.equal(human.score, 10);
  assert.equal(human.rating, null);
});

test('two player party match', async function (t) {
  const server = createServer({ dbPath: ':memory:' });
  await new Promise(function (resolve) {
    server.httpServer.listen(0, resolve);
  });
  const port = server.httpServer.address().port;
  const url = 'http://127.0.0.1:' + port;

  const a = await connect(url, 'ua', 'Alice');
  const b = await connect(url, 'ub', 'Bob');
  t.after(function () {
    a.close();
    b.close();
    server.io.close();
    server.httpServer.close();
    server.db.close();
  });

  const created = await emitAck(a, 'room:create', { settings: DEFAULTS });
  assert.equal(created.ok, true);
  const code = created.code;
  assert.equal(code.length, 6);

  const joined = await emitAck(b, 'room:join', { code: code });
  assert.equal(joined.ok, true);
  assert.equal(joined.room.players.length, 2);

  const settings60 = { ...DEFAULTS, duration: 60 };
  const changed = await emitAck(a, 'room:settings', { settings: settings60 });
  assert.equal(changed.ok, true);
  const deniedChange = await emitAck(b, 'room:settings', { settings: settings60 });
  assert.ok(deniedChange.error);

  const badReady = await emitAck(b, 'room:ready', {
    ready: true,
    settings: { ...settings60, add: false },
  });
  assert.ok(badReady.error);

  assert.equal(
    (await emitAck(a, 'room:ready', { ready: true, settings: settings60 })).ok,
    true,
  );
  const startErr = await emitAck(a, 'room:start', {});
  assert.ok(startErr.error);

  assert.equal(
    (await emitAck(b, 'room:ready', { ready: true, settings: settings60 })).ok,
    true,
  );

  const startA = once(a, 'match:start');
  const startB = once(b, 'match:start');
  const start = await emitAck(a, 'room:start', {});
  assert.equal(start.ok, true);
  const starts = await Promise.all([startA, startB]);
  assert.equal(starts[0].seed, starts[1].seed);
  assert.equal(starts[0].startAt, starts[1].startAt);
  assert.equal(starts[0].duration, 60);
  assert.equal(typeof starts[0].seed, 'number');

  const scoresPromise = once(b, 'room:scores');
  a.emit('room:score', { score: 7 });
  const scores = await scoresPromise;
  assert.equal(scores.scores.ua, 7);

  const spectator = await connect(url, 'us', 'Spec');
  const spec = await emitAck(spectator, 'room:spectate', { code: code });
  assert.equal(spec.ok, true);
  assert.equal(spec.spectator, true);
  const specScores = once(spectator, 'room:scores');
  a.emit('room:score', { score: 8 });
  const seen = await specScores;
  assert.equal(seen.scores.ua, 8);
  spectator.close();

  const resultsA = once(a, 'match:results');
  const resultsB = once(b, 'match:results');
  await emitAck(a, 'room:finish', { score: 40 });
  await emitAck(b, 'room:finish', { score: 55 });
  const results = await Promise.all([resultsA, resultsB]);

  assert.equal(results[0].results.length, 2);
  assert.equal(results[0].results[0].name, 'Bob');
  assert.equal(results[0].results[0].score, 55);
  assert.ok(results[0].results[0].percentiles);
  assert.equal(results[0].isDefault, true);
  assert.equal(results[0].results[0].rating.after, 1016);
  assert.equal(results[0].results[1].rating.after, 984);

  assert.equal(server.db.userGames('ua').length, 1);
  assert.equal(server.db.userGames('ub').length, 1);
  const board = server.db.leaderboard(60, 10);
  assert.equal(board[0].best, 55);

  const c = await connect(url, 'uc', 'Cara');
  const invitePromise = once(c, 'invite');
  const invited = await emitAck(a, 'challenge:invite', { targetUid: 'uc' });
  assert.equal(invited.online, true);
  const invite = await invitePromise;
  assert.equal(invite.code, code);
  c.close();
});
