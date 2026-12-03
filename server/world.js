// Reference distribution approximating Zetamac score percentiles for the
// "against the world" comparison.
//
// There is no official Zetamac percentile dataset. These anchors are an
// estimate derived from:
//   - public ZetaLog global leaderboards (30s/60s/120s best scores, Dec 2026)
//   - community-reported default-settings score bands (r/quant, Wall Street
//     Oasis, as summarised by QuantVault: 45-55 baseline, 55-70 competitive,
//     70+ strong)
// Each anchor is [percentile, score]. Bump WORLD_VERSION when anchors change so
// the database re-seeds.
const WORLD_VERSION = '2026-12-03';
const WORLD_SOURCE =
  'Estimate from public ZetaLog leaderboards and community-reported Zetamac score bands; not official Zetamac data.';

const ANCHORS = {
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

function anchorsFor(duration) {
  return ANCHORS[duration] || ANCHORS[120];
}

// Percentile (0..100) of the reference population scoring strictly below
// `score`, interpolated piecewise-linearly between anchors.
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
      const span = hi.s - lo.s || 1;
      const t = (value - lo.s) / span;
      return Math.round((lo.p + t * (hi.p - lo.p)) * 10) / 10;
    }
  }
  return 100;
}

function worldPercentile(score, duration) {
  return percentileFromPairs(anchorsFor(duration), score);
}

module.exports = {
  worldPercentile,
  percentileFromPairs,
  ANCHORS,
  WORLD_VERSION,
  WORLD_SOURCE,
};
