(function () {
  const TEST_MODE = new URLSearchParams(window.location.search).has('test');

  function randInt(min, max) {
    return min + Math.floor(Math.random() * (max - min + 1));
  }

  function pick(list) {
    return list[randInt(0, list.length - 1)];
  }

  function fmt(value) {
    return String(Math.round(value * 1e6) / 1e6);
  }

  function normalize(text) {
    return String(text)
      .replace(/[\s,]/g, '')
      .replace(/\u2212/g, '-');
  }

  // --- Problem builders ---

  function differenceOfSquares(a, b) {
    const answer = a * a - b * b;
    return {
      prompt: a + '\xB2 \u2212 ' + b + '\xB2',
      answer: answer,
      steps: [
        a + '\xB2 \u2212 ' + b + '\xB2 = (' + a + ' + ' + b + ')(' + a + ' \u2212 ' + b + ')',
        '= ' + (a + b) + ' \xD7 ' + (a - b),
        '= ' + answer,
      ],
      hint: 'Factor using a\xB2 \u2212 b\xB2 = (a + b)(a \u2212 b).',
    };
  }

  function anchorAdjust(a, b) {
    const anchor = Math.round(a / 10) * 10;
    const delta = a - anchor;
    const absDelta = Math.abs(delta);
    const sign = delta >= 0 ? '+' : '\u2212';
    const answer = a * b;
    return {
      prompt: a + ' \xD7 ' + b,
      answer: answer,
      steps: [
        a + ' is ' + absDelta + ' away from ' + anchor,
        '(' + anchor + ' ' + sign + ' ' + absDelta + ') \xD7 ' + b,
        '= ' + anchor * b + ' ' + sign + ' ' + absDelta * b,
        '= ' + answer,
      ],
      hint: 'Anchor at ' + anchor + ', multiply, then add or subtract the adjustment.',
    };
  }

  function multiplyBy11(n) {
    const tens = Math.floor(n / 10);
    const ones = n % 10;
    const sum = tens + ones;
    const answer = n * 11;
    const split = sum <= 9 ? String(tens) + String(sum) + String(ones) : 'write the carry';
    return {
      prompt: n + ' \xD7 11',
      answer: answer,
      steps: [
        'Two-digit \xD7 11: outer digits stay, middle is the sum (' + tens + ' + ' + ones + ' = ' + sum + ').',
        'Result: ' + split,
        'Check: ' + n + ' \xD7 10 + ' + n + ' = ' + n * 10 + ' + ' + n + ' = ' + answer,
      ],
      hint: 'Multiply by 10, then add the number once more.',
    };
  }

  function squareEndingIn5(n) {
    const num = n * 10 + 5;
    const answer = n * (n + 1) * 100 + 25;
    return {
      prompt: num + '\xB2',
      answer: answer,
      steps: [
        'For a number ending in 5, take the leading digit ' + n + '.',
        n + ' \xD7 ' + (n + 1) + ' = ' + n * (n + 1),
        'Append 25 \u2192 ' + answer,
      ],
      hint: 'n(n + 1), then append 25.',
    };
  }

  function percentProblem(p, n) {
    const answer = (p / 100) * n;
    let steps;
    if (p === 5) {
      steps = ['10% of ' + n + ' = ' + n / 10, '5% is half of that = ' + answer];
    } else if (p === 10) {
      steps = ['10% of ' + n + ' = ' + answer];
    } else if (p === 15) {
      steps = ['10% of ' + n + ' = ' + n / 10, '5% = ' + n / 20, '15% = 10% + 5% = ' + answer];
    } else if (p === 20) {
      steps = ['10% of ' + n + ' = ' + n / 10, '20% = 2 \xD7 10% = ' + answer];
    } else if (p === 25) {
      steps = ['25% is a quarter: ' + n + ' \xF7 4 = ' + answer];
    } else if (p === 50) {
      steps = ['50% is half: ' + n + ' \xF7 2 = ' + answer];
    } else {
      steps = [
        '75% = 50% + 25%',
        n + ' \xF7 2 = ' + n / 2 + ' and ' + n + ' \xF7 4 = ' + n / 4,
        '= ' + answer,
      ];
    }
    return { prompt: p + '% of ' + n, answer: answer, steps: steps, hint: 'Split the percentage into easy parts.' };
  }

  function fractionToDecimal(num, den) {
    const answer = num / den;
    return {
      prompt: 'What is ' + num + '/' + den + ' as a decimal?',
      answer: answer,
      steps: [
        '1/' + den + ' = ' + fmt(1 / den),
        num + '/' + den + ' = ' + num + ' \xD7 ' + fmt(1 / den) + ' = ' + fmt(answer),
      ],
      hint: 'Recall 1/' + den + ', then multiply by ' + num + '.',
    };
  }

  const DRILLS = [
    {
      id: 'diffsq',
      title: 'Difference of squares',
      blurb: 'a\xB2 \u2212 b\xB2 = (a + b)(a \u2212 b).',
      explanation:
        'When you subtract two squares, factor it: a\xB2 \u2212 b\xB2 = (a + b)(a \u2212 b). The two factors are usually round and easy to multiply.',
      example: function () {
        return differenceOfSquares(23, 17);
      },
      generate: function () {
        const a = randInt(18, 39);
        const b = a - randInt(3, 9);
        return differenceOfSquares(a, b);
      },
    },
    {
      id: 'anchor',
      title: 'Anchor & adjust',
      blurb: 'Multiply near a round number, then correct.',
      explanation:
        'Round one factor to a nearby multiple of 10, multiply, then add or subtract the small adjustment. Much easier than long multiplication.',
      example: function () {
        return anchorAdjust(19, 24);
      },
      generate: function () {
        const a = pick([19, 21, 29, 31, 39, 41, 49, 51, 59, 61, 69, 71, 79, 81, 89, 91]);
        return anchorAdjust(a, randInt(12, 39));
      },
    },
    {
      id: 'mul11',
      title: 'Multiply by 11',
      blurb: 'Outer digits stay, middle is the sum.',
      explanation:
        'For a two-digit number, multiplying by 11 repeats the outer digits with the digit-sum in the middle (carry when the sum exceeds 9). Or simply \xD7 10 then add the number.',
      example: function () {
        return multiplyBy11(34);
      },
      generate: function () {
        return multiplyBy11(randInt(12, 98));
      },
    },
    {
      id: 'sq5',
      title: 'Squares ending in 5',
      blurb: 'n(n + 1), then append 25.',
      explanation:
        'To square a number ending in 5, multiply the leading digit by one more than itself, then append 25. Example: 35\xB2 = 3 \xD7 4 = 12, append 25 \u2192 1225.',
      example: function () {
        return squareEndingIn5(3);
      },
      generate: function () {
        return squareEndingIn5(randInt(1, 9));
      },
    },
    {
      id: 'percent',
      title: 'Percentage shortcuts',
      blurb: 'Break percentages into 10%, 5%, 25%...',
      explanation:
        'Build percentages from easy pieces: 10% is one-tenth, 5% is half of 10%, 25% is a quarter, 50% is a half, 75% is 50% + 25%.',
      example: function () {
        return percentProblem(15, 240);
      },
      generate: function () {
        return percentProblem(pick([5, 10, 15, 20, 25, 50, 75]), 20 * randInt(3, 30));
      },
    },
    {
      id: 'frac2dec',
      title: 'Fractions to decimals',
      blurb: 'Know 1/2, 1/4, 1/8, 1/5, 1/20, 1/25 on sight.',
      explanation:
        'Memorise common unit fractions: 1/2 = 0.5, 1/4 = 0.25, 1/5 = 0.2, 1/8 = 0.125, 1/10 = 0.1, 1/20 = 0.05, 1/25 = 0.04. Then multiply by the numerator.',
      example: function () {
        return fractionToDecimal(3, 8);
      },
      generate: function () {
        const den = pick([2, 4, 5, 8, 10, 20, 25]);
        return fractionToDecimal(randInt(1, den - 1), den);
      },
    },
  ];

  const els = {
    menu: document.getElementById('drill-menu'),
    panel: document.getElementById('drill-panel'),
    title: document.getElementById('drill-title'),
    blurb: document.getElementById('drill-blurb'),
    explanation: document.getElementById('drill-explanation'),
    exampleBody: document.getElementById('drill-example-body'),
    prompt: document.getElementById('drill-prompt'),
    answer: document.getElementById('drill-answer'),
    feedback: document.getElementById('drill-feedback'),
    steps: document.getElementById('drill-steps'),
    stats: document.getElementById('drill-stats'),
    check: document.getElementById('drill-check'),
    next: document.getElementById('drill-next'),
    hint: document.getElementById('drill-hint'),
  };

  let activeId = null;
  let current = null;
  let checked = false;

  function statsKey(id) {
    return 'zb_drill_' + id;
  }

  function loadStats(id) {
    try {
      const raw = localStorage.getItem(statsKey(id));
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed.correct === 'number' && typeof parsed.total === 'number') {
        return parsed;
      }
    } catch (e) {
      /* ignore */
    }
    return { correct: 0, total: 0 };
  }

  function saveStats(id, value) {
    try {
      localStorage.setItem(statsKey(id), JSON.stringify(value));
    } catch (e) {
      /* ignore */
    }
  }

  function renderStats() {
    if (!activeId) {
      return;
    }
    const stats = loadStats(activeId);
    const pct = stats.total ? Math.round((stats.correct / stats.total) * 100) : 0;
    els.stats.textContent =
      'Correct ' + stats.correct + ' / ' + stats.total + (stats.total ? ' (' + pct + '%)' : '');
  }

  function renderSteps(steps) {
    els.steps.innerHTML = '';
    (steps || []).forEach(function (step) {
      const li = document.createElement('li');
      li.textContent = step;
      els.steps.appendChild(li);
    });
  }

  function renderExample(drill) {
    const example = drill.example();
    els.exampleBody.innerHTML = '';
    const line = document.createElement('div');
    line.className = 'drill-example-prompt';
    line.textContent = example.prompt + ' = ' + fmt(example.answer);
    els.exampleBody.appendChild(line);
    const list = document.createElement('ol');
    list.className = 'drill-steps';
    example.steps.forEach(function (step) {
      const li = document.createElement('li');
      li.textContent = step;
      list.appendChild(li);
    });
    els.exampleBody.appendChild(list);
  }

  function newProblem() {
    if (!activeId) {
      return;
    }
    const drill = DRILLS.find(function (d) {
      return d.id === activeId;
    });
    current = drill.generate();
    checked = false;
    els.prompt.textContent = current.prompt;
    els.feedback.textContent = '';
    els.feedback.className = 'drill-feedback';
    els.steps.innerHTML = '';
    els.answer.value = '';
    els.answer.disabled = false;
    els.answer.focus();
    renderStats();
  }

  function checkAnswer() {
    if (!current) {
      return;
    }
    const value = normalize(els.answer.value);
    if (value === '') {
      els.feedback.textContent = 'Type an answer first.';
      return;
    }
    const number = Number(value);
    const ok = Number.isFinite(number) && Math.abs(number - current.answer) < 1e-9;
    const stats = loadStats(activeId);
    stats.total += 1;
    if (ok) {
      stats.correct += 1;
    }
    saveStats(activeId, stats);
    checked = true;
    els.feedback.textContent = ok
      ? 'Correct!'
      : 'Not quite — the answer is ' + fmt(current.answer) + '.';
    els.feedback.className = 'drill-feedback ' + (ok ? 'ok' : 'bad');
    renderSteps(current.steps);
    renderStats();
  }

  function selectDrill(id) {
    const drill = DRILLS.find(function (d) {
      return d.id === id;
    });
    if (!drill) {
      return;
    }
    activeId = id;
    Array.prototype.forEach.call(els.menu.children, function (button) {
      button.classList.toggle('active', button.dataset.id === id);
    });
    els.panel.style.display = 'block';
    els.title.textContent = drill.title;
    els.blurb.textContent = drill.blurb;
    els.explanation.textContent = drill.explanation;
    renderExample(drill);
    newProblem();
  }

  function renderMenu() {
    els.menu.innerHTML = '';
    DRILLS.forEach(function (drill) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'drill-tab';
      button.dataset.id = drill.id;
      button.textContent = drill.title;
      button.addEventListener('click', function () {
        selectDrill(drill.id);
      });
      els.menu.appendChild(button);
    });
  }

  els.check.addEventListener('click', checkAnswer);
  els.next.addEventListener('click', newProblem);
  els.hint.addEventListener('click', function () {
    if (current) {
      renderSteps(current.steps);
    }
  });
  els.answer.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (checked) {
        newProblem();
      } else {
        checkAnswer();
      }
    }
  });

  renderMenu();
  selectDrill(DRILLS[0].id);

  if (TEST_MODE) {
    window.__drills = {
      ids: DRILLS.map(function (d) {
        return d.id;
      }),
      select: selectDrill,
      current: function () {
        return current;
      },
    };
  }
})();
