const { DEFAULTS } = require('./defaults');

// Reference distributions for the "against the world" comparison.
//
// There is no official Zetamac percentile dataset. The base anchors come from
// public ZetaLog leaderboards and community score bands (45-55 baseline,
// 70+ strong). For non-default settings we scale the base anchors by an
// estimated difficulty factor, so every settings combination gets its own
// distribution. These are estimates, not official figures.
const WORLD_VERSION = '2026-12-03c';
const WORLD_SOURCE =
  'Estimate from public ZetaLog leaderboards and community score bands, scaled per settings; not official Zetamac data.';

const BASE_ANCHORS = {
  30: [
    [1, 3],
    [5, 5],
    [10, 7],
    [25, 10],
    [50, 13],
    [75, 18],
    [90, 24],
    [95, 29],
    [99, 38],
  ],
  60: [
    [1, 6],
    [5, 10],
    [10, 14],
    [25, 19],
    [50, 26],
    [75, 35],
    [90, 45],
    [95, 54],
    [99, 68],
  ],
  120: [
    [1, 8],
    [5, 15],
    [10, 20],
    [25, 30],
    [50, 45],
    [75, 63],
    [90, 82],
    [95, 97],
    [99, 125],
  ],
};

// Rough seconds-per-problem weights and reference spans used to estimate how
// much harder or easier a settings combination is than the Zetamac defaults.
const OP_BASE_SECONDS = {
  add: 1.6,
  sub: 2.0,
  mul: 2.2,
  div: 2.6,
  sq: 2.0,
  cube: 3.0,
  sqrt: 2.4,
  cbrt: 3.2,
  binom: 4.0,
  subst: 5.0,
  dts: 2.6,
};

const OP_DEFAULT_SPAN = {
  add: 99,
  sub: 99,
  mul: 55,
  div: 55,
  sq: 11,
  cube: 11,
  sqrt: 11,
  cbrt: 11,
  binom: 11,
  subst: 9,
  dts: 20,
};

const ALL_OPS = ['add', 'sub', 'mul', 'div', 'sq', 'cube', 'sqrt', 'cbrt', 'binom', 'subst', 'dts'];

function span(min, max) {
  const a = Number(min);
  const b = Number(max);
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    return 1;
  }
  return Math.max(1, Math.abs(b - a) + 1);
}

function avgSpan(min1, max1, min2, max2) {
  return (span(min1, max1) + span(min2, max2)) / 2;
}

function opSpan(settings, op) {
  switch (op) {
    case 'add':
    case 'sub':
      return avgSpan(settings.add_left_min, settings.add_left_max, settings.add_right_min, settings.add_right_max);
    case 'mul':
    case 'div':
      return avgSpan(settings.mul_left_min, settings.mul_left_max, settings.mul_right_min, settings.mul_right_max);
    case 'sq':
      return span(settings.sq_min, settings.sq_max);
    case 'cube':
      return span(settings.cube_min, settings.cube_max);
    case 'sqrt':
      return span(settings.sqrt_min, settings.sqrt_max);
    case 'cbrt':
      return span(settings.cbrt_min, settings.cbrt_max);
    case 'binom':
      return span(settings.binom_n_min, settings.binom_n_max);
    case 'subst':
      return span(settings.subst_x_min, settings.subst_x_max);
    case 'dts':
      return span(settings.dts_left_min, settings.dts_left_max);
    default:
      return 1;
  }
}

function opSeconds(settings, op) {
  const base = OP_BASE_SECONDS[op] || 2;
  const reference = OP_DEFAULT_SPAN[op] || 10;
  const factor = Math.max(0.5, 1 + 0.28 * Math.log2(opSpan(settings, op) / reference));
  return base * factor;
}

function enabledOps(settings) {
  return ALL_OPS.filter(function (op) {
    return Boolean(settings[op]);
  });
}

function expectedSeconds(settings) {
  const ops = enabledOps(settings);
  if (!ops.length) {
    return opSeconds(DEFAULTS, 'add');
  }
  let total = 0;
  ops.forEach(function (op) {
    total += opSeconds(settings, op);
  });
  return total / ops.length;
}

