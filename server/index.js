const http = require('node:http');
const path = require('node:path');
const express = require('express');
const { Server } = require('socket.io');
const { createDb } = require('./db');
const rooms = require('./rooms');
const { DEFAULT_DURATIONS } = require('./defaults');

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
      const recorded = db.recordGame({
        userId: uid,
        name: name,
        mode: body.mode === 'party' ? 'party' : 'solo',
        settings: body.settings,
        score: score,
        matchId: body.matchId ? String(body.matchId).slice(0, 64) : null,
        problems: Array.isArray(body.problems) ? body.problems : [],
      });
      const percentiles = recorded.isDefault
        ? db.percentilesFor(score, recorded.duration)
        : null;
      res.json({
        id: recorded.id,
        isDefault: recorded.isDefault,
        duration: recorded.duration,
        percentiles: percentiles,
        worldReference: recorded.isDefault ? db.worldReference(recorded.duration) : null,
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
