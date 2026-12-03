const OPS = [
  'add',
  'sub',
  'mul',
  'div',
  'sq',
  'cube',
  'sqrt',
  'cbrt',
  'binom',
  'subst',
  'dts',
];

const RANGE_KEYS = [
  'add_left_min',
  'add_left_max',
  'add_right_min',
  'add_right_max',
  'mul_left_min',
  'mul_left_max',
  'mul_right_min',
  'mul_right_max',
  'sq_min',
  'sq_max',
  'cube_min',
  'cube_max',
  'sqrt_min',
  'sqrt_max',
  'cbrt_min',
  'cbrt_max',
  'binom_n_min',
  'binom_n_max',
  'binom_k_min',
  'binom_k_max',
  'subst_x_min',
  'subst_x_max',
  'subst_coef_min',
  'subst_coef_max',
  'dts_left_min',
  'dts_left_max',
  'dts_right_min',
  'dts_right_max',
];

const NUMERIC_KEYS = ['duration', 'subst_degree', 'subst_mode'].concat(RANGE_KEYS);

const DEFAULTS = {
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

const DEFAULT_DURATIONS = [30, 60, 120];

function normalize(settings) {
  const src = settings || {};
  const out = {};
  OPS.forEach(function (key) {
    out[key] = Boolean(src[key]);
  });
  NUMERIC_KEYS.forEach(function (key) {
    const value = Number(src[key]);
    out[key] = Number.isFinite(value) ? value : DEFAULTS[key];
  });
  return out;
}

function settingsKey(settings) {
  const normalized = normalize(settings);
  const keys = Object.keys(normalized).sort();
  return JSON.stringify(
    keys.map(function (key) {
      return [key, normalized[key]];
    }),
  );
}

function isDefault(settings) {
  const s = normalize(settings);
  if (!(s.add && s.sub && s.mul && s.div)) {
    return false;
  }
  if (s.sq || s.cube || s.sqrt || s.cbrt || s.binom || s.subst || s.dts) {
    return false;
  }
  if (DEFAULT_DURATIONS.indexOf(s.duration) === -1) {
    return false;
  }
  if (s.subst_degree !== DEFAULTS.subst_degree || s.subst_mode !== DEFAULTS.subst_mode) {
    return false;
  }
  for (const key of RANGE_KEYS) {
    if (s[key] !== DEFAULTS[key]) {
      return false;
    }
  }
  return true;
}

module.exports = {
  OPS,
  RANGE_KEYS,
  NUMERIC_KEYS,
  DEFAULTS,
  DEFAULT_DURATIONS,
  normalize,
  settingsKey,
  isDefault,
};
