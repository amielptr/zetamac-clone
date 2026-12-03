(function (global) {
  const NS = 'http://www.w3.org/2000/svg';

  function svgEl(name, attrs) {
    const node = document.createElementNS(NS, name);
    Object.keys(attrs || {}).forEach(function (key) {
      node.setAttribute(key, attrs[key]);
    });
    return node;
  }

  function caption(container, text) {
    const div = document.createElement('div');
    div.className = 'hint';
    div.textContent = text;
    container.appendChild(div);
  }

  function line(container, values, opts) {
    const options = opts || {};
    const width = options.width || 560;
    const height = options.height || 170;
    const pad = 26;
    container.innerHTML = '';
    if (!values.length) {
      caption(container, 'No games yet.');
      return;
    }
    const max = Math.max.apply(null, values);
    const min = Math.min.apply(null, values);
    const span = Math.max(1, max - min);
    const step = values.length > 1 ? (width - 2 * pad) / (values.length - 1) : 0;
    const svg = svgEl('svg', {
      viewBox: '0 0 ' + width + ' ' + height,
      width: '100%',
      height: String(height),
      preserveAspectRatio: 'none',
    });
    const points = values.map(function (value, index) {
      const x = pad + index * step;
      const y = height - pad - ((value - min) / span) * (height - 2 * pad);
      return x + ',' + y;
    });
    svg.appendChild(
      svgEl('polyline', {
        points: points.join(' '),
        fill: 'none',
        stroke: '#0044cc',
        'stroke-width': '2',
      }),
    );
    svg.appendChild(
      svgEl('line', {
        x1: pad,
        y1: height - pad,
        x2: width - pad,
        y2: height - pad,
        stroke: '#bbbbbb',
        'stroke-width': '1',
      }),
    );
    container.appendChild(svg);
    caption(container, 'min ' + min + ' · max ' + max + ' · ' + values.length + ' games');
  }

  function bars(container, items, opts) {
    const options = opts || {};
    const width = options.width || 560;
    const height = options.height || 170;
    const pad = 26;
    container.innerHTML = '';
    if (!items.length) {
      caption(container, 'No data yet.');
      return;
    }
    const max = Math.max.apply(null, items.map(function (item) { return item.value; }));
    const barWidth = (width - 2 * pad) / items.length;
    const svg = svgEl('svg', {
      viewBox: '0 0 ' + width + ' ' + height,
      width: '100%',
      height: String(height),
    });
    items.forEach(function (item, index) {
      const barHeight = max ? (item.value / max) * (height - 2 * pad) : 0;
      svg.appendChild(
        svgEl('rect', {
          x: pad + index * barWidth + 1,
          y: height - pad - barHeight,
          width: Math.max(1, barWidth - 2),
          height: barHeight,
          fill: '#0044cc',
        }),
      );
    });
    svg.appendChild(
      svgEl('line', {
        x1: pad,
        y1: height - pad,
        x2: width - pad,
        y2: height - pad,
        stroke: '#bbbbbb',
        'stroke-width': '1',
      }),
    );
    container.appendChild(svg);
    caption(container, options.caption || '');
  }

  function distribution(container, opts) {
    const options = opts || {};
    const width = options.width || 560;
    const height = options.height || 190;
    const padL = 12;
    const padR = 12;
    const padTop = 30;
    const padBottom = 30;
    const anchors = (options.anchors || [])
      .map(function (pair) {
        return { p: Number(pair[0]), s: Number(pair[1]) };
      })
      .filter(function (a) {
        return Number.isFinite(a.p) && Number.isFinite(a.s);
      })
      .sort(function (a, b) {
        return a.s - b.s;
      });
    const score = Number(options.score);
    container.innerHTML = '';
    if (anchors.length < 2 || !Number.isFinite(score)) {
      caption(container, 'No distribution data yet.');
      return;
    }

    function cdf(value) {
      if (value <= anchors[0].s) return 0;
      const last = anchors[anchors.length - 1];
      if (value >= last.s) return 100;
      for (let i = 1; i < anchors.length; i++) {
        const lo = anchors[i - 1];
        const hi = anchors[i];
        if (value <= hi.s) {
          const span = hi.s - lo.s || 1;
          return lo.p + ((value - lo.s) / span) * (hi.p - lo.p);
        }
      }
      return 100;
    }

    const minS = Math.min(anchors[0].s, score);
    const maxS = Math.max(anchors[anchors.length - 1].s, score);
    const span = maxS - minS || 1;
    const x0 = minS - span * 0.06;
    const x1 = maxS + span * 0.06;
    const N = 180;
    const step = (x1 - x0) / N;
    const h = step / 2;
    const raw = [];
    for (let i = 0; i <= N; i++) {
      const s = x0 + step * i;
      raw.push((cdf(s + h) - cdf(s - h)) / (2 * h));
    }
    const smooth = raw.map(function (_, i) {
      let sum = 0;
      let count = 0;
      for (let k = -4; k <= 4; k++) {
        const j = i + k;
        if (j >= 0 && j <= N) {
          sum += raw[j];
          count++;
        }
      }
      return sum / count;
    });
    const maxDensity = Math.max.apply(null, smooth) || 1;

    const plotW = width - padL - padR;
    const plotH = height - padTop - padBottom;
    function X(s) {
      return padL + ((s - x0) / (x1 - x0)) * plotW;
    }
    function Y(d) {
      return padTop + (1 - d / maxDensity) * plotH;
    }

    const points = smooth.map(function (d, i) {
      return [X(x0 + step * i), Y(d)];
    });
    const baseline = height - padBottom;
    const area =
      'M ' +
      padL +
      ' ' +
      baseline +
      ' ' +
      points
        .map(function (pt) {
          return 'L ' + pt[0].toFixed(1) + ' ' + pt[1].toFixed(1);
        })
        .join(' ') +
      ' L ' +
      (width - padR) +
      ' ' +
      baseline +
      ' Z';

    const svg = svgEl('svg', {
      viewBox: '0 0 ' + width + ' ' + height,
      width: '100%',
      height: String(height),
      role: 'img',
    });

    svg.appendChild(svgEl('path', { d: area, fill: '#cfe0ff', stroke: 'none' }));

    const clipId = 'zd-' + Math.random().toString(36).slice(2);
    const defs = svgEl('defs');
    const clip = svgEl('clipPath', { id: clipId });
    clip.appendChild(
      svgEl('rect', {
        x: padL,
        y: 0,
        width: Math.max(0, X(score) - padL),
        height: String(height),
      }),
    );
    defs.appendChild(clip);
    svg.appendChild(defs);
    svg.appendChild(
      svgEl('path', {
        d: area,
        fill: '#0044cc',
        'fill-opacity': '0.5',
        'clip-path': 'url(#' + clipId + ')',
      }),
    );

    svg.appendChild(
      svgEl('polyline', {
        points: points
          .map(function (pt) {
            return pt[0].toFixed(1) + ',' + pt[1].toFixed(1);
          })
          .join(' '),
        fill: 'none',
        stroke: '#0044cc',
        'stroke-width': '1.5',
      }),
    );

    svg.appendChild(
      svgEl('line', {
        x1: padL,
        y1: baseline,
        x2: width - padR,
        y2: baseline,
        stroke: '#999999',
        'stroke-width': '1',
      }),
    );

    const markerX = X(score);
    svg.appendChild(
      svgEl('line', {
        x1: markerX,
        y1: padTop - 8,
        x2: markerX,
        y2: baseline,
        stroke: '#111111',
        'stroke-width': '1.5',
        'stroke-dasharray': '4 3',
      }),
    );
    const markerLabel = svgEl('text', {
      x: markerX,
      y: padTop - 14,
      'text-anchor': 'middle',
      'font-size': '12',
      'font-weight': 'bold',
      fill: '#111111',
    });
    markerLabel.textContent = 'You: ' + score;
    svg.appendChild(markerLabel);

    const median = anchors.reduce(function (best, a) {
      return Math.abs(a.p - 50) < Math.abs(best.p - 50) ? a : best;
    }, anchors[0]);
    const medianTick = svgEl('text', {
      x: X(median.s),
      y: baseline + 16,
      'text-anchor': 'middle',
      'font-size': '11',
      fill: '#555555',
    });
    medianTick.textContent = 'median ' + median.s;
    svg.appendChild(medianTick);

    const percentile =
      Number.isFinite(options.percentile) ? options.percentile : cdf(score);
    const pctText = svgEl('text', {
      x: width - padR,
      y: padTop - 14,
      'text-anchor': 'end',
      'font-size': '12',
      fill: '#0044cc',
      'font-weight': 'bold',
    });
    pctText.textContent = Math.round(percentile) + 'th percentile';
    svg.appendChild(pctText);

    container.appendChild(svg);
  }

  global.Charts = { line: line, bars: bars, distribution: distribution };
})(window);
