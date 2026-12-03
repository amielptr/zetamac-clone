const crypto = require('node:crypto');
const { normalize, settingsKey, isDefault, OPS } = require('./defaults');
const { scoreAtPercentile } = require('./world');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS = 8;

const BOT_NAMES = {
  easy: 'Bot (Easy)',
  medium: 'Bot (Medium)',
  hard: 'Bot (Hard)',
  expert: 'Bot (Expert)',
};
const BOT_PERCENTILE = { easy: 35, medium: 55, hard: 72, expert: 88 };

const rooms = new Map();
const userSockets = new Map();

function scoresObject(room) {
  const scores = {};
  room.players.forEach(function (player) {
    scores[player.id] = player.score;
  });
  return scores;
}

function clearBot(room) {
  if (room.botInterval) {
    clearInterval(room.botInterval);
    room.botInterval = null;
  }
}

function readyBot(room) {
  if (!room.bot) {
    return;
  }
  const bot = room.players.get(room.bot.id);
  if (bot) {
    bot.ready = true;
    bot.settingsKey = room.key;
  }
}

function botTargetScore(db, room) {
  const percentile = BOT_PERCENTILE[room.bot.difficulty] || 55;
  const reference = db.worldReference(room.settings);
  const anchors = reference.anchors.map(function (a) {
    return [a.percentile, a.score];
  });
  const base = scoreAtPercentile(anchors, percentile) || 30;
  const jitter = 0.9 + Math.random() * 0.2;
  return Math.max(1, Math.round(base * jitter));
}

function startBotSimulation(io, db, room) {
  clearBot(room);
  if (!room.bot) {
    return;
  }
  const bot = room.players.get(room.bot.id);
  if (!bot) {
    return;
  }
  const target = botTargetScore(db, room);
  const durationMs = (room.settings.duration || 120) * 1000;
  const startAt = room.startAt || Date.now();
  bot.score = 0;
  bot.finished = false;
  room.botInterval = setInterval(function () {
    if (room.status !== 'playing') {
      return;
    }
    const elapsed = Date.now() - startAt;
    const frac = Math.max(0, Math.min(1, elapsed / durationMs));
    const next = Math.min(target, Math.floor(target * frac));
    if (next !== bot.score) {
      bot.score = next;
      io.to(room.code).emit('room:scores', { scores: scoresObject(room) });
    }
    if (frac >= 1) {
      clearBot(room);
    }
  }, 500);
}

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
    bot: room.bot ? { id: room.bot.id, difficulty: room.bot.difficulty } : null,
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
        connected: player.isBot ? true : Boolean(player.sockets.size),
        score: player.score,
        finished: player.finished,
        isBot: Boolean(player.isBot),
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
  const humans = Array.from(room.players.values()).filter(function (player) {
    return !player.isBot;
  });
  if (room.hostId === uid) {
    const next =
      humans.find(function (player) {
        return player.sockets.size > 0;
      }) ||
      humans[0] ||
      null;
    room.hostId = next ? next.id : null;
  }
  if (humans.length === 0) {
    clearBot(room);
    rooms.delete(room.code);
    return;
  }
  broadcast(io, room);
}

function finalizeMatch(io, db, room) {
  if (room.status !== 'playing') {
    return;
  }
  clearBot(room);
  db.finishMatch(room.matchId, Date.now());
  const ranked = isDefault(room.settings);
  const results = Array.from(room.players.values()).map(function (player) {
    if (player.isBot) {
      player.finished = true;
    }
    return {
      userId: player.id,
      name: player.name,
      score: player.score,
      isBot: Boolean(player.isBot),
      percentiles: player.isBot
        ? db.percentilesFor(player.score, room.settings)
        : player.percentiles || null,
      rating: null,
    };
  });
  let elo = null;
  const humans = results.filter(function (entry) {
    return !entry.isBot;
  });
  if (ranked && humans.length >= 2) {
    elo = db.applyElo(
      humans.map(function (entry) {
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
  return Array.from(room.players.values())
    .filter(function (player) {
      return !player.isBot;
    })
    .every(function (player) {
      return player.finished;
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
        bot: null,
        botInterval: null,
        botAcc: 0,
        chat: [],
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
      socket.emit('chat:history', room.chat);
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
      socket.emit('chat:history', room.chat);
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
      socket.emit('chat:history', room.chat);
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
      startBotSimulation(io, db, room);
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
      readyBot(room);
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
      readyBot(room);
      ack(callback, { ok: true });
      broadcast(io, room);
    });

    socket.on('room:addBot', function (payload, callback) {
      const room = currentRoom();
      if (!room) {
        ack(callback, { error: 'You are not in a party.' });
        return;
      }
      if (room.hostId !== uid) {
        ack(callback, { error: 'Only the host can add a bot.' });
        return;
      }
      if (room.status !== 'lobby') {
        ack(callback, { error: 'Add a bot in the lobby.' });
        return;
      }
      if (room.bot) {
        ack(callback, { error: 'This party already has a bot.' });
        return;
      }
      if (room.players.size >= MAX_PLAYERS) {
        ack(callback, { error: 'That party is full.' });
        return;
      }
      const requested = String((payload && payload.difficulty) || 'medium');
      const difficulty = BOT_NAMES[requested] ? requested : 'medium';
      const id = 'bot-' + crypto.randomUUID();
      room.players.set(id, {
        id: id,
        name: BOT_NAMES[difficulty],
        isBot: true,
        ready: true,
        settingsKey: room.key,
        score: 0,
        finished: false,
        finishedAt: null,
        percentiles: null,
        sockets: new Set(),
      });
      room.bot = { id: id, difficulty: difficulty };
      ack(callback, { ok: true });
      broadcast(io, room);
    });

    socket.on('room:removeBot', function (payload, callback) {
      const room = currentRoom();
      if (!room) {
        ack(callback, { error: 'You are not in a party.' });
        return;
      }
      if (room.hostId !== uid) {
        ack(callback, { error: 'Only the host can remove the bot.' });
        return;
      }
      if (room.status !== 'lobby') {
        ack(callback, { error: 'Remove the bot in the lobby.' });
        return;
      }
      if (!room.bot) {
        ack(callback, { error: 'No bot in this party.' });
        return;
      }
      clearBot(room);
      room.players.delete(room.bot.id);
      room.bot = null;
      room.botAcc = 0;
      ack(callback, { ok: true });
      broadcast(io, room);
    });

    socket.on('room:chat', function (payload) {
      const room = currentRoom();
      if (!room) {
        return;
      }
      const text = String((payload && payload.text) || '')
        .replace(/[\u0000-\u001f<>]/g, '')
        .trim()
        .slice(0, 200);
      if (!text) {
        return;
      }
      const now = Date.now();
      if (socket.data.lastChat && now - socket.data.lastChat < 400) {
        return;
      }
      socket.data.lastChat = now;
      const message = { name: name, text: text, at: now };
      room.chat.push(message);
      if (room.chat.length > 50) {
        room.chat.shift();
      }
      io.to(room.code).emit('room:chat', message);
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
      clearBot(room);
      room.botAcc = 0;
      readyBot(room);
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
      clearBot(room);
      room.botAcc = 0;
      readyBot(room);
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