function defaultSeconds() {
  let total = 0;
  ['add', 'sub', 'mul', 'div'].forEach(function (op) {
    total += opSeconds(DEFAULTS, op);
  });
  return total / 4;
}

// >1 means the settings are easier than Zetamac defaults (scores scale up),
// <1 means harder (scores scale down).
function difficultyFactor(settings) {
  const expected = expectedSeconds(settings || DEFAULTS);
  const reference = defaultSeconds();
  return Math.max(0.35, Math.min(2.0, reference / expected));
}

function scaleAnchors(base, factor) {
  const scaled = base.map(function (pair) {
    return [Number(pair[0]), Math.round(Number(pair[1]) * factor)];
  });
  scaled.sort(function (a, b) {
    return a[0] - b[0];
  });
  for (let i = 0; i < scaled.length; i++) {
    if (scaled[i][1] < 0) {
      scaled[i][1] = 0;
    }
    if (i > 0 && scaled[i][1] <= scaled[i - 1][1]) {
      scaled[i][1] = scaled[i - 1][1] + 1;
    }
  }
  return scaled;
}

function anchorsFor(duration) {
  return (BASE_ANCHORS[duration] || BASE_ANCHORS[120]).slice();
}

function anchorsForSettings(settings) {
  const s = settings || DEFAULTS;
  const duration = Number(s.duration) || 120;
  return scaleAnchors(anchorsFor(duration), difficultyFactor(s));
}

function percentileFromPairs(pairs, score) {
  const anchors = (pairs || [])
    .map(function (pair) {
      return { p: Number(pair[0]), s: Number(pair[1]) };
    })
    .filter(function (a) {
      return Number.isFinite(a.p) && Number.isFinite(a.s);
    })
    .sort(function (a, b) {
      return a.s - b.s;
    });
  if (!anchors.length) {
    return null;
  }
  const value = Number(score);
  if (!Number.isFinite(value)) {
    return null;
  }
  if (value <= anchors[0].s) {
    return 0;
  }
  const last = anchors[anchors.length - 1];
  if (value >= last.s) {
    return 100;
  }
  for (let i = 1; i < anchors.length; i++) {
    const lo = anchors[i - 1];
    const hi = anchors[i];
    if (value <= hi.s) {
      const span2 = hi.s - lo.s || 1;
      const t = (value - lo.s) / span2;
      return Math.round((lo.p + t * (hi.p - lo.p)) * 10) / 10;
    }
  }
  return 100;
}

function worldPercentile(score, duration) {
  return percentileFromPairs(anchorsFor(duration), score);
}

// Score at a given percentile (inverse of percentileFromPairs).
function scoreAtPercentile(pairs, pct) {
  const anchors = (pairs || [])
    .map(function (pair) {
      return { p: Number(pair[0]), s: Number(pair[1]) };
    })
    .filter(function (a) {
      return Number.isFinite(a.p) && Number.isFinite(a.s);
    })
    .sort(function (a, b) {
      return a.p - b.p;
    });
  if (!anchors.length) {
    return null;
  }
  const target = Math.max(0, Math.min(100, Number(pct)));
  if (target <= anchors[0].p) {
    return anchors[0].s;
  }
  const last = anchors[anchors.length - 1];
  if (target >= last.p) {
    return last.s;
  }
  for (let i = 1; i < anchors.length; i++) {
    const lo = anchors[i - 1];
    const hi = anchors[i];
    if (target <= hi.p) {
      const span = hi.p - lo.p || 1;
      const t = (target - lo.p) / span;
      return lo.s + t * (hi.s - lo.s);
    }
  }
  return last.s;
}

module.exports = {
  worldPercentile,
  percentileFromPairs,
  scoreAtPercentile,
  anchorsFor,
  anchorsForSettings,
  difficultyFactor,
  BASE_ANCHORS,
  ANCHORS: BASE_ANCHORS,
  WORLD_VERSION,
  WORLD_SOURCE,
};
