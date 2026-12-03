const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { DEFAULTS } = require('../server/defaults');

function loadGameCore() {
  const sandbox = { window: {}, Math: Math, JSON: JSON };
  vm.createContext(sandbox);
  const code = fs.readFileSync(path.join(__dirname, '..', 'public', 'game-core.js'), 'utf8');
  vm.runInContext(code, sandbox);
  return sandbox.window.GameCore;
}

const ALL_OPS = {
  ...DEFAULTS,
  sq: true,
  cube: true,
  sqrt: true,
  cbrt: true,
  binom: true,
  subst: true,
  dts: true,
};

function typeOf(pretty) {
  if (pretty.indexOf('(x) = ') !== -1) return 'subst';
  if (pretty.indexOf('\xB2 \u2013 ') !== -1) return 'dts';
  if (pretty.charAt(0) === '\u221A') return 'sqrt';
  if (pretty.charAt(0) === '\u221B') return 'cbrt';
  if (pretty.charAt(0) === 'C') return 'binom';
  if (/\xB3$/.test(pretty)) return 'cube';
  if (/\xB2$/.test(pretty)) return 'sq';
  if (pretty.indexOf(' \xD7 ') !== -1) return 'mul';
  if (pretty.indexOf(' \xF7 ') !== -1) return 'div';
  if (pretty.indexOf(' \u2013 ') !== -1) return 'sub';
  if (pretty.indexOf(' + ') !== -1) return 'add';
  return 'unknown';
}

test('seeded generator is deterministic and yields integer answers', function () {
  const GameCore = loadGameCore();
  const a = GameCore.createGenerator(ALL_OPS, 987654321);
  const b = GameCore.createGenerator(ALL_OPS, 987654321);
  const typeSet = {};
  for (let i = 0; i < 2000; i++) {
    const pa = a();
    const pb = b();
    assert.equal(pa.plainProblem, pb.plainProblem);
    assert.equal(pa.prettyProblem, pb.prettyProblem);
    assert.equal(pa.answer, pb.answer);
    assert.equal(Number.isInteger(pa.answer), true, 'non-integer: ' + pa.plainProblem);
    typeSet[typeOf(pa.prettyProblem)] = true;
  }
  const types = Object.keys(typeSet).sort();
  assert.equal(types.length, 11, 'expected all 11 types, got ' + types.join(','));
});

test('different seeds produce different problem streams', function () {
  const GameCore = loadGameCore();
  const a = GameCore.createGenerator(ALL_OPS, 1);
  const b = GameCore.createGenerator(ALL_OPS, 2);
  let same = 0;
  for (let i = 0; i < 50; i++) {
    if (a().prettyProblem === b().prettyProblem) same++;
  }
  assert.ok(same < 40, 'streams look identical');
});

test('unseeded generator also produces integers', function () {
  const GameCore = loadGameCore();
  const gen = GameCore.createGenerator(ALL_OPS, null);
  for (let i = 0; i < 300; i++) {
    assert.equal(Number.isInteger(gen().answer), true);
  }
});
