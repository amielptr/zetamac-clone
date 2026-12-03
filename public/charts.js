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

  global.Charts = { line: line, bars: bars };
})(window);
