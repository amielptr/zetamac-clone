(function () {
  const TOTAL = 80;
  const DURATION_MS = 8 * 60 * 1000;

  const SETTINGS = {
    add: true,
    sub: true,
    mul: true,
    div: true,
    sq: false,
    cube: false,
    sqrt: false,
    cbrt: false,
    binom: false,
    subst: false,
    dts: false,
    duration: 120,
    subst_degree: 0,
    subst_mode: 0,
    add_left_min: 2,
    add_left_max: 100,
    add_right_min: 2,
    add_right_max: 100,
    mul_left_min: 2,
    mul_left_max: 12,
    mul_right_min: 2,
    mul_right_max: 100,
    sq_min: 2,
    sq_max: 12,
    cube_min: 2,
    cube_max: 12,
    sqrt_min: 2,
    sqrt_max: 12,
    cbrt_min: 2,
    cbrt_max: 12,
    binom_n_min: 2,
    binom_n_max: 12,
    binom_k_min: 1,
    binom_k_max: 3,
    subst_x_min: 1,
    subst_x_max: 10,
    subst_coef_min: 1,
    subst_coef_max: 10,
    dts_left_min: 10,
    dts_left_max: 30,
    dts_right_min: 10,
    dts_right_max: 30,
  };

  const els = {
    start: document.getElementById('exam-start'),
    run: document.getElementById('exam-run'),
    end: document.getElementById('exam-end'),
    timer: document.getElementById('exam-timer'),
    count: document.getElementById('exam-count'),
    score: document.getElementById('exam-score'),
    problem: document.getElementById('exam-problem-text'),
    answer: document.getElementById('exam-answer'),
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

  function buildProblems() {
    const generate = window.GameCore.createGenerator(SETTINGS, null);
    problems = [];
    for (let i = 0; i < TOTAL; i++) {
      let problem = generate();
      while (!problem) {
        problem = generate();
      }
      problems.push(problem);
    }
  }

  function updateHud() {
    els.count.textContent = Math.min(index + 1, TOTAL) + ' / ' + TOTAL;
    els.score.textContent = 'Score: ' + score;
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

  function showProblem() {
    if (index >= TOTAL) {
      finish();
      return;
    }
    els.problem.textContent = problems[index].prettyProblem;
    els.answer.value = '';
    updateHud();
    els.answer.focus();
  }

  function start() {
    buildProblems();
    index = 0;
    score = 0;
    correct = 0;
    wrong = 0;
    ended = false;
    els.start.style.display = 'none';
    els.end.style.display = 'none';
    els.run.style.display = 'block';
    els.feedback.textContent = '';
    els.feedback.className = 'exam-feedback';
    els.answer.disabled = false;
    endTime = Date.now() + DURATION_MS;
    clearInterval(timer);
    tick();
    timer = setInterval(tick, 250);
    showProblem();
  }

  function submit() {
    if (ended) {
      return;
    }
    const value = els.answer.value.trim();
    if (value === '') {
      return;
    }
    const problem = problems[index];
    if (value === String(problem.answer)) {
      correct += 1;
      score = Math.max(0, score + 1);
      els.feedback.textContent = 'Correct +1';
      els.feedback.className = 'exam-feedback ok';
    } else {
      wrong += 1;
      score = Math.max(0, score - 2);
      els.feedback.textContent = 'Wrong −2 (answer ' + problem.answer + ')';
      els.feedback.className = 'exam-feedback bad';
    }
    index += 1;
    updateHud();
    if (index >= TOTAL) {
      finish();
      return;
    }
    showProblem();
  }

  function finish() {
    if (ended) {
      return;
    }
    ended = true;
    clearInterval(timer);
    els.answer.disabled = true;
    els.run.style.display = 'none';
    els.end.style.display = 'block';
    const answered = correct + wrong;
    const unanswered = TOTAL - answered;
    const accuracy = answered ? Math.round((correct / answered) * 100) : 0;
    const usedMs = DURATION_MS - Math.max(0, endTime - Date.now());
    els.final.textContent =
      'Score: ' +
      score +
      '  ·  correct ' +
      correct +
      ', wrong ' +
      wrong +
      ', unanswered ' +
      unanswered +
      ', accuracy ' +
      accuracy +
      '%';
    els.breakdown.textContent =
      'Time used: ' + Math.round(usedMs / 1000) + 's of ' + DURATION_MS / 1000 + 's';
  }

  els.begin.addEventListener('click', start);
  els.again.addEventListener('click', start);
  els.answer.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      submit();
    }
  });
})();
