const http = require('node:http');
const path = require('node:path');
const express = require('express');
const { Server } = require('socket.io');
const { createDb } = require('./db');
const rooms = require('./rooms');
const { DEFAULT_DURATIONS, DEFAULTS } = require('./defaults');

function dailySeed(dateStr) {
  let hash = 2166136261 >>> 0;
  const input = 'daily|' + dateStr;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

function utcDate() {
  return new Date().toISOString().slice(0, 10);
}

function cleanUid(value) {
  return String(value || '')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 64);
}

function cleanName(value) {
  return (
    String(value || '')
      .replace(/[\u0000-\u001f<>]/g, '')
      .trim()
      .slice(0, 24) || 'Player'
  );
}

function createServer(options) {
  const opts = options || {};
  const db = opts.db || createDb(opts.dbPath);
  const app = express();
  app.use(express.json({ limit: '128kb' }));

  app.get('/api/health', function (req, res) {
    res.json({ ok: true, time: Date.now() });
  });

  app.post('/api/games', function (req, res) {
    try {
      const body = req.body || {};
      const uid = cleanUid(body.uid);
      if (!uid) {
        res.status(400).json({ error: 'uid is required' });
        return;
      }
      const name = cleanName(body.name);
      const score = Math.max(0, Math.min(1000000, Math.floor(Number(body.score) || 0)));
      if (!body.settings || typeof body.settings !== 'object') {
        res.status(400).json({ error: 'settings is required' });
        return;
      }
      db.upsertUser(uid, name);
      const mode = ['solo', 'party', 'daily'].indexOf(body.mode) !== -1 ? body.mode : 'solo';
      const recorded = db.recordGame({
        userId: uid,
        name: name,
        mode: mode,
        settings: body.settings,
        score: score,
        matchId: body.matchId ? String(body.matchId).slice(0, 64) : null,
        problems: Array.isArray(body.problems) ? body.problems : [],
      });
      const percentiles = db.percentilesFor(score, recorded.settings);
      res.json({
        id: recorded.id,
        isDefault: recorded.isDefault,
        duration: recorded.duration,
        percentiles: percentiles,
        worldReference: db.worldReference(recorded.settings),
      });
    } catch (err) {
      res.status(500).json({ error: 'could not record game' });
    }
  });

  app.get('/api/stats', function (req, res) {
    const uid = cleanUid(req.query.uid);
    if (!uid) {
      res.status(400).json({ error: 'uid is required' });
      return;
    }
    try {
      res.json(db.computeStats(uid));
    } catch (err) {
      res.status(500).json({ error: 'could not compute stats' });
    }
  });

  app.get('/api/leaderboard', function (req, res) {
    const duration = Number(req.query.duration) || 120;
    if (DEFAULT_DURATIONS.indexOf(duration) === -1) {
      res.status(400).json({ error: 'duration must be 30, 60 or 120' });
      return;
    }
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 50));
    try {
      res.json({
        duration: duration,
        rows: db.leaderboard(duration, limit),
      });
    } catch (err) {
      res.status(500).json({ error: 'could not load leaderboard' });
    }
  });

  app.get('/api/daily', function (req, res) {
    const date = utcDate();
    res.json({
      date: date,
      duration: 120,
      settings: DEFAULTS,
      seed: dailySeed(date),
    });
  });

  app.get('/api/daily/leaderboard', function (req, res) {
    let date = String(req.query.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      date = utcDate();
    }
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 50));
    try {
      res.json({
        date: date,
        rows: db.dailyLeaderboard(date, limit),
      });
    } catch (err) {
      res.status(500).json({ error: 'could not load daily leaderboard' });
    }
  });

  app.get('/api/ranked', function (req, res) {
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 50));
    try {
      res.json({ rows: db.rankedLeaderboard(limit) });
    } catch (err) {
      res.status(500).json({ error: 'could not load ranked leaderboard' });
    }
  });

  const publicDir = path.join(__dirname, '..', 'public');
  app.use(express.static(publicDir));

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: false },
  });
  rooms.attach(io, db);

  return { app: app, httpServer: httpServer, io: io, db: db };
}

if (require.main === module) {
  const server = createServer();
  const port = Number(process.env.PORT) || 3000;
  server.httpServer.listen(port, function () {
    console.log('Zetamac clone running on http://localhost:' + port);
  });
  function shutdown() {
    server.httpServer.close(function () {
      try {
        server.db.close();
      } catch (e) {
        /* ignore */
      }
      process.exit(0);
    });
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createServer };
