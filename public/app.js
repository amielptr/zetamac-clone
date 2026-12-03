function init(options) {
  let problemStartTime;
  const game = document.getElementById('game');
  const d_left = game.querySelector('.left');
  const correctEls = game.querySelectorAll('.correct');
  const banner = game.querySelector('.banner');
  const problem = game.querySelector('.problem');
  const answer = game.querySelector('.answer');
  answer.focus();
  const wls = window.location.search;

  const generate = window.GameCore.createGenerator(
    options,
    options.seed === undefined ? null : options.seed,
  );

  let genned;
  let thisProblemLog;

  function problemGeng() {
    genned = generate();
    thisProblemLog = {
      op: genned.op,
      problem: genned.plainProblem,
      answer: genned.answer,
      entry: [],
      timeMs: -1,
      wrong: 0,
    };
    problem.textContent = genned.prettyProblem;
    answer.value = '';
    if (typeof options.onProblem === 'function') {
      options.onProblem(genned);
    }
  }

  const startTime = (problemStartTime = Date.now());
  let correct_ct = 0;
  let finished = false;
  const problemLog = [];

  function setScore() {
    correctEls.forEach(function (el) {
      el.textContent = 'Score: ' + correct_ct;
    });
  }

  answer.addEventListener('input', function (e) {
    if (finished) {
      return;
    }
    const value = e.currentTarget.value;
    if (thisProblemLog.entry) {
      const lastEntry = thisProblemLog.entry[thisProblemLog.entry.length - 1] ?? '';
      if (
        value.length - lastEntry.length > 1 ||
        /[^-\d\s]/.test(value) ||
        lastEntry.length >= 2 + String(genned.answer).length
      ) {
        thisProblemLog.entry = null;
      } else {
        thisProblemLog.entry.push(value);
      }
    }
    const answerText = String(genned.answer);
    const trimmed = value.trim();
    if (
      !thisProblemLog.wrong &&
      /^-?\d+$/.test(trimmed) &&
      trimmed.length >= answerText.length &&
      trimmed !== answerText
    ) {
      thisProblemLog.wrong = 1;
      if (typeof options.onMistake === 'function') {
        options.onMistake(genned.op);
      }
    }
    if (trimmed === answerText) {
      const now = Date.now();
      thisProblemLog.timeMs = now - problemStartTime;
      problemLog.push(thisProblemLog);
      problemStartTime = now;
      problemGeng();
      correct_ct++;
      setScore();
      if (typeof options.onScore === 'function') {
        options.onScore(correct_ct);
      }
    }
  });

  problemGeng();

  const duration = options.duration || 120;
  d_left.textContent = 'Seconds left: ' + duration;
  const timer = setInterval(function () {
    const d = duration - Math.floor((Date.now() - startTime) / 1000);
    d_left.textContent = 'Seconds left: ' + d;
    if (typeof options.onTick === 'function') {
      options.onTick(Math.max(0, d));
    }
    if (d <= 0) {
      problemLog.push(thisProblemLog);
      answer.disabled = true;
      finished = true;
      const doc = window.document;
      const bsEat = function (e) {
        return e.keyCode !== 8;
      };
      doc.addEventListener('keydown', bsEat);
      clearInterval(timer);
      setTimeout(function () {
        doc.removeEventListener('keydown', bsEat);
      }, 1000);
      if (options.showEnd !== false) {
        banner.querySelector('.start').style.display = 'none';
        banner.querySelector('.end').style.display = 'block';
      }
      if (typeof options.onEnd === 'function') {
        options.onEnd({ score: correct_ct, settings: options, problemLog: problemLog });
      }
    }
  }, 1000);

  if (/\bpink\b/.test(wls)) {
    banner.style.background = 'pink';
  }

  return {
    problemLog: problemLog,
    score: function () {
      return correct_ct;
    },
  };
}

window.init = init;
