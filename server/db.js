const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { normalize, settingsKey, isDefault, DEFAULT_DURATIONS } = require('./defaults');
const { percentileFromPairs, anchorsForSettings, WORLD_VERSION, WORLD_SOURCE } = require('./world');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  mode TEXT NOT NULL,
  settings TEXT NOT NULL,
  settings_key TEXT NOT NULL,
  duration INTEGER NOT NULL,
  is_default INTEGER NOT NULL,
  score INTEGER NOT NULL,
  played_at INTEGER NOT NULL,
  match_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_games_default ON games (is_default, duration, score);
CREATE INDEX IF NOT EXISTS idx_games_user ON games (user_id, played_at);
CREATE TABLE IF NOT EXISTS game_problems (
  game_id INTEGER NOT NULL,
  position INTEGER NOT NULL,
  op TEXT NOT NULL,
  problem TEXT NOT NULL,
  answer TEXT,
  time_ms INTEGER NOT NULL,
  wrong INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_problems_game ON game_problems (game_id);
CREATE INDEX IF NOT EXISTS idx_problems_op ON game_problems (op);
CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  code TEXT,
  settings TEXT NOT NULL,
  duration INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE TABLE IF NOT EXISTS match_players (
  match_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  score INTEGER,
  finished_at INTEGER,
  PRIMARY KEY (match_id, user_id)
);
CREATE TABLE IF NOT EXISTS world_reference (
  settings_key TEXT NOT NULL,
  duration INTEGER NOT NULL,
  percentile REAL NOT NULL,
  score REAL NOT NULL,
  PRIMARY KEY (settings_key, duration, percentile)
);
CREATE TABLE IF NOT EXISTS world_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ratings (
  user_id TEXT PRIMARY KEY,
  rating INTEGER NOT NULL,
  games INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
`;

function defaultDbPath() {
  if (process.env.ZB_DB) {
    return process.env.ZB_DB;
  }
  return path.join(__dirname, '..', 'data', 'zetamac.db');
}

function migrateWorldTable(db) {
  try {
    const info = db.prepare('PRAGMA table_info(world_reference)').all();
    const hasSettingsKey = info.some(function (column) {
      return column.name === 'settings_key';
    });
    if (info.length && !hasSettingsKey) {
      db.exec('DROP TABLE world_reference');
    }
  } catch (e) {
    /* ignore */
  }
}

function migrateProblemTable(db) {
  try {
    const info = db.prepare('PRAGMA table_info(game_problems)').all();
    const hasWrong = info.some(function (column) {
      return column.name === 'wrong';
    });
    if (info.length && !hasWrong) {
      db.exec('ALTER TABLE game_problems ADD COLUMN wrong INTEGER NOT NULL DEFAULT 0');
    }
  } catch (e) {
    /* ignore */
  }
}

function createDb(dbPath) {
  const target = dbPath || defaultDbPath();
  if (target !== ':memory:') {
    fs.mkdirSync(path.dirname(target), { recursive: true });
  }
  const db = new DatabaseSync(target);
  if (target !== ':memory:') {
    try {
      db.exec('PRAGMA journal_mode = WAL;');
    } catch (e) {
      /* ignore */
    }
  }
  migrateWorldTable(db);
  migrateProblemTable(db);
  db.exec(SCHEMA);

  const stmts = {
    upsertUser: db.prepare(
      `INSERT INTO users (id, name, created_at, last_seen)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, last_seen = excluded.last_seen`,
    ),
    getUser: db.prepare('SELECT id, name, created_at, last_seen FROM users WHERE id = ?'),
    insertGame: db.prepare(
      `INSERT INTO games (user_id, name, mode, settings, settings_key, duration, is_default, score, played_at, match_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    insertGameProblem: db.prepare(
      'INSERT INTO game_problems (game_id, position, op, problem, answer, time_ms, wrong) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ),
    opBreakdown: db.prepare(
      `SELECT gp.op AS op, COUNT(*) AS count, AVG(gp.time_ms) AS avgMs, SUM(gp.wrong) AS wrong
       FROM game_problems gp
       JOIN games g ON g.id = gp.game_id
       WHERE g.user_id = ? AND gp.time_ms >= 0
       GROUP BY gp.op
       ORDER BY gp.op`,
    ),
    recentMisses: db.prepare(
      `SELECT gp.op AS op, gp.problem AS problem, gp.time_ms AS timeMs, g.played_at AS playedAt
       FROM game_problems gp
       JOIN games g ON g.id = gp.game_id
       WHERE g.user_id = ? AND gp.wrong = 1
       ORDER BY g.played_at DESC
       LIMIT 10`,
    ),
    slowestProblems: db.prepare(
      `SELECT gp.op AS op, gp.problem AS problem, gp.time_ms AS timeMs, g.played_at AS playedAt
       FROM game_problems gp
       JOIN games g ON g.id = gp.game_id
       WHERE g.user_id = ? AND gp.time_ms >= 0
       ORDER BY gp.time_ms DESC
       LIMIT 8`,
    ),
    percentile: db.prepare(
      `SELECT
         (SELECT COUNT(*) FROM games WHERE settings_key = ? AND score < ?) AS below,
         (SELECT COUNT(*) FROM games WHERE settings_key = ? AND score = ?) AS equal,
         (SELECT COUNT(*) FROM games WHERE settings_key = ?) AS total`,
    ),
    worldRows: db.prepare(
      'SELECT percentile, score FROM world_reference WHERE settings_key = ? AND duration = ? ORDER BY percentile ASC',
    ),
    worldCount: db.prepare(
      'SELECT COUNT(*) AS count FROM world_reference WHERE settings_key = ? AND duration = ?',
    ),
    insertWorld: db.prepare(
      'INSERT OR REPLACE INTO world_reference (settings_key, duration, percentile, score) VALUES (?, ?, ?, ?)',
    ),
    metaGet: db.prepare('SELECT value FROM world_meta WHERE key = ?'),
    metaSet: db.prepare('INSERT OR REPLACE INTO world_meta (key, value) VALUES (?, ?)'),
    getRating: db.prepare('SELECT rating, games FROM ratings WHERE user_id = ?'),
    upsertRating: db.prepare(
      `INSERT INTO ratings (user_id, rating, games, updated_at) VALUES (?, ?, 1, ?)
       ON CONFLICT(user_id) DO UPDATE SET rating = excluded.rating, games = ratings.games + 1, updated_at = excluded.updated_at`,
    ),
    rankedLeaderboard: db.prepare(
      `SELECT r.user_id AS userId,
              COALESCE(u.name, 'Player') AS name,
              r.rating AS rating,
              r.games AS games
       FROM ratings r
       LEFT JOIN users u ON u.id = r.user_id
       ORDER BY r.rating DESC, r.games DESC, name ASC
       LIMIT ?`,
    ),
    leaderboard: db.prepare(
      `SELECT g.user_id AS userId,
              COALESCE(u.name, g.name) AS name,
              MAX(g.score) AS best,
              COUNT(*) AS games
       FROM games g
       LEFT JOIN users u ON u.id = g.user_id
       WHERE g.is_default = 1 AND g.duration = ?
       GROUP BY g.user_id
       ORDER BY best DESC, name ASC
       LIMIT ?`,
    ),
    dailyLeaderboard: db.prepare(
      `SELECT g.user_id AS userId,
              COALESCE(u.name, g.name) AS name,
              MAX(g.score) AS best,
              COUNT(*) AS games
       FROM games g
       LEFT JOIN users u ON u.id = g.user_id
       WHERE g.mode = 'daily' AND date(g.played_at / 1000, 'unixepoch') = ?
       GROUP BY g.user_id
       ORDER BY best DESC, name ASC
       LIMIT ?`,
    ),
    userGames: db.prepare(
      'SELECT * FROM games WHERE user_id = ? ORDER BY played_at ASC, id ASC',
    ),
    insertMatch: db.prepare(
      'INSERT INTO matches (id, code, settings, duration, created_at) VALUES (?, ?, ?, ?, ?)',
    ),
    insertMatchPlayer: db.prepare(
      'INSERT INTO match_players (match_id, user_id, name) VALUES (?, ?, ?)',
    ),
    updateMatchPlayer: db.prepare(
      'UPDATE match_players SET score = ?, finished_at = ? WHERE match_id = ? AND user_id = ?',
    ),
    matchPlayers: db.prepare(
      'SELECT user_id AS userId, name, score, finished_at AS finishedAt FROM match_players WHERE match_id = ?',
    ),
    finishMatch: db.prepare('UPDATE matches SET finished_at = ? WHERE id = ?'),
  };

  function upsertUser(id, name, when) {
    const now = when || Date.now();
    const safeName = String(name || 'Player').slice(0, 24);
    const existing = stmts.getUser.get(String(id));
    let finalName = safeName;
    if (existing && /^Player\d{3,6}$/.test(safeName) && !/^Player\d{3,6}$/.test(existing.name)) {
      finalName = existing.name;
    }
    stmts.upsertUser.run(String(id), finalName, now, now);
    return { id: String(id), name: finalName };
  }

  function getUser(id) {
    return stmts.getUser.get(String(id)) || null;
  }

  function recordGame(input) {
    const settings = normalize(input.settings);
    const playedAt = input.playedAt || Date.now();
    const userId = String(input.userId);
    const name = String(input.name || 'Player').slice(0, 24);
    const isDef = isDefault(settings) ? 1 : 0;
    const result = stmts.insertGame.run(
      userId,
      name,
      String(input.mode || 'solo'),
      JSON.stringify(settings),
      settingsKey(settings),
      settings.duration,
      isDef,
      Math.max(0, Math.floor(Number(input.score) || 0)),
      playedAt,
      input.matchId || null,
    );
    const gameId = Number(result.lastInsertRowid);
    if (Array.isArray(input.problems)) {
      input.problems.slice(0, 5000).forEach(function (problem, index) {
        if (!problem || typeof problem !== 'object') {
          return;
        }
        const timeMs = Number(problem.timeMs);
        const op = String(problem.op || '').slice(0, 16);
        if (!Number.isFinite(timeMs) || timeMs < 0 || !op) {
          return;
        }
        stmts.insertGameProblem.run(
          gameId,
          index,
          op,
          String(problem.problem || '').slice(0, 200),
          String(problem.answer === undefined || problem.answer === null ? '' : problem.answer).slice(0, 40),
          Math.round(timeMs),
          problem.wrong ? 1 : 0,
        );
      });
    }
    return {
      id: gameId,
      isDefault: Boolean(isDef),
      duration: settings.duration,
      settings: settings,
    };
  }

  function percentile(score, settings) {
    const key = settingsKey(settings);
    const row = stmts.percentile.get(key, score, key, score, key);
    const total = Number(row.total) || 0;
    const below = Number(row.below) || 0;
    const equal = Number(row.equal) || 0;
    return {
      total: total,
      percentile:
        total > 0 ? Math.round(((below + 0.5 * equal) / total) * 1000) / 10 : null,
    };
  }

  function percentilesFor(score, settings) {
    const local = percentile(score, settings);
    const reference = worldReference(settings);
    const world = percentileFromPairs(
      reference.anchors.map(function (a) {
        return [a.percentile, a.score];
      }),
      score,
    );
    return {
      userBase: local.percentile,
      userBaseSample: local.total,
      world: world,
    };
  }

  function worldReference(settings) {
    const normalized = normalize(settings || {});
    const key = settingsKey(normalized);
    const duration = Number(normalized.duration) || 120;
    const existing = stmts.worldCount.get(key, duration);
    if (!existing || Number(existing.count) === 0) {
      const anchors = anchorsForSettings(normalized);
      anchors.forEach(function (pair) {
        stmts.insertWorld.run(key, duration, pair[0], pair[1]);
      });
      stmts.metaSet.run('world_version', WORLD_VERSION);
      stmts.metaSet.run('world_source', WORLD_SOURCE);
      stmts.metaSet.run('world_updated', new Date().toISOString());
    }
    const rows = stmts.worldRows.all(key, duration);
    const version = stmts.metaGet.get('world_version');
    const source = stmts.metaGet.get('world_source');
    const updated = stmts.metaGet.get('world_updated');
    return {
      settingsKey: key,
      duration: duration,
      anchors: rows.map(function (row) {
        return { percentile: Number(row.percentile), score: Number(row.score) };
      }),
      version: version ? version.value : null,
      source: source ? source.value : null,
      updated: updated ? updated.value : null,
    };
  }

  function leaderboard(duration, limit) {
    return stmts.leaderboard.all(duration, limit || 50).map(function (row) {
      return {
        userId: row.userId,
        name: row.name,
        best: Number(row.best),
        games: Number(row.games),
      };
    });
  }

  function dailyLeaderboard(date, limit) {
    return stmts.dailyLeaderboard.all(String(date), limit || 50).map(function (row) {
      return {
        userId: row.userId,
        name: row.name,
        best: Number(row.best),
        games: Number(row.games),
      };
    });
  }

  function getRating(userId) {
    const row = stmts.getRating.get(String(userId));
    return row
      ? { rating: Number(row.rating), games: Number(row.games) }
      : { rating: 1000, games: 0 };
  }

  function applyElo(results) {
    const current = {};
    results.forEach(function (player) {
      current[player.userId] = getRating(player.userId).rating;
    });
    const updates = {};
    results.forEach(function (player) {
      let sum = 0;
      let count = 0;
      results.forEach(function (opponent) {
        if (opponent.userId === player.userId) {
          return;
        }
        const expected =
          1 / (1 + Math.pow(10, (current[opponent.userId] - current[player.userId]) / 400));
        const actual =
          player.score > opponent.score ? 1 : player.score < opponent.score ? 0 : 0.5;
        sum += actual - expected;
        count += 1;
      });
      const delta = count ? Math.round((32 * sum) / count) : 0;
      updates[player.userId] = {
        before: current[player.userId],
        after: current[player.userId] + delta,
        delta: delta,
      };
    });
    Object.keys(updates).forEach(function (userId) {
      const update = updates[userId];
      stmts.upsertRating.run(String(userId), update.after, Date.now());
    });
    return updates;
  }

  function rankedLeaderboard(limit) {
    return stmts.rankedLeaderboard.all(limit || 50).map(function (row) {
      return {
        userId: row.userId,
        name: row.name,
        rating: Number(row.rating),
        games: Number(row.games),
      };
    });
  }

  function userGames(userId) {
    return stmts.userGames.all(String(userId)).map(function (row) {
      return {
        id: Number(row.id),
        userId: row.user_id,
        name: row.name,
        mode: row.mode,
        settings: JSON.parse(row.settings),
        settingsKey: row.settings_key,
        duration: Number(row.duration),
        isDefault: Boolean(row.is_default),
        score: Number(row.score),
        playedAt: Number(row.played_at),
        matchId: row.match_id,
      };
    });
  }

  function createMatch(input) {
    const settings = normalize(input.settings);
    stmts.insertMatch.run(
      String(input.id),
      input.code || null,
      JSON.stringify(settings),
      settings.duration,
      input.when || Date.now(),
    );
    (input.players || []).forEach(function (player) {
      stmts.insertMatchPlayer.run(String(input.id), String(player.id), String(player.name).slice(0, 24));
    });
  }

  function setMatchPlayerScore(matchId, userId, score, when) {
    stmts.updateMatchPlayer.run(
      Math.max(0, Math.floor(Number(score) || 0)),
      when || Date.now(),
      String(matchId),
      String(userId),
    );
  }

  function matchPlayers(matchId) {
    return stmts.matchPlayers.all(String(matchId)).map(function (row) {
      return {
        userId: row.userId,
        name: row.name,
        score: row.score === null ? null : Number(row.score),
        finishedAt: row.finishedAt === null ? null : Number(row.finishedAt),
      };
    });
  }

  function finishMatch(matchId, when) {
    stmts.finishMatch.run(when || Date.now(), String(matchId));
  }

  function computeStats(userId) {
    const games = userGames(userId);
    const user = getUser(userId);
    const totalGames = games.length;
    const bestByDuration = {};
    const countByDuration = {};
    DEFAULT_DURATIONS.forEach(function (d) {
      bestByDuration[d] = null;
      countByDuration[d] = 0;
    });
    games.forEach(function (game) {
      if (DEFAULT_DURATIONS.indexOf(game.duration) !== -1) {
        countByDuration[game.duration]++;
        if (bestByDuration[game.duration] === null || game.score > bestByDuration[game.duration]) {
          bestByDuration[game.duration] = game.score;
        }
      }
    });

    const scores = games.map(function (g) {
      return g.score;
    });
    const average = totalGames
      ? Math.round((scores.reduce(function (a, b) { return a + b; }, 0) / totalGames) * 10) / 10
      : null;
    let median = null;
    if (totalGames) {
      const sorted = scores.slice().sort(function (a, b) { return a - b; });
      const mid = Math.floor(sorted.length / 2);
      median = sorted.length % 2 ? sorted[mid] : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10;
    }

    const days = {};
    games.forEach(function (g) {
      const key = new Date(g.playedAt).toISOString().slice(0, 10);
      days[key] = true;
    });
    const dayList = Object.keys(days).sort().reverse();
    let streak = 0;
    if (dayList.length) {
      const today = new Date();
      const todayKey = today.toISOString().slice(0, 10);
      const yesterday = new Date(today.getTime() - 86400000).toISOString().slice(0, 10);
      if (dayList[0] === todayKey || dayList[0] === yesterday) {
        let cursor = new Date(dayList[0] + 'T00:00:00Z');
        for (let i = 0; i < dayList.length; i++) {
          const expected = cursor.toISOString().slice(0, 10);
          if (dayList[i] === expected) {
            streak++;
            cursor = new Date(cursor.getTime() - 86400000);
          } else {
            break;
          }
        }
      }
    }

    const history = games.slice(-60).map(function (g) {
      return {
        score: g.score,
        playedAt: g.playedAt,
        duration: g.duration,
        isDefault: g.isDefault,
        mode: g.mode,
      };
    });

    const bucketSize = 10;
    const maxScore = scores.length ? Math.max.apply(null, scores) : 0;
    const bucketCount = Math.floor(maxScore / bucketSize) + 1;
    const distribution = [];
    for (let i = 0; i < bucketCount; i++) {
      distribution.push({ min: i * bucketSize, max: (i + 1) * bucketSize - 1, count: 0 });
    }
    scores.forEach(function (score) {
      const index = Math.floor(score / bucketSize);
      distribution[index].count++;
    });

    let bestDefault = null;
    games.forEach(function (g) {
      if (g.isDefault && (bestDefault === null || g.score > bestDefault.score)) {
        bestDefault = g;
      }
    });
    const defaultPercentiles = bestDefault
      ? Object.assign({ score: bestDefault.score, duration: bestDefault.duration }, percentilesFor(bestDefault.score, bestDefault.settings))
      : null;
    const worldRef = bestDefault ? worldReference(bestDefault.settings) : null;

    const opBreakdown = stmts.opBreakdown.all(String(userId)).map(function (row) {
      const solved = Number(row.count) || 0;
      const wrong = Number(row.wrong) || 0;
      const attempts = solved + wrong;
      return {
        op: row.op,
        count: solved,
        avgMs: Math.round(Number(row.avgMs)),
        wrong: wrong,
        accuracy: attempts ? Math.round((solved / attempts) * 1000) / 10 : 100,
      };
    });
    const recentMisses = stmts.recentMisses.all(String(userId)).map(function (row) {
      return {
        op: row.op,
        problem: row.problem,
        timeMs: Number(row.timeMs),
        playedAt: Number(row.playedAt),
      };
    });
    const percentileHistory = games
      .filter(function (game) {
        return game.isDefault;
      })
      .slice(-20)
      .map(function (game) {
        const percentiles = percentilesFor(game.score, game.settings);
        return {
          playedAt: game.playedAt,
          score: game.score,
          duration: game.duration,
          world: percentiles.world,
          userBase: percentiles.userBase,
        };
      });
    const slowestProblems = stmts.slowestProblems.all(String(userId)).map(function (row) {
      return {
        op: row.op,
        problem: row.problem,
        timeMs: Number(row.timeMs),
        playedAt: Number(row.playedAt),
      };
    });

    const latest = games.length ? games[games.length - 1] : null;

    return {
      user: user ? { id: user.id, name: user.name } : { id: userId, name: null },
      totalGames: totalGames,
      bestByDuration: bestByDuration,
      countByDuration: countByDuration,
      average: average,
      median: median,
      streak: streak,
      latest: latest
        ? { score: latest.score, playedAt: latest.playedAt, duration: latest.duration, isDefault: latest.isDefault }
        : null,
      history: history,
      distribution: distribution,
      bucketSize: bucketSize,
      defaultPercentiles: defaultPercentiles,
      worldReference: worldRef,
      rating: getRating(userId),
      opBreakdown: opBreakdown,
      recentMisses: recentMisses,
      percentileHistory: percentileHistory,
      slowestProblems: slowestProblems,
    };
  }

  function close() {
    db.close();
  }

  return {
    raw: db,
    upsertUser: upsertUser,
    getUser: getUser,
    recordGame: recordGame,
    percentile: percentile,
    percentilesFor: percentilesFor,
    worldReference: worldReference,
    leaderboard: leaderboard,
    dailyLeaderboard: dailyLeaderboard,
    getRating: getRating,
    applyElo: applyElo,
    rankedLeaderboard: rankedLeaderboard,
    userGames: userGames,
    createMatch: createMatch,
    setMatchPlayerScore: setMatchPlayerScore,
    matchPlayers: matchPlayers,
    finishMatch: finishMatch,
    computeStats: computeStats,
    close: close,
  };
}

module.exports = { createDb, defaultDbPath };
