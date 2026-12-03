const crypto = require('node:crypto');
const { normalize, settingsKey, isDefault, OPS } = require('./defaults');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS = 8;

const rooms = new Map();
const userSockets = new Map();

function newCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) {
      return code;
    }
  }
  throw new Error('could not allocate party code');
}

function sanitizeName(value) {
  const clean = String(value || '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .trim()
    .slice(0, 24);
  return clean || 'Player';
}

function publicRoom(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    settings: room.settings,
    status: room.status,
    spectatorCount: room.spectators ? room.spectators.size : 0,
    tournament: {
      rounds: room.tournamentRounds || 0,
      round: room.round || 1,
      totals: totalsObject(room),
    },
    players: Array.from(room.players.values()).map(function (player) {
      return {
        userId: player.id,
        name: player.name,
        ready: player.ready,
        connected: Boolean(player.sockets.size),
        score: player.score,
        finished: player.finished,
      };
    }),
  };
}

function broadcast(io, room) {
  io.to(room.code).emit('room:state', publicRoom(room));
}

function totalsObject(room) {
  const totals = {};
  if (room.totals) {
    room.totals.forEach(function (value, key) {
      totals[key] = value;
    });
  }
  return totals;
}

function addUserSocket(uid, socketId) {
  if (!userSockets.has(uid)) {
    userSockets.set(uid, new Set());
  }
  userSockets.get(uid).add(socketId);
}

function removeUserSocket(uid, socketId) {
  const set = userSockets.get(uid);
  if (!set) {
    return;
  }
  set.delete(socketId);
  if (set.size === 0) {
    userSockets.delete(uid);
  }
}

function isUserOnline(uid) {
  return userSockets.has(uid) && userSockets.get(uid).size > 0;
}

function findRoomByCode(code) {
  return rooms.get(String(code || '').trim().toUpperCase());
}

function removePlayer(io, room, uid) {
  room.players.delete(uid);
  if (room.hostId === uid) {
    const next = Array.from(room.players.values()).find(function (p) {
      return p.sockets.size > 0;
    }) || Array.from(room.players.values())[0];
    room.hostId = next ? next.id : null;
  }
  if (room.players.size === 0) {
    rooms.delete(room.code);
    return;
  }
  broadcast(io, room);
}

function finalizeMatch(io, db, room) {
  if (room.status !== 'playing') {
    return;
  }
  db.finishMatch(room.matchId, Date.now());
  const ranked = isDefault(room.settings);
  const results = Array.from(room.players.values()).map(function (player) {
    return {
      userId: player.id,
      name: player.name,
      score: player.score,
      percentiles: player.percentiles || null,
      rating: null,
    };
  });
  let elo = null;
  if (ranked) {
    elo = db.applyElo(
      results.map(function (entry) {
        return { userId: entry.userId, score: entry.score };
      }),
    );
  }
  results.forEach(function (entry) {
    entry.rating = elo ? elo[entry.userId] : null;
  });
  results.sort(function (a, b) {
    return b.score - a.score;
  });
  let tournament = null;
  if (room.tournamentRounds > 0) {
    results.forEach(function (entry) {
      room.totals.set(entry.userId, (room.totals.get(entry.userId) || 0) + entry.score);
    });
    tournament = {
      rounds: room.tournamentRounds,
      round: room.round,
      complete: room.round >= room.tournamentRounds,
      totals: totalsObject(room),
    };
    room.status = tournament.complete ? 'finished' : 'between';
  } else {
    room.status = 'finished';
  }
  io.to(room.code).emit('match:results', {
    matchId: room.matchId,
    settings: room.settings,
    isDefault: ranked,
    worldReference: db.worldReference(room.settings),
    results: results,
    tournament: tournament,
  });
}

function recordPlayerFinish(db, room, player, score, when, problems) {
  const playedAt = when || Date.now();
  player.score = Math.max(0, Math.floor(Number(score) || 0));
  player.finished = true;
  player.finishedAt = playedAt;
  db.setMatchPlayerScore(room.matchId, player.id, player.score, playedAt);
  db.recordGame({
    userId: player.id,
    name: player.name,
    mode: 'party',
    settings: room.settings,
    score: player.score,
    matchId: room.matchId,
    playedAt: playedAt,
    problems: Array.isArray(problems) ? problems : [],
  });
  player.percentiles = db.percentilesFor(player.score, room.settings);
}

