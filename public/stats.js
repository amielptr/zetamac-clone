(function () {
  Identity.ensureName();
  const myUid = Identity.getUid();
  let currentDuration = 120;
  let lastStats = null;
  const GOAL_KEY = 'zb_goal';

  const OP_LABELS = {
    add: 'Addition (+)',
    sub: 'Subtraction (−)',
    mul: 'Multiplication (×)',
    div: 'Division (÷)',
    sq: 'Squares (n²)',
    cube: 'Cubes (n³)',
    sqrt: 'Square roots (√)',
    cbrt: 'Cube roots (∛)',
    binom: 'Binomials C(n,k)',
    subst: 'Substitution f(x)',
    dts: 'Difference of squares',
  };

  function opLabel(op) {
    return OP_LABELS[op] || op;
  }

  function card(label, value) {
    const div = document.createElement('div');
    div.className = 'card';
    const valueEl = document.createElement('div');
    valueEl.className = 'value';
    valueEl.textContent = value;
    const labelEl = document.createElement('div');
    labelEl.className = 'label';
    labelEl.textContent = label;
    div.appendChild(valueEl);
    div.appendChild(labelEl);
    return div;
  }

  function renderCards(stats) {
    const cards = document.getElementById('cards');
    cards.innerHTML = '';
    cards.appendChild(card('Games', stats.totalGames));
    cards.appendChild(card('Average', stats.average === null ? '–' : stats.average));
    cards.appendChild(card('Median', stats.median === null ? '–' : stats.median));
    cards.appendChild(card('Streak', stats.streak + 'd'));
    if (stats.rating) {
      cards.appendChild(card('Rating', stats.rating.rating));
    }
    [30, 60, 120].forEach(function (duration) {
      const best = stats.bestByDuration[duration];
      cards.appendChild(card('Best ' + duration + 's', best === null ? '–' : best));
    });

    const line = document.getElementById('percentile-line');
    if (stats.defaultPercentiles) {
      const p = stats.defaultPercentiles;
      const baseText =
        p.userBase === null || p.userBase === undefined
          ? 'the first on these settings'
          : 'better than ' + p.userBase + '% here';
      line.textContent =
        'Best ranked game: ' +
        p.score +
        ' on ' +
        p.duration +
        's — ' +
        baseText +
        ' and ' +
        p.world +
        '% worldwide (estimated).';
    } else {
      line.textContent = 'No ranked (default settings) games yet, so no percentile.';
    }
  }

  function renderCharts(stats) {
    window.Charts.line(
      document.getElementById('history-chart'),
      stats.history.map(function (game) {
        return game.score;
      }),
    );
    const lastBucket = stats.distribution.length
      ? stats.distribution[stats.distribution.length - 1].max
      : 0;
    window.Charts.bars(
      document.getElementById('distribution-chart'),
      stats.distribution.map(function (bucket) {
        return { value: bucket.count };
      }),
      { caption: 'buckets of ' + stats.bucketSize + ' points (0–' + lastBucket + ')' },
    );
  }

  function renderPercentileChart(stats) {
    const section = document.getElementById('percentile-section');
    if (!section) {
      return;
    }
    if (!stats.defaultPercentiles || !stats.worldReference) {
      section.style.display = 'none';
      return;
    }
    section.style.display = 'block';
    document.getElementById('percentile-duration').textContent =
      stats.defaultPercentiles.duration;
    window.Charts.distribution(document.getElementById('percentile-chart'), {
      anchors: stats.worldReference.anchors.map(function (a) {
        return [a.percentile, a.score];
      }),
      score: stats.defaultPercentiles.score,
      percentile: stats.defaultPercentiles.world,
    });
  }

  function renderGoal(stats) {
    const input = document.getElementById('goal-input');
    const out = document.getElementById('goal-progress');
    if (!input || !out) {
      return;
    }
    let goal = null;
    try {
      const stored = Number(localStorage.getItem(GOAL_KEY));
      if (Number.isFinite(stored) && stored > 0) {
        goal = stored;
      }
    } catch (e) {
      goal = null;
    }
    if (document.activeElement !== input) {
      input.value = goal || '';
    }
    const best = stats.bestByDuration ? stats.bestByDuration[120] : null;
    const parts = [];
    if (goal) {
      if (best === null || best === undefined) {
        parts.push('Best 120s: — / ' + goal);
      } else {
        const pct = Math.round(Math.min(100, (best / goal) * 100));
        parts.push('Best 120s: ' + best + ' / ' + goal + ' (' + pct + '%)');
      }
    } else {
      parts.push('No goal set — enter a target score and save.');
    }
    const today = new Date().toISOString().slice(0, 10);
    const playedToday = (stats.history || []).some(function (g) {
      return new Date(g.playedAt).toISOString().slice(0, 10) === today;
    });
    parts.push(
      'Current streak: ' +
        stats.streak +
        ' day' +
        (stats.streak === 1 ? '' : 's') +
        (playedToday ? ' (played today)' : ' — play today to keep it'),
    );
    out.textContent = parts.join(' · ');
  }

  function renderSpeed(stats) {
    const section = document.getElementById('speed-section');
    if (!section) {
      return;
    }
    const ops = stats.opBreakdown || [];
    if (!ops.length) {
      section.style.display = 'none';
      return;
    }
    section.style.display = 'block';
    const list = document.getElementById('op-breakdown');
    list.innerHTML = '';
    ops.forEach(function (item) {
      const row = document.createElement('div');
      row.className = 'breakdown-row';
      const name = document.createElement('span');
      name.textContent = opLabel(item.op);
      const value = document.createElement('span');
      const accuracy = item.accuracy === undefined ? 100 : item.accuracy;
      value.textContent =
        (item.avgMs / 1000).toFixed(2) +
        's · ' +
        item.count +
        ' · ' +
        accuracy +
        '% acc';
      row.appendChild(name);
      row.appendChild(value);
      list.appendChild(row);
    });
    const ul = document.getElementById('slowest-problems');
    ul.innerHTML = '';
    (stats.slowestProblems || []).slice(0, 8).forEach(function (p) {
      const li = document.createElement('li');
      li.textContent = p.problem + ' — ' + (p.timeMs / 1000).toFixed(2) + 's';
      ul.appendChild(li);
    });
    const misses = document.getElementById('recent-misses');
    if (misses) {
      misses.innerHTML = '';
      (stats.recentMisses || []).slice(0, 8).forEach(function (p) {
        const li = document.createElement('li');
        li.textContent = p.problem + ' — ' + opLabel(p.op);
        misses.appendChild(li);
      });
    }
  }

  function renderSuggested(stats) {
    const section = document.getElementById('suggest-section');
    if (!section) {
      return;
    }
    const ops = (stats.opBreakdown || []).slice();
    if (!ops.length) {
      section.style.display = 'none';
      return;
    }
    ops.sort(function (a, b) {
      const aa = a.accuracy === undefined ? 100 : a.accuracy;
      const ba = b.accuracy === undefined ? 100 : b.accuracy;
      if (aa !== ba) {
        return aa - ba;
      }
      return (b.avgMs || 0) - (a.avgMs || 0);
    });
    const weakest = ops[0];
    section.style.display = 'block';
    document.getElementById('suggest-text').textContent =
      'Weakest area: ' +
      opLabel(weakest.op) +
      ' — ' +
      weakest.accuracy +
      '% accuracy, ' +
      (weakest.avgMs / 1000).toFixed(2) +
      's average.';
    const link = document.getElementById('suggest-link');
    link.href = 'index.html?only=' + encodeURIComponent(weakest.op);
    link.textContent = 'Practice ' + opLabel(weakest.op) + ' only →';
  }

  function renderPercentileHistory(stats) {
    const section = document.getElementById('percentile-history');
    const chart = document.getElementById('percentile-history-chart');
    if (!section || !chart) {
      return;
    }
    const history = (stats.percentileHistory || []).filter(function (h) {
      return h.world !== null && h.world !== undefined;
    });
    if (history.length < 2) {
      section.style.display = 'none';
      return;
    }
    section.style.display = 'block';
    window.Charts.line(
      chart,
      history.map(function (h) {
        return h.world;
      }),
    );
  }

  function renderRecent(stats) {
    const tbody = document.querySelector('#recent tbody');
    tbody.innerHTML = '';
    stats.history
      .slice()
      .reverse()
      .slice(0, 10)
      .forEach(function (game) {
        const tr = document.createElement('tr');
        [
          new Date(game.playedAt).toLocaleString(),
          game.duration + 's',
          String(game.score),
          game.isDefault ? 'ranked' : 'custom',
        ].forEach(function (text) {
          const td = document.createElement('td');
          td.textContent = text;
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
  }

  async function loadStats() {
    const stats = await Identity.api('/stats?uid=' + encodeURIComponent(myUid) + '&t=' + Date.now());
    document.getElementById('who').textContent =
      stats && stats.user && stats.user.name ? 'Playing as ' + stats.user.name : '';
    if (!stats || stats.totalGames === 0) {
      document.getElementById('empty').style.display = 'block';
      document.getElementById('content').style.display = 'none';
      return;
    }
    document.getElementById('empty').style.display = 'none';
    document.getElementById('content').style.display = 'block';
    lastStats = stats;
    renderCards(stats);
    renderPercentileChart(stats);
    renderCharts(stats);
    renderSpeed(stats);
    renderGoal(stats);
    renderSuggested(stats);
    renderPercentileHistory(stats);
    renderRecent(stats);
  }

  function challenge(targetUid) {
    try {
      sessionStorage.setItem('zb_pending_settings', JSON.stringify(Identity.defaultSettings()));
    } catch (e) {
      /* ignore */
    }
    window.location.href = 'party.html?create=1&invite=' + encodeURIComponent(targetUid);
  }

  async function loadRanked() {
    const data = await Identity.api('/ranked?t=' + Date.now());
    const list = document.getElementById('ranked-leaderboard');
    const empty = document.getElementById('ranked-empty');
    if (!list) {
      return;
    }
    list.innerHTML = '';
    const rows = (data && data.rows) || [];
    if (!rows.length) {
      if (empty) {
        empty.style.display = 'block';
      }
      return;
    }
    if (empty) {
      empty.style.display = 'none';
    }
    rows.forEach(function (row, index) {
      const li = document.createElement('li');
      const pos = document.createElement('span');
      pos.className = 'pos';
      pos.textContent = '#' + (index + 1);
      const name = document.createElement('span');
      name.className = 'lname';
      name.textContent = row.name + (row.userId === myUid ? ' (you)' : '');
      const rating = document.createElement('span');
      rating.className = 'best';
      rating.textContent = row.rating;
      const games = document.createElement('span');
      games.className = 'hint';
      games.textContent = row.games + ' games';
      li.appendChild(pos);
      li.appendChild(name);
      li.appendChild(rating);
      li.appendChild(games);
      list.appendChild(li);
    });
  }

  async function loadDaily() {
    const data = await Identity.api('/daily/leaderboard?t=' + Date.now());
    const list = document.getElementById('daily-leaderboard');
    const empty = document.getElementById('daily-empty');
    const label = document.getElementById('daily-date-label');
    if (!list) {
      return;
    }
    list.innerHTML = '';
    if (data && data.date && label) {
      label.textContent = '(' + data.date + ' UTC)';
    }
    const rows = (data && data.rows) || [];
    if (!rows.length) {
      if (empty) {
        empty.style.display = 'block';
      }
      return;
    }
    if (empty) {
      empty.style.display = 'none';
    }
    rows.forEach(function (row, index) {
      const li = document.createElement('li');
      const pos = document.createElement('span');
      pos.className = 'pos';
      pos.textContent = '#' + (index + 1);
      const name = document.createElement('span');
      name.className = 'lname';
      name.textContent = row.name + (row.userId === myUid ? ' (you)' : '');
      const best = document.createElement('span');
      best.className = 'best';
      best.textContent = row.best;
      li.appendChild(pos);
      li.appendChild(name);
      li.appendChild(best);
      list.appendChild(li);
    });
  }

  async function loadLeaderboard(duration) {
    currentDuration = duration;
    document.querySelectorAll('#lb-tabs button').forEach(function (button) {
      button.classList.toggle('active', Number(button.dataset.d) === duration);
    });
    const data = await Identity.api('/leaderboard?duration=' + duration + '&t=' + Date.now());
    const list = document.getElementById('leaderboard');
    const empty = document.getElementById('lb-empty');
    list.innerHTML = '';
    if (!data || !data.rows.length) {
      empty.style.display = 'block';
      return;
    }
    empty.style.display = 'none';
    data.rows.forEach(function (row, index) {
      const li = document.createElement('li');
      const pos = document.createElement('span');
      pos.className = 'pos';
      pos.textContent = '#' + (index + 1);
      const name = document.createElement('span');
      name.className = 'lname';
      name.textContent = row.name + (row.userId === myUid ? ' (you)' : '');
      const best = document.createElement('span');
      best.className = 'best';
      best.textContent = row.best;
      const games = document.createElement('span');
      games.className = 'hint';
      games.textContent = row.games + ' games';
      li.appendChild(pos);
      li.appendChild(name);
      li.appendChild(best);
      li.appendChild(games);
      if (row.userId !== myUid) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'challenge-btn';
        button.textContent = 'Challenge';
        button.addEventListener('click', function () {
          challenge(row.userId);
        });
        li.appendChild(button);
      }
      list.appendChild(li);
    });
  }

  document.getElementById('lb-tabs').addEventListener('click', function (event) {
    const button = event.target.closest('button');
    if (!button) {
      return;
    }
    loadLeaderboard(Number(button.dataset.d));
  });

  (function initInvites() {
    if (/\bnosock\b/.test(window.location.search)) {
      return;
    }
    const socket = Identity.connectSocket();
    if (!socket) {
      return;
    }
    socket.on('invite', function (payload) {
      const toast = document.getElementById('invite-toast');
      document.getElementById('invite-text').textContent =
        payload.fromName + ' invited you to a party (' + payload.code + ').';
      toast.style.display = 'flex';
      document.getElementById('invite-accept').onclick = function () {
        window.location.href = 'party.html?code=' + encodeURIComponent(payload.code);
      };
      document.getElementById('invite-dismiss').onclick = function () {
        toast.style.display = 'none';
      };
    });
  })();

  function exportCsv() {
    if (!lastStats) {
      return;
    }
    const rows = [['date', 'duration_s', 'score', 'type', 'mode']];
    (lastStats.history || []).forEach(function (g) {
      rows.push([
        new Date(g.playedAt).toISOString(),
        g.duration,
        g.score,
        g.isDefault ? 'ranked' : 'custom',
        g.mode || 'solo',
      ]);
    });
    const csv = rows
      .map(function (row) {
        return row
          .map(function (value) {
            const text = String(value);
            return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
          })
          .join(',');
      })
      .join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'arithmetic-games.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1500);
  }

  const exportBtn = document.getElementById('export-csv');
  if (exportBtn) {
    exportBtn.addEventListener('click', exportCsv);
  }

  const goalSave = document.getElementById('goal-save');
  if (goalSave) {
    goalSave.addEventListener('click', function () {
      const input = document.getElementById('goal-input');
      const value = Number(input.value);
      try {
        if (Number.isFinite(value) && value > 0) {
          localStorage.setItem(GOAL_KEY, String(Math.floor(value)));
        } else {
          localStorage.removeItem(GOAL_KEY);
        }
      } catch (e) {
        /* ignore */
      }
      if (lastStats) {
        renderGoal(lastStats);
      }
    });
  }

  loadStats();
  loadLeaderboard(currentDuration);
  loadDaily();
  loadRanked();
})();
