(function () {
  const TOTAL = 80;
  const DURATION_MS = 8 * 60 * 1000;
  const TEST_MODE = new URLSearchParams(window.location.search).has('test');

  const els = {
    start: document.getElementById('exam-start'),
    run: document.getElementById('exam-run'),
    end: document.getElementById('exam-end'),
    timer: document.getElementById('exam-timer'),
    count: document.getElementById('exam-count'),
    score: document.getElementById('exam-score'),
    question: document.getElementById('exam-question'),
    options: document.getElementById('exam-options'),
    feedback: document.getElementById('exam-feedback'),
    final: document.getElementById('exam-final'),
    breakdown: document.getElementById('exam-breakdown'),
    begin: document.getElementById('exam-begin'),
    again: document.getElementById('exam-again'),
  };

  let problems = [];
  let index = 0;
  let score = 0;
  let correct = 0;
  let wrong = 0;
  let endTime = 0;
  let timer = null;
  let ended = true;
  let lastFeedback = '';

  function randInt(min, max) {
    return min + Math.floor(Math.random() * (max - min + 1));
  }

  function pick(list) {
    return list[randInt(0, list.length - 1)];
  }

  function fmt(value) {
    const rounded = Math.round(value * 1e6) / 1e6;
    return String(rounded);
  }

  // --- Question generators (Optiver-style mix) ---

  function qIntAddSub() {
    if (Math.random() < 0.5) {
      const a = randInt(150, 999);
      const b = randInt(25, 199);
      return { text: a + ' + ' + b, answer: a + b };
    }
    const a = randInt(250, 999);
    let b = randInt(25, 199);
    if (b >= a) {
      b = a - 1;
    }
    return { text: a + ' − ' + b, answer: a - b };
  }

  function qIntMul() {
    const a = randInt(13, 49);
    const b = randInt(6, 19);
    return { text: a + ' × ' + b, answer: a * b };
  }

  function qIntDiv() {
    const b = randInt(7, 19);
    const q = randInt(5, 40);
    return { text: b * q + ' ÷ ' + b, answer: q };
  }

  function qDecAddSub() {
    const a = randInt(20, 499) / 10;
    let b = randInt(5, 299) / 10;
    if (Math.random() < 0.5) {
      return { text: fmt(a) + ' + ' + fmt(b), answer: a + b };
    }
    if (b >= a) {
      b = Math.max(0.1, a - randInt(1, 20) / 10);
    }
    return { text: fmt(a) + ' − ' + fmt(b), answer: a - b };
  }

  function qDecMul() {
    const a = randInt(2, 49) / 10;
    const b = randInt(6, 40);
    return { text: fmt(a) + ' × ' + b, answer: a * b };
  }

  function qDecDiv() {
    const d = randInt(2, 49) / 10;
    const q = randInt(2, 30);
    const dividend = Math.round(d * q * 10) / 10;
    return { text: fmt(dividend) + ' ÷ ' + fmt(d), answer: q };
  }

  function qFracOf() {
    const den = pick([2, 4, 5, 8, 10]);
    const num = randInt(1, den - 1);
    const n = den * randInt(5, 20);
    return { text: num + '/' + den + ' of ' + n, answer: (num * n) / den };
  }

  function qFracAdd() {
    const den = pick([2, 4, 5, 8, 10]);
    const a = randInt(1, den - 1);
    const b = randInt(1, den - 1);
    return { text: a + '/' + den + ' + ' + b + '/' + den, answer: (a + b) / den };
  }

  function qFracToDec() {
    const den = pick([2, 4, 5, 8, 10, 20, 25]);
    const num = randInt(1, den - 1);
    return { text: 'What is ' + num + '/' + den + ' as a decimal?', answer: num / den };
  }

  function qPercentOf() {
    const p = pick([5, 10, 15, 20, 25, 30, 40, 50, 60, 75]);
    const n = 20 * randInt(5, 40);
    return { text: p + '% of ' + n, answer: (p / 100) * n };
  }

  function qPercentReverse() {
    const p = pick([10, 20, 25, 40, 50, 60, 75]);
    const n = 20 * randInt(4, 30);
    const x = (p / 100) * n;
    return { text: x + ' is what % of ' + n + '?', answer: p };
  }

  function qMissingAdd() {
    const a = randInt(25, 299);
    const b = randInt(25, 299);
    const c = a + b;
    if (Math.random() < 0.5) {
      return { text: '? + ' + a + ' = ' + c, answer: b };
    }
    return { text: c + ' − ? = ' + a, answer: b };
  }

  function qMissingMul() {
    const a = randInt(13, 99);
    const b = randInt(4, 19);
    return { text: a + ' × ? = ' + a * b, answer: b };
  }

  function qMissingDecimalMul() {
    const a = randInt(13, 99);
    const b = randInt(12, 49) / 10;
    const c = Math.round(a * b * 10) / 10;
    return { text: a + ' × ? = ' + fmt(c), answer: b };
  }

  function qMissingDiv() {
    const a = randInt(4, 19);
    const b = randInt(4, 40);
    return { text: a * b + ' ÷ ? = ' + a, answer: b };
  }

  function qMissingPercent() {
    const p = pick([10, 20, 25, 40, 50, 75]);
    const n = 20 * randInt(4, 25);
    return { text: '?% of ' + n + ' = ' + (p / 100) * n, answer: p };
  }

  const GENERATORS = [
    qIntAddSub,
    qIntAddSub,
    qIntMul,
    qIntDiv,
    qDecAddSub,
    qDecMul,
    qDecDiv,
    qFracOf,
    qFracAdd,
    qFracToDec,
    qPercentOf,
    qPercentReverse,
    qMissingAdd,
    qMissingMul,
    qMissingDecimalMul,
    qMissingDiv,
    qMissingPercent,
  ];

  function makeOptions(answer) {
    const correctText = fmt(answer);
    const isInteger = Math.abs(answer - Math.round(answer)) < 1e-9;
    const deltas = isInteger
      ? [1, -1, 2, -2, 3, -3, 5, -5, 10, -10, Math.max(1, Math.round(Math.abs(answer) * 0.1))]
      : [0.1, -0.1, 0.2, -0.2, 0.5, -0.5, 1, -1, 0.05, -0.05];
    const candidates = [];
    deltas.forEach(function (delta) {
      candidates.push(answer + delta);
    });
    candidates.push(answer * 10, answer / 10, answer * 2, answer / 2);
    if (isInteger && Math.abs(answer) >= 10) {
      const chars = String(Math.abs(Math.round(answer))).split('');
      if (chars.length >= 2) {
        const reversed = Number(chars.reverse().join(''));
        candidates.push(reversed);
      }
    }
    const values = [correctText];
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = randInt(0, i);
      const temp = candidates[i];
      candidates[i] = candidates[j];
      candidates[j] = temp;
    }
    for (let i = 0; i < candidates.length && values.length < 4; i++) {
      const value = candidates[i];
      if (!Number.isFinite(value) || value <= 0) {
        continue;
      }
      const text = fmt(value);
      if (text !== correctText && values.indexOf(text) === -1) {
        values.push(text);
      }
    }
    while (values.length < 4) {
      const value = Math.max(1, Math.round(answer + randInt(-8, 8)));
      const text = fmt(value);
      if (text !== correctText && values.indexOf(text) === -1) {
        values.push(text);
      }
    }
    for (let i = values.length - 1; i > 0; i--) {
      const j = randInt(0, i);
      const temp = values[i];
      values[i] = values[j];
      values[j] = temp;
    }
    return { options: values, correctIndex: values.indexOf(correctText) };
  }

  function makeQuestion() {
    const generator = pick(GENERATORS);
    const question = generator();
    const answerText = fmt(question.answer);
    const built = makeOptions(question.answer);
    return {
      text: question.text,
      answer: answerText,
      options: built.options,
      correctIndex: built.correctIndex,
    };
  }

  function buildProblems() {
    problems = [];
    for (let i = 0; i < TOTAL; i++) {
      problems.push(makeQuestion());
    }
  }

  function updateHud() {
    els.count.textContent = Math.min(index + 1, TOTAL) + ' / ' + TOTAL;
    els.score.textContent = 'Net: ' + score;
  }

  function tick() {
    const remaining = Math.max(0, endTime - Date.now());
    const totalSeconds = Math.ceil(remaining / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    els.timer.textContent = minutes + ':' + String(seconds).padStart(2, '0');
    if (remaining <= 0 && !ended) {
      finish();
    }
  }

  function showQuestion() {
    if (index >= TOTAL) {
      finish();
      return;
    }
    const question = problems[index];
    updateHud();
    els.question.textContent = question.text;
    els.options.innerHTML = '';
    question.options.forEach(function (option, optionIndex) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'exam-option';
      button.dataset.index = String(optionIndex);
      const key = document.createElement('span');
      key.className = 'exam-key';
      key.textContent = String(optionIndex + 1);
      const value = document.createElement('span');
      value.textContent = option;
      button.appendChild(key);
      button.appendChild(value);
      button.addEventListener('click', function () {
        select(optionIndex);
      });
      els.options.appendChild(button);
    });
    els.feedback.textContent = lastFeedback;
    if (TEST_MODE) {
      window.__examCurrent = {
        correctIndex: question.correctIndex,
        text: question.text,
        options: question.options,
        index: index,
      };
    }
  }

  function start() {
    buildProblems();
    index = 0;
    score = 0;
    correct = 0;
    wrong = 0;
    lastFeedback = '';
    ended = false;
    els.start.style.display = 'none';
    els.end.style.display = 'none';
    els.run.style.display = 'block';
    els.feedback.textContent = '';
    els.feedback.className = 'exam-feedback';
    endTime = Date.now() + DURATION_MS;
    clearInterval(timer);
    tick();
    timer = setInterval(tick, 250);
    showQuestion();
  }

  function select(optionIndex) {
    if (ended) {
      return;
    }
    const question = problems[index];
    if (optionIndex === question.correctIndex) {
      correct += 1;
      score += 1;
      lastFeedback = 'Correct +1';
      els.feedback.className = 'exam-feedback ok';
    } else {
      wrong += 1;
      score -= 1;
      lastFeedback = 'Wrong −1 (answer ' + question.options[question.correctIndex] + ')';
      els.feedback.className = 'exam-feedback bad';
    }
    index += 1;
    if (index >= TOTAL) {
      finish();
      return;
    }
    showQuestion();
  }

  function finish() {
    if (ended) {
      return;
    }
    ended = true;
    clearInterval(timer);
    els.run.style.display = 'none';
    els.end.style.display = 'block';
    const answered = correct + wrong;
    const unanswered = TOTAL - answered;
    const accuracy = answered ? Math.round((correct / answered) * 100) : 0;
    const usedMs = DURATION_MS - Math.max(0, endTime - Date.now());
    els.final.textContent =
      'Net score: ' +
      score +
      '  ·  correct ' +
      correct +
      ', wrong ' +
      wrong +
      ', answered ' +
      answered +
      ' of ' +
      TOTAL +
      ', accuracy ' +
      accuracy +
      '%';
    els.breakdown.textContent =
      'Time used: ' +
      Math.round(usedMs / 1000) +
      's of ' +
      DURATION_MS / 1000 +
      's · candidate-reported pass line ≈ 55 net, 70+ competitive.';
  }

  els.begin.addEventListener('click', start);
  els.again.addEventListener('click', start);
  document.addEventListener('keydown', function (event) {
    if (ended) {
      return;
    }
    const key = String(event.key || '').toLowerCase();
    let optionIndex = -1;
    if (key >= '1' && key <= '4') {
      optionIndex = Number(key) - 1;
    } else if (key >= 'a' && key <= 'd') {
      optionIndex = key.charCodeAt(0) - 97;
    }
    if (optionIndex >= 0 && problems[index]) {
      event.preventDefault();
      select(optionIndex);
    }
  });
})();
