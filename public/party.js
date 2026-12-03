(function () {
  const params = new URLSearchParams(window.location.search);
  const codeParam = params.get('code');
  const isCreate = params.get('create') === '1';
  const inviteUid = params.get('invite');
  const spectateParam = params.get('spectate') === '1';

  const els = {
    lobby: document.getElementById('lobby'),
    game: document.getElementById('game'),
    results: document.getElementById('results'),
    code: document.getElementById('party-code'),
    copyStatus: document.getElementById('copy-status'),
    settingsSummary: document.getElementById('settings-summary'),
    playerList: document.getElementById('player-list'),
    readyBtn: document.getElementById('ready-btn'),
    startBtn: document.getElementById('start-btn'),
    copyLinkBtn: document.getElementById('copy-link-btn'),
    lobbyMsg: document.getElementById('lobby-msg'),
    spectator: document.getElementById('spectator'),
    spectatorCode: document.getElementById('spectator-code'),
    spectatorSettings: document.getElementById('spectator-settings'),
    spectatorPlayers: document.getElementById('spectator-players'),
    settingsEditor: document.getElementById('settings-editor'),
    presetSelect: document.getElementById('preset-select'),
    durationSelect: document.getElementById('duration-select'),
    applySettings: document.getElementById('apply-settings'),
    tournamentEditor: document.getElementById('tournament-editor'),
    tournamentSelect: document.getElementById('tournament-select'),
    applyTournament: document.getElementById('apply-tournament'),
    tournamentInfo: document.getElementById('tournament-info'),
    nextRound: document.getElementById('next-round'),
    botEditor: document.getElementById('bot-editor'),
    botDifficulty: document.getElementById('bot-difficulty'),
    addBot: document.getElementById('add-bot'),
    removeBot: document.getElementById('remove-bot'),
    comparisonPanel: document.getElementById('comparison-panel'),
    comparison: document.getElementById('comparison'),
    toggleComparison: document.getElementById('toggle-comparison'),
    chatMessages: document.getElementById('chat-messages'),
    chatInput: document.getElementById('chat-input'),
    chatForm: document.getElementById('chat-form'),
    opponents: document.getElementById('opponents'),
    resultList: document.getElementById('result-list'),
    resultsNote: document.getElementById('results-note'),
    rematchBtn: document.getElementById('rematch-btn'),
    overlay: document.getElementById('overlay'),
    overlayText: document.getElementById('overlay-text'),
  };

  const myUid = Identity.getUid();
  Identity.ensureName();
  const socket = Identity.connectSocket();
  if (!socket) {
    els.lobbyMsg.textContent =
      'Multiplayer needs the game server. Run "npm start" and open http://localhost:3000.';
    return;
  }

  let room = null;
  let ready = false;
  let isSpectator = false;
  let liveScores = {};
  let comparisonHidden = false;
  try {
    comparisonHidden = localStorage.getItem('zb_compare_hidden') === '1';
  } catch (e) {
    comparisonHidden = false;
  }
  let lastScores = {};

  function describe(s) {
    const parts = [];
    if (s.add) parts.push('add ' + s.add_left_min + '-' + s.add_left_max + ' + ' + s.add_right_min + '-' + s.add_right_max);
    if (s.sub) parts.push('sub');
    if (s.mul) parts.push('mul ' + s.mul_left_min + '-' + s.mul_left_max + ' × ' + s.mul_right_min + '-' + s.mul_right_max);
    if (s.div) parts.push('div');
    if (s.sq) parts.push('n² ' + s.sq_min + '-' + s.sq_max);
    if (s.cube) parts.push('n³ ' + s.cube_min + '-' + s.cube_max);
    if (s.sqrt) parts.push('√ ' + s.sqrt_min + '-' + s.sqrt_max);
    if (s.cbrt) parts.push('∛ ' + s.cbrt_min + '-' + s.cbrt_max);
    if (s.binom) parts.push('C(n,k) n ' + s.binom_n_min + '-' + s.binom_n_max + ' k ' + s.binom_k_min + '-' + s.binom_k_max);
    if (s.subst) parts.push('subst ' + (s.subst_degree === 1 ? 'linear' : s.subst_degree === 2 ? 'quadratic' : 'mixed') + ' ' + (s.subst_mode === 1 ? "f'(x)" : s.subst_mode === 2 ? "f(x)/f'(x)" : 'f(x)'));
    if (s.dts) parts.push('a²−b² ' + s.dts_left_min + '-' + s.dts_left_max);
    return (s.duration || 120) + 's · ' + (parts.length ? parts.join(', ') : 'none');
  }

  function show(view) {
    els.lobby.style.display = view === 'lobby' ? 'block' : 'none';
    els.game.style.display = view === 'game' ? 'block' : 'none';
    els.results.style.display = view === 'results' ? 'block' : 'none';
    els.spectator.style.display = view === 'spectator' ? 'block' : 'none';
  }

  function showOverlay(text) {
    els.overlayText.textContent = text;
    els.overlay.style.display = 'flex';
  }

  function hideOverlay() {
    els.overlay.style.display = 'none';
  }

  function renderLobby() {
    if (!room) {
      return;
    }
    els.code.textContent = room.code;
    els.settingsSummary.textContent = describe(room.settings);
    els.playerList.innerHTML = '';
    const me = room.players.find(function (p) {
      return p.userId === myUid;
    });
    ready = Boolean(me && me.ready);
    room.players.forEach(function (p) {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent =
        p.name +
        (p.userId === myUid ? ' (you)' : '') +
        (p.userId === room.hostId ? ' — host' : '');
      const status = document.createElement('span');
      status.className = 'badge ' + (p.isBot || p.ready ? 'ok' : 'wait');
      status.textContent = p.isBot
        ? 'bot'
        : p.connected
          ? p.ready
            ? 'ready'
            : 'not ready'
          : 'offline';
      li.appendChild(name);
      li.appendChild(status);
      els.playerList.appendChild(li);
    });
    els.readyBtn.textContent = ready ? 'Not ready' : "I'm ready";
    const isHost = room.hostId === myUid;
    if (els.settingsEditor) {
      els.settingsEditor.style.display = isHost ? 'block' : 'none';
    }
    if (els.durationSelect) {
      els.durationSelect.value = String(room.settings.duration || 120);
    }
    if (els.tournamentEditor) {
      els.tournamentEditor.style.display = isHost ? 'block' : 'none';
    }
    if (els.tournamentSelect && room.tournament) {
      els.tournamentSelect.value = String(room.tournament.rounds || 0);
    }
    if (els.tournamentInfo) {
      const tournament = room.tournament || { rounds: 0, round: 1 };
      els.tournamentInfo.textContent =
        tournament.rounds > 0
          ? 'Tournament: round ' + tournament.round + ' of ' + tournament.rounds
          : '';
    }
    if (els.botEditor) {
      els.botEditor.style.display = isHost ? 'block' : 'none';
    }
    if (els.addBot && els.removeBot) {
      els.addBot.style.display = room.bot ? 'none' : 'inline-block';
      els.removeBot.style.display = room.bot ? 'inline-block' : 'none';
    }
    els.startBtn.style.display = isHost ? 'inline-block' : 'none';
    els.startBtn.disabled = room.status !== 'lobby';
    show('lobby');
  }

  function applyRoom(next) {
    room = next;
    if (isSpectator) {
      renderSpectator(liveScores);
      return;
    }
    if (next.status === 'lobby') {
      hideOverlay();
      renderLobby();
    }
  }

  function renderSpectator(scores) {
    if (!room) {
      return;
    }
    liveScores = scores || liveScores || {};
    els.spectatorCode.textContent = room.code;
    els.spectatorSettings.textContent = describe(room.settings);
    els.spectatorPlayers.innerHTML = '';
    room.players.forEach(function (p) {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = p.name + (p.userId === room.hostId ? ' — host' : '');
      const value = document.createElement('strong');
      const live = liveScores[p.userId];
      value.textContent = live === undefined ? p.score : live;
      li.appendChild(name);
      li.appendChild(value);
      els.spectatorPlayers.appendChild(li);
    });
    show('spectator');
  }

  els.readyBtn.addEventListener('click', function () {
    if (!room) {
      return;
    }
    socket.emit('room:ready', { ready: !ready, settings: room.settings }, function (res) {
      if (res && res.error) {
        els.lobbyMsg.textContent = res.error;
      }
    });
  });

  els.startBtn.addEventListener('click', function () {
    els.lobbyMsg.textContent = '';
    socket.emit('room:start', {}, function (res) {
      if (res && res.error) {
        els.lobbyMsg.textContent = res.error;
      }
    });
  });

  els.applySettings.addEventListener('click', function () {
    if (!room) {
      return;
    }
    const chosen = Identity.presets()[els.presetSelect.value] || Identity.defaultSettings();
    const settings = Object.assign({}, chosen, {
      duration: Number(els.durationSelect.value) || 120,
    });
    socket.emit('room:settings', { settings: settings }, function (res) {
      if (res && res.error) {
        els.lobbyMsg.textContent = res.error;
      } else {
        els.lobbyMsg.textContent = 'Settings updated — everyone must ready up again.';
      }
    });
  });

  els.applyTournament.addEventListener('click', function () {
    if (!room) {
      return;
    }
    socket.emit(
      'room:tournament',
      { rounds: Number(els.tournamentSelect.value) || 0 },
      function (res) {
        if (res && res.error) {
          els.lobbyMsg.textContent = res.error;
        } else {
          els.lobbyMsg.textContent = 'Tournament updated — everyone must ready up again.';
        }
      },
    );
  });

  els.nextRound.addEventListener('click', function () {
    socket.emit('room:next', {}, function (res) {
      if (res && res.error) {
        els.resultsNote.textContent = res.error;
      }
    });
  });

  els.addBot.addEventListener('click', function () {
    if (!room) {
      return;
    }
    socket.emit('room:addBot', { difficulty: els.botDifficulty.value }, function (res) {
      if (res && res.error) {
        els.lobbyMsg.textContent = res.error;
      }
    });
  });

  els.removeBot.addEventListener('click', function () {
    socket.emit('room:removeBot', {}, function (res) {
      if (res && res.error) {
        els.lobbyMsg.textContent = res.error;
      }
    });
  });

  els.toggleComparison.addEventListener('click', function () {
    comparisonHidden = !comparisonHidden;
    try {
      localStorage.setItem('zb_compare_hidden', comparisonHidden ? '1' : '0');
    } catch (e) {
      /* ignore */
    }
    renderComparison(lastScores);
  });

  els.chatForm.addEventListener('submit', function (event) {
    event.preventDefault();
    const text = els.chatInput.value.trim();
    if (!text) {
      return;
    }
    socket.emit('room:chat', { text: text });
    els.chatInput.value = '';
  });

  els.copyLinkBtn.addEventListener('click', function () {
    if (!room) {
      return;
    }
    const link = location.origin + '/party.html?code=' + room.code;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(
        function () {
          els.copyStatus.textContent = 'Invite link copied.';
        },
        function () {
          els.copyStatus.textContent = link;
        },
      );
    } else {
      els.copyStatus.textContent = link;
    }
  });

  els.rematchBtn.addEventListener('click', function () {
    socket.emit('room:rematch', {}, function (res) {
      if (res && res.error) {
        els.resultsNote.textContent = res.error;
      }
    });
  });

  function handleSpectate(res) {
    if (!res || res.error) {
      els.lobbyMsg.textContent = (res && res.error) || 'Could not spectate.';
      return;
    }
    isSpectator = true;
    applyRoom(res.room);
  }

  socket.on('connect', function () {
    if (spectateParam) {
      isSpectator = true;
      socket.emit('room:spectate', { code: codeParam }, handleSpectate);
      return;
    }
    if (isCreate) {
      let pending = {};
      try {
        pending = JSON.parse(sessionStorage.getItem('zb_pending_settings') || '{}');
      } catch (e) {
        pending = {};
      }
      const hasOp =
        pending.add ||
        pending.sub ||
        pending.mul ||
        pending.div ||
        pending.sq ||
        pending.cube ||
        pending.sqrt ||
        pending.cbrt ||
        pending.binom ||
        pending.subst ||
        pending.dts;
      if (!hasOp) {
        pending = Identity.defaultSettings();
      }
      socket.emit('room:create', { settings: pending }, function (res) {
        if (!res || res.error) {
          els.lobbyMsg.textContent = (res && res.error) || 'Could not create party.';
          return;
        }
        try {
          history.replaceState(null, '', 'party.html?code=' + res.code);
        } catch (e) {
          /* history may be restricted on file:// */
        }
        applyRoom(res.room);
        if (inviteUid) {
          socket.emit('challenge:invite', { targetUid: inviteUid }, function (inv) {
            els.lobbyMsg.textContent =
              inv && inv.online
                ? 'Invitation sent. Waiting for your friend…'
                : 'Friend is offline — copy the invite link and send it to them.';
          });
        }
      });
    } else if (codeParam) {
      socket.emit('room:join', { code: codeParam }, function (res) {
        if (res && res.ok) {
          applyRoom(res.room);
          return;
        }
        const error = (res && res.error) || '';
        if (/already started/i.test(error)) {
          isSpectator = true;
          socket.emit('room:spectate', { code: codeParam }, handleSpectate);
        } else {
          els.lobbyMsg.textContent = error || 'Could not join party.';
        }
      });
    } else {
      window.location.href = 'index.html';
    }
  });

  socket.on('room:state', applyRoom);

  socket.on('match:start', function (payload) {
    if (isSpectator) {
      renderSpectator(liveScores);
      return;
    }
    startMatch(payload);
  });

  socket.on('room:scores', function (payload) {
    if (isSpectator) {
      renderSpectator(payload.scores);
      return;
    }
    renderOpponents(payload.scores);
  });

  socket.on('match:results', function (payload) {
    showResults(payload);
  });

  socket.on('room:chat', appendChat);
  socket.on('chat:history', renderChatHistory);

  socket.on('connect_error', function () {
    els.lobbyMsg.textContent = 'Could not reach the game server.';
  });

  function renderOpponents(scores) {
    if (!room) {
      return;
    }
    els.opponents.innerHTML = '';
    room.players.forEach(function (p) {
      const div = document.createElement('div');
      div.className = 'opponent';
      const label = document.createElement('span');
      label.textContent = p.name + (p.userId === myUid ? ' (you)' : '');
      const value = document.createElement('strong');
      value.textContent = (scores && scores[p.userId]) || 0;
      div.appendChild(label);
      div.appendChild(value);
      els.opponents.appendChild(div);
    });
    renderComparison(scores);
  }

  function renderComparison(scores) {
    if (scores) {
      lastScores = scores;
    }
    if (!els.comparison || !els.comparisonPanel) {
      return;
    }
    if (comparisonHidden) {
      els.comparison.innerHTML = '';
      els.comparison.style.display = 'none';
      els.toggleComparison.textContent = 'Show';
      els.comparisonPanel.style.display = 'block';
      return;
    }
    els.comparison.style.display = 'block';
    els.toggleComparison.textContent = 'Hide';
    els.comparison.innerHTML = '';
    if (!room) {
      return;
    }
    const entries = room.players
      .map(function (p) {
        const live = lastScores[p.userId];
        return {
          userId: p.userId,
          name: p.name,
          score: live === undefined ? p.score : live,
        };
      })
      .sort(function (a, b) {
        return b.score - a.score;
      });
    const max = Math.max(
      1,
      ...entries.map(function (entry) {
        return entry.score;
      }),
    );
    entries.forEach(function (entry) {
      const row = document.createElement('div');
      row.className = 'comparison-row';
      const name = document.createElement('span');
      name.className = 'comparison-name';
      name.textContent = entry.name + (entry.userId === myUid ? ' (you)' : '');
      const bar = document.createElement('span');
      bar.className = 'comparison-bar';
      const fill = document.createElement('span');
      fill.className = 'comparison-fill';
      fill.style.width = Math.round((entry.score / max) * 100) + '%';
      bar.appendChild(fill);
      const value = document.createElement('strong');
      value.textContent = entry.score;
      row.appendChild(name);
      row.appendChild(bar);
      row.appendChild(value);
      els.comparison.appendChild(row);
    });
  }

  function appendChat(message) {
    if (!els.chatMessages) {
      return;
    }
    const div = document.createElement('div');
    div.className = 'chat-msg';
    const who = document.createElement('span');
    who.className = 'who';
    who.textContent = message.name + ': ';
    const text = document.createElement('span');
    text.textContent = message.text;
    div.appendChild(who);
    div.appendChild(text);
    els.chatMessages.appendChild(div);
    els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
  }

  function renderChatHistory(messages) {
    if (!els.chatMessages) {
      return;
    }
    els.chatMessages.innerHTML = '';
    (messages || []).forEach(appendChat);
  }

  function resetGameView() {
    els.game.querySelector('.left').textContent = 'Seconds left:';
    els.game.querySelectorAll('.correct').forEach(function (el) {
      el.textContent = 'Score: 0';
    });
    const answer = els.game.querySelector('.answer');
    answer.disabled = false;
    answer.value = '';
    els.opponents.innerHTML = '';
  }

  function startMatch(payload) {
    show('game');
    resetGameView();
    renderOpponents({});
    let remaining = Math.max(1, Math.ceil((Number(payload.startInMs) || 0) / 1000));
    showOverlay(String(remaining));
    const countdown = setInterval(function () {
      remaining -= 1;
      if (remaining > 0) {
        els.overlayText.textContent = String(remaining);
      } else {
        clearInterval(countdown);
        hideOverlay();
        runGame(payload);
      }
    }, 1000);
  }

  function runGame(payload) {
    window.init(
      Object.assign({}, payload.settings, {
        duration: payload.duration,
        seed: payload.seed,
        showEnd: false,
        onScore: function (score) {
          socket.emit('room:score', { score: score });
        },
        onEnd: function (result) {
          socket.emit('room:finish', { score: result.score, problems: result.problemLog }, function () {});
          showOverlay('Waiting for other players…');
        },
      }),
    );
  }

  function showResults(payload) {
    hideOverlay();
    show('results');
    els.resultList.innerHTML = '';
    if (payload.tournament && payload.tournament.rounds > 0) {
      const totals = payload.tournament.totals || {};
      const standings = Object.keys(totals)
        .map(function (userId) {
          const player = room
            ? room.players.find(function (p) {
                return p.userId === userId;
              })
            : null;
          return {
            userId: userId,
            name: player ? player.name : 'Player',
            total: totals[userId] || 0,
          };
        })
        .sort(function (a, b) {
          return b.total - a.total;
        });
      standings.forEach(function (entry, index) {
        const li = document.createElement('li');
        const head = document.createElement('div');
        head.className = 'result-head';
        const rank = document.createElement('span');
        rank.className = 'rank';
        rank.textContent = '#' + (index + 1);
        const name = document.createElement('span');
        name.className = 'name';
        name.textContent = entry.name + (entry.userId === myUid ? ' (you)' : '');
        const total = document.createElement('strong');
        total.textContent = entry.total;
        head.appendChild(rank);
        head.appendChild(name);
        head.appendChild(total);
        li.appendChild(head);
        els.resultList.appendChild(li);
      });
      els.resultsNote.textContent = payload.tournament.complete
        ? 'Final standings after ' + payload.tournament.rounds + ' rounds.'
        : 'Round ' +
          payload.tournament.round +
          ' of ' +
          payload.tournament.rounds +
          ' — cumulative standings.';
      const isHost = room && room.hostId === myUid;
      els.nextRound.style.display =
        isHost && !payload.tournament.complete ? 'inline-block' : 'none';
      els.rematchBtn.style.display =
        isHost && payload.tournament.complete ? 'inline-block' : 'none';
      const tournamentChart = document.getElementById('party-percentile-chart');
      if (tournamentChart) {
        tournamentChart.innerHTML = '';
      }
      return;
    }
    els.nextRound.style.display = 'none';
    payload.results.forEach(function (entry, index) {
      const li = document.createElement('li');
      const head = document.createElement('div');
      head.className = 'result-head';
      const rank = document.createElement('span');
      rank.className = 'rank';
      rank.textContent = '#' + (index + 1);
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = entry.name + (entry.userId === myUid ? ' (you)' : '');
      const score = document.createElement('strong');
      score.textContent = entry.score;
      head.appendChild(rank);
      head.appendChild(name);
      head.appendChild(score);
      li.appendChild(head);
      if (entry.percentiles) {
        const p = document.createElement('div');
        p.className = 'hint';
        const base =
          entry.percentiles.userBase === null || entry.percentiles.userBase === undefined
            ? 'First recorded on these settings'
            : 'Better than ' + entry.percentiles.userBase + '% here';
        p.textContent =
          base + ', ' + entry.percentiles.world + '% worldwide (estimated).';
        li.appendChild(p);
      }
      if (entry.rating) {
        const r = document.createElement('div');
        r.className = 'hint';
        const sign = entry.rating.delta >= 0 ? '+' : '';
        r.textContent = 'Rating ' + entry.rating.after + ' (' + sign + entry.rating.delta + ')';
        li.appendChild(r);
      }
      els.resultList.appendChild(li);
    });
    els.resultsNote.textContent = payload.isDefault
      ? ''
      : 'Custom settings — percentiles are estimated for these settings.';

    const mine = payload.results.find(function (entry) {
      return entry.userId === myUid;
    });
    const chart = document.getElementById('party-percentile-chart');
    if (chart) {
      chart.innerHTML = '';
      if (mine && mine.percentiles && payload.worldReference && window.Charts) {
        window.Charts.distribution(chart, {
          anchors: payload.worldReference.anchors.map(function (a) {
            return [a.percentile, a.score];
          }),
          score: mine.score,
          percentile: mine.percentiles.world,
          height: 150,
        });
      }
    }
    els.rematchBtn.style.display = room && room.hostId === myUid ? 'inline-block' : 'none';
  }
})();