function allFinished(room) {
  return Array.from(room.players.values()).every(function (p) {
    return p.finished;
  });
}

function attach(io, db) {
  io.on('connection', function (socket) {
    const auth = socket.handshake.auth || {};
    const uid = String(auth.uid || '');
    if (!uid) {
      socket.disconnect(true);
      return;
    }
    const name = sanitizeName(auth.name);
    socket.data.uid = uid;
    socket.data.name = name;
    socket.data.code = null;
    addUserSocket(uid, socket.id);
    db.upsertUser(uid, name);

    function ack(fn, payload) {
      if (typeof fn === 'function') {
        fn(payload);
      }
    }

    function currentRoom() {
      if (!socket.data.code) {
        return null;
      }
      return rooms.get(socket.data.code) || null;
    }

    function getPlayer(room) {
      return room ? room.players.get(uid) : null;
    }

    function ensurePlayer(room) {
      let player = room.players.get(uid);
      if (!player) {
        player = {
          id: uid,
          name: name,
          ready: false,
          settingsKey: null,
          score: 0,
          finished: false,
          finishedAt: null,
          percentiles: null,
          sockets: new Set(),
        };
        room.players.set(uid, player);
      }
      player.name = name;
      player.sockets.add(socket.id);
      return player;
    }

    socket.on('room:create', function (payload, callback) {
      const settings = normalize((payload && payload.settings) || {});
      const code = newCode();
      const room = {
        code: code,
        hostId: uid,
        settings: settings,
        key: settingsKey(settings),
        status: 'lobby',
        createdAt: Date.now(),
        players: new Map(),
        spectators: new Set(),
        tournamentRounds: 0,
        round: 1,
        totals: new Map(),
        matchId: null,
        seed: null,
        startAt: null,
      };
      rooms.set(code, room);
      socket.join(code);
      socket.data.code = code;
      socket.data.spectator = false;
      ensurePlayer(room).ready = false;
      ack(callback, { ok: true, code: code, room: publicRoom(room) });
      broadcast(io, room);
    });

    socket.on('room:join', function (payload, callback) {
      const room = findRoomByCode(payload && payload.code);
      if (!room) {
        ack(callback, { error: 'Party not found. Check the code.' });
        return;
      }
      if (room.status !== 'lobby') {
        ack(callback, { error: 'That match has already started.' });
        return;
      }
      if (!room.players.has(uid) && room.players.size >= MAX_PLAYERS) {
        ack(callback, { error: 'That party is full.' });
        return;
      }
      if (socket.data.code && socket.data.code !== room.code) {
        socket.leave(socket.data.code);
      }
      socket.join(room.code);
      socket.data.code = room.code;
      socket.data.spectator = false;
      ensurePlayer(room).ready = false;
      ack(callback, { ok: true, code: room.code, room: publicRoom(room) });
      broadcast(io, room);
    });

    socket.on('room:spectate', function (payload, callback) {
      const room = findRoomByCode(payload && payload.code);
      if (!room) {
        ack(callback, { error: 'Party not found. Check the code.' });
        return;
      }
      socket.join(room.code);
      socket.data.code = room.code;
      socket.data.spectator = true;
      if (!room.spectators) {
        room.spectators = new Set();
      }
      room.spectators.add(uid);
      ack(callback, { ok: true, spectator: true, code: room.code, room: publicRoom(room) });
      if (room.status === 'playing') {
        io.to(socket.id).emit('room:scores', { scores: scoresOf(room) });
      }
      broadcast(io, room);
    });

    socket.on('room:ready', function (payload, callback) {
      const room = currentRoom();
      const player = getPlayer(room);
      if (!room || !player) {
        ack(callback, { error: 'You are not in a party.' });
        return;
      }
      const providedKey =
        payload && payload.settings
          ? settingsKey(normalize(payload.settings))
          : payload && payload.settingsKey
            ? String(payload.settingsKey)
            : null;
      if (!providedKey) {
        ack(callback, { error: 'Settings are required to ready up.' });
        return;
      }
      if (providedKey !== room.key) {
        ack(callback, { error: 'Your settings do not match the party settings.' });
        return;
      }
      player.settingsKey = providedKey;
      player.ready = Boolean(payload && payload.ready);
      ack(callback, { ok: true });
      broadcast(io, room);
    });

    socket.on('room:start', function (payload, callback) {
      const room = currentRoom();
      if (!room) {
        ack(callback, { error: 'You are not in a party.' });
        return;
      }
      if (room.hostId !== uid) {
        ack(callback, { error: 'Only the host can start the match.' });
        return;
      }
      if (room.status === 'playing') {
        ack(callback, { error: 'The match is already running.' });
        return;
      }
      if (room.status === 'between') {
        ack(callback, { error: 'Start the next round first.' });
        return;
      }
      const players = Array.from(room.players.values());
      if (players.length < 2) {
        ack(callback, { error: 'You need at least two players.' });
        return;
      }
      for (const player of players) {
        if (!player.ready) {
          ack(callback, { error: player.name + ' is not ready.' });
          return;
        }
        if (player.settingsKey !== room.key) {
          ack(callback, { error: player.name + ' is using different settings.' });
          return;
        }
      }
      room.status = 'playing';
      room.seed = crypto.randomInt(0, 0xffffffff);
      room.startAt = Date.now() + 3000;
      room.matchId = crypto.randomUUID();
      players.forEach(function (player) {
        player.score = 0;
        player.finished = false;
        player.finishedAt = null;
        player.percentiles = null;
      });
      db.createMatch({
        id: room.matchId,
        code: room.code,
        settings: room.settings,
        players: players.map(function (p) {
          return { id: p.id, name: p.name };
        }),
      });
      ack(callback, { ok: true });
      io.to(room.code).emit('match:start', {
        matchId: room.matchId,
        seed: room.seed,
        startAt: room.startAt,
        startInMs: 3000,
        duration: room.settings.duration,
        settings: room.settings,
        players: players.map(function (p) {
          return { userId: p.id, name: p.name };
        }),
      });
      broadcast(io, room);
    });

    socket.on('room:score', function (payload) {
      const room = currentRoom();
      const player = getPlayer(room);
      if (!room || !player || room.status !== 'playing' || player.finished) {
        return;
      }
      player.score = Math.max(0, Math.floor(Number(payload && payload.score) || 0));
      const scores = {};
      room.players.forEach(function (p) {
        scores[p.id] = p.score;
      });
      io.to(room.code).emit('room:scores', { scores: scores });
    });

    socket.on('room:finish', function (payload, callback) {
      const room = currentRoom();
      const player = getPlayer(room);
      if (!room || !player) {
        ack(callback, { error: 'You are not in a party.' });
        return;
      }
      if (room.status !== 'playing') {
        ack(callback, { error: 'The match is not running.' });
        return;
      }
      if (!player.finished) {
        recordPlayerFinish(db, room, player, payload && payload.score, Date.now(), payload && payload.problems);
      }
      const scores = {};
      room.players.forEach(function (p) {
        scores[p.id] = p.score;
      });
      io.to(room.code).emit('room:scores', { scores: scores });
      ack(callback, { ok: true });
      if (allFinished(room)) {
        finalizeMatch(io, db, room);
      }
    });

    socket.on('room:settings', function (payload, callback) {
      const room = currentRoom();
      if (!room) {
        ack(callback, { error: 'You are not in a party.' });
        return;
      }
      if (room.hostId !== uid) {
        ack(callback, { error: 'Only the host can change settings.' });
        return;
      }
      if (room.status !== 'lobby') {
        ack(callback, { error: 'Settings can only change in the lobby.' });
        return;
      }
      const settings = normalize((payload && payload.settings) || {});
      const hasOp = OPS.some(function (op) {
        return settings[op];
      });
      if (!hasOp) {
        ack(callback, { error: 'Select at least one operation.' });
        return;
      }
      room.settings = settings;
      room.key = settingsKey(settings);
      room.players.forEach(function (player) {
        player.ready = false;
        player.settingsKey = null;
      });
      ack(callback, { ok: true });
      broadcast(io, room);
    });

    socket.on('room:tournament', function (payload, callback) {
      const room = currentRoom();
      if (!room) {
        ack(callback, { error: 'You are not in a party.' });
        return;
      }
      if (room.hostId !== uid) {
        ack(callback, { error: 'Only the host can set a tournament.' });
        return;
      }
      if (room.status !== 'lobby') {
        ack(callback, { error: 'Set the tournament in the lobby.' });
        return;
      }
      const rounds = Math.max(0, Math.min(9, Math.floor(Number(payload && payload.rounds) || 0)));
      room.tournamentRounds = rounds;
      room.round = 1;
      room.totals = new Map();
      room.players.forEach(function (player) {
        player.ready = false;
        player.settingsKey = null;
      });
      ack(callback, { ok: true });
      broadcast(io, room);
    });

    socket.on('room:next', function (payload, callback) {
      const room = currentRoom();
      if (!room) {
        ack(callback, { error: 'You are not in a party.' });
        return;
      }
      if (room.hostId !== uid) {
        ack(callback, { error: 'Only the host can start the next round.' });
        return;
      }
      if (room.status !== 'between') {
        ack(callback, { error: 'No round to advance.' });
        return;
      }
      room.round += 1;
      room.status = 'lobby';
      room.players.forEach(function (player) {
        player.ready = false;
        player.settingsKey = null;
        player.score = 0;
        player.finished = false;
        player.finishedAt = null;
        player.percentiles = null;
      });
      ack(callback, { ok: true });
      broadcast(io, room);
    });

    socket.on('room:rematch', function (payload, callback) {
      const room = currentRoom();
      if (!room) {
        ack(callback, { error: 'You are not in a party.' });
        return;
      }
      if (room.hostId !== uid) {
        ack(callback, { error: 'Only the host can start a rematch.' });
        return;
      }
      if (room.status !== 'finished') {
        ack(callback, { error: 'No finished match to replay.' });
        return;
      }
      room.status = 'lobby';
      room.round = 1;
      room.totals = new Map();
      room.players.forEach(function (player) {
        player.ready = false;
        player.score = 0;
        player.finished = false;
        player.finishedAt = null;
        player.percentiles = null;
      });
      ack(callback, { ok: true });
      broadcast(io, room);
    });

    socket.on('room:leave', function () {
      const room = currentRoom();
      if (!room) {
        return;
      }
      if (socket.data.spectator) {
        socket.leave(room.code);
        socket.data.code = null;
        socket.data.spectator = false;
        if (room.spectators) {
          room.spectators.delete(uid);
        }
        return;
      }
      socket.leave(room.code);
      socket.data.code = null;
      const player = room.players.get(uid);
      if (player) {
        player.sockets.delete(socket.id);
      }
      if (room.status === 'playing' && player && !player.finished) {
        recordPlayerFinish(db, room, player, player.score, Date.now(), []);
        io.to(room.code).emit('room:scores', { scores: scoresOf(room) });
        if (allFinished(room)) {
          finalizeMatch(io, db, room);
        }
      }
      if (!player || player.sockets.size === 0) {
        removePlayer(io, room, uid);
      }
    });

    socket.on('challenge:invite', function (payload, callback) {
      const room = currentRoom();
      if (!room) {
        ack(callback, { error: 'Create a party first.' });
        return;
      }
      const targetUid = String((payload && payload.targetUid) || '');
      if (!targetUid) {
        ack(callback, { error: 'No player to invite.' });
        return;
      }
      const online = isUserOnline(targetUid);
      if (online) {
        const ids = Array.from(userSockets.get(targetUid));
        ids.forEach(function (socketId) {
          io.to(socketId).emit('invite', {
            code: room.code,
            fromName: name,
            settings: room.settings,
          });
        });
      }
      ack(callback, { ok: true, online: online, code: room.code });
    });

    socket.on('disconnect', function () {
      removeUserSocket(uid, socket.id);
      const room = currentRoom();
      if (!room) {
        return;
      }
      if (socket.data.spectator) {
        if (room.spectators) {
          room.spectators.delete(uid);
        }
        return;
      }
      const player = room.players.get(uid);
      if (!player) {
        return;
      }
      player.sockets.delete(socket.id);
      if (player.sockets.size > 0) {
        return;
      }
      if (room.status === 'playing' && !player.finished) {
        recordPlayerFinish(db, room, player, player.score, Date.now(), []);
        io.to(room.code).emit('room:scores', { scores: scoresOf(room) });
        if (allFinished(room)) {
          finalizeMatch(io, db, room);
        }
      }
      removePlayer(io, room, uid);
    });

    function scoresOf(room) {
      const scores = {};
      room.players.forEach(function (p) {
        scores[p.id] = p.score;
      });
      return scores;
    }
  });
}

module.exports = { attach, MAX_PLAYERS };
