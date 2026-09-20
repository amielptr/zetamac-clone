function rand(n) {
  return Math.floor(Math.random() * n);
}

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

  function randGen(min, max) {
    return function () {
      return min + rand(max - min + 1);
    };
  }

  const genTypes = [
    'add_left',
    'add_right',
    'mul_left',
    'mul_right',
    'sq',
    'cube',
    'sqrt',
    'cbrt',
    'binom_n',
    'binom_k',
    'subst_x',
    'subst_coef',
    'dts_left',
    'dts_right',
  ];
  const genDefaults = {
    add_left: [2, 100],
    add_right: [2, 100],
    mul_left: [2, 12],
    mul_right: [2, 100],
    sq: [2, 12],
    cube: [2, 12],
    sqrt: [2, 12],
    cbrt: [2, 12],
    binom_n: [2, 12],
    binom_k: [1, 3],
    subst_x: [1, 10],
    subst_coef: [1, 10],
    dts_left: [10, 30],
    dts_right: [10, 30],
  };
  const randGens = {};
  genTypes.forEach(function (type) {
    const def = genDefaults[type];
    const min = options[`${type}_min`] ?? def[0];
    const max = options[`${type}_max`] ?? def[1];
    randGens[type] = randGen(min, max);
  });

  function pg_add() {
    const left = randGens[genTypes[0]]();
    const right = randGens[genTypes[1]]();
    return {
      prettyProblem: left + ' + ' + right,
      plainProblem: left + ' + ' + right,
      answer: left + right,
    };
  }

  function pg_sub() {
    const first = randGens[genTypes[0]]();
    const second = randGens[genTypes[1]]();
    const left = first + second;
    const right = first;
    return {
      prettyProblem: left + ' \u2013 ' + right,
      plainProblem: left + ' - ' + right,
      answer: left - right,
    };
  }

  function pg_mul() {
    const left = randGens[genTypes[2]]();
    const right = randGens[genTypes[3]]();
    return {
      prettyProblem: left + ' \xD7 ' + right,
      plainProblem: left + ' * ' + right,
      answer: left * right,
    };
  }

  function pg_div() {
    const first = randGens[genTypes[2]]();
    const second = randGens[genTypes[3]]();
    if (first !== 0) {
      const left = first * second;
      const right = first;
      return {
        prettyProblem: left + ' \xF7 ' + right,
        plainProblem: left + ' / ' + right,
        answer: left / right,
      };
    }
  }

  function pg_sq() {
    const n = randGens.sq();
    return {
      prettyProblem: n + '\xB2',
      plainProblem: n + ' ^ 2',
      answer: n * n,
    };
  }

  function pg_cube() {
    const n = randGens.cube();
    return {
      prettyProblem: n + '\xB3',
      plainProblem: n + ' ^ 3',
      answer: n * n * n,
    };
  }

  function pg_sqrt() {
    const n = randGens.sqrt();
    const radicand = n * n;
    return {
      prettyProblem: '\u221A' + radicand,
      plainProblem: 'sqrt(' + radicand + ')',
      answer: Math.abs(n),
    };
  }

  function pg_cbrt() {
    const n = randGens.cbrt();
    const radicand = n * n * n;
    return {
      prettyProblem: '\u221B' + radicand,
      plainProblem: 'cbrt(' + radicand + ')',
      answer: n,
    };
  }

  function binom(n, k) {
    if (k < 0 || k > n) {
      return 0;
    }
    if (k > n - k) {
      k = n - k;
    }
    let result = 1;
    for (let i = 0; i < k; i++) {
      result = (result * (n - i)) / (i + 1);
    }
    return result;
  }

  function pg_binom() {
    let n = randGens.binom_n();
    if (n < 0) {
      n = 0;
    }
    if (n > 56) {
      n = 56;
    }
    let k = randGens.binom_k();
    if (k < 0) {
      k = 0;
    }
    if (k > n) {
      k = n;
    }
    return {
      prettyProblem: 'C(' + n + ', ' + k + ')',
      plainProblem: 'C(' + n + ',' + k + ')',
      answer: binom(n, k),
    };
  }

  function polyTerm(coef, power) {
    const abs = Math.abs(coef);
    if (power === 0) {
      return String(abs);
    }
    let body = abs === 1 ? '' : String(abs);
    body += 'x';
    if (power === 2) {
      body += '\xB2';
    }
    return body;
  }

  function polyStr(terms) {
    let out = '';
    terms.forEach(function (t) {
      if (t.coef === 0) {
        return;
      }
      if (out === '') {
        out += (t.coef < 0 ? '\u2013' : '') + polyTerm(t.coef, t.power);
      } else {
        out += (t.coef < 0 ? ' \u2013 ' : ' + ') + polyTerm(t.coef, t.power);
      }
    });
    return out;
  }

  function nonzeroCoef() {
    let coef = 0;
    while (coef === 0) {
      coef = randGens.subst_coef();
    }
    return coef;
  }

  function pg_subst() {
    const name = ['f', 'g', 'h'][rand(3)];
    const x = randGens.subst_x();
    const degree =
      options.subst_degree === 1 || options.subst_degree === 2
        ? options.subst_degree
        : 1 + rand(2);
    const derivative =
      options.subst_mode === 1 ? true : options.subst_mode === 2 ? rand(2) === 1 : false;
    const a = nonzeroCoef();
    let answer;
    let terms;
    if (degree === 1) {
      const b = randGens.subst_coef();
      answer = derivative ? a : a * x + b;
      terms = [
        { coef: a, power: 1 },
        { coef: b, power: 0 },
      ];
    } else {
      const b = randGens.subst_coef();
      const c = randGens.subst_coef();
      answer = derivative ? 2 * a * x + b : a * x * x + b * x + c;
      terms = [
        { coef: a, power: 2 },
        { coef: b, power: 1 },
        { coef: c, power: 0 },
      ];
    }
    const asked = name + (derivative ? "'" : '') + '(' + x + ')';
    const problem = name + '(x) = ' + polyStr(terms) + ', ' + asked;
    return {
      prettyProblem: problem,
      plainProblem: problem,
      answer: answer,
    };
  }

  function pg_dts() {
    const left = randGens.dts_left();
    const right = randGens.dts_right();
    return {
      prettyProblem: left + '\xB2 \u2013 ' + right + '\xB2',
      plainProblem: left + '^2 - ' + right + '^2',
      answer: left * left - right * right,
    };
  }

  const pgs = [];
  if (options.add) {
    pgs.push(pg_add);
  }
  if (options.sub) {
    pgs.push(pg_sub);
  }
  if (options.mul) {
    pgs.push(pg_mul);
  }
  if (options.div) {
    pgs.push(pg_div);
  }
  if (options.sq) {
    pgs.push(pg_sq);
  }
  if (options.cube) {
    pgs.push(pg_cube);
  }
  if (options.sqrt) {
    pgs.push(pg_sqrt);
  }
  if (options.cbrt) {
    pgs.push(pg_cbrt);
  }
  if (options.binom) {
    pgs.push(pg_binom);
  }
  if (options.subst) {
    pgs.push(pg_subst);
  }
  if (options.dts) {
    pgs.push(pg_dts);
  }

  function problemGen() {
    let genned;
    while (genned == null) {
      genned = pgs[rand(pgs.length)]();
    }
    return genned;
  }

  let genned;
  let thisProblemLog;

  function problemGeng() {
    genned = problemGen();
    thisProblemLog = {
      problem: genned.plainProblem,
      answer: genned.answer,
      entry: [],
      timeMs: -1,
    };
    problem.textContent = genned.prettyProblem;
    answer.value = '';
  }

  const startTime = (problemStartTime = Date.now());
  let correct_ct = 0;
  let finished = false;
  const problemLog = [];

  answer.addEventListener('input', function (e) {
    if (finished) {
      return;
    }
    const value = e.currentTarget.value;
    if (thisProblemLog.entry) {
      const lastEntry = thisProblemLog.entry[thisProblemLog.entry.length - 1] ?? '';
      if (
        value.length - lastEntry.length > 1 || // paste
        /[^-\d\s]/.test(value) || // non-numeric
        lastEntry.length >= 2 + String(genned.answer).length // too long
      ) {
        thisProblemLog.entry = null;
      } else {
        thisProblemLog.entry.push(value);
      }
    }
    if (value.trim() === String(genned.answer)) {
      const now = Date.now();
      thisProblemLog.timeMs = now - problemStartTime;
      problemLog.push(thisProblemLog);
      problemStartTime = now;
      problemGeng();
      correct_ct++;
      correctEls.forEach(function (el) {
        el.textContent = 'Score: ' + correct_ct;
      });
    }
  });

  problemGeng();

  const duration = options.duration || 120;
  d_left.textContent = 'Seconds left: ' + duration;
  const timer = setInterval(function () {
    const d = duration - Math.floor((Date.now() - startTime) / 1000);
    d_left.textContent = 'Seconds left: ' + d;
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
      banner.querySelector('.start').style.display = 'none';
      banner.querySelector('.end').style.display = 'block';
      if (typeof options.onEnd === 'function') {
        options.onEnd({ score: correct_ct, settings: options });
      }
    }
  }, 1000);

  if (/\bpink\b/.test(wls)) {
    banner.style.background = 'pink';
  }

  return { problemLog: problemLog };
}

window.init = init;
