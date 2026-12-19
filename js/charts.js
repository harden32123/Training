// 零依赖响应式 SVG 数据图表引擎（完全离线可用）

export function renderLineChartSVG({
  points = [],        // [{ label, value }]
  goalValue = null,
  goalLabel = '',
  unit = '',
  color = '#00E59B',
  height = 170
}) {
  if (!points.length) {
    return `<div class="chart-empty">暂无足够数据，记录 2 次以上即可看到趋势曲线</div>`;
  }
  const W = 340;
  const H = height;
  const padL = 38;
  const padR = 14;
  const padT = 18;
  const padB = 26;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const vals = points.map(p => Number(p.value)).filter(v => !isNaN(v));
  if (goalValue !== null && !isNaN(Number(goalValue))) vals.push(Number(goalValue));
  let minV = Math.min(...vals);
  let maxV = Math.max(...vals);
  if (minV === maxV) {
    minV -= 1;
    maxV += 1;
  } else {
    const spread = maxV - minV;
    minV -= spread * 0.15;
    maxV += spread * 0.15;
  }

  const xOf = (i) => points.length === 1 ? padL + innerW / 2 : padL + (i / (points.length - 1)) * innerW;
  const yOf = (v) => padT + innerH - ((v - minV) / (maxV - minV)) * innerH;

  const coords = points.map((p, i) => ({ x: xOf(i), y: yOf(Number(p.value)), label: p.label, value: p.value }));
  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath = coords.length > 1
    ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
    : '';

  const gradId = `g_${Math.random().toString(36).slice(2, 8)}`;

  // 水平网格线 (3条)
  const ticks = [minV, (minV + maxV) / 2, maxV];
  const gridSvg = ticks.map(v => {
    const y = yOf(v);
    return `
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--chart-grid, rgba(255,255,255,0.06))" stroke-dasharray="3 3"/>
      <text x="${padL - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--chart-label, #64748B)" font-size="10">${v.toFixed(1)}</text>
    `;
  }).join('');

  // 目标参考线
  let goalSvg = '';
  if (goalValue !== null && !isNaN(Number(goalValue))) {
    const gy = yOf(Number(goalValue));
    goalSvg = `
      <line x1="${padL}" y1="${gy.toFixed(1)}" x2="${W - padR}" y2="${gy.toFixed(1)}" stroke="#FF6B35" stroke-width="1.4" stroke-dasharray="5 4"/>
      <text x="${W - padR}" y="${(gy - 5).toFixed(1)}" text-anchor="end" fill="#FF6B35" font-size="10" font-weight="600">${goalLabel || `目标 ${goalValue}${unit}`}</text>
    `;
  }

  // 数据点与稀疏X轴标签
  const step = Math.max(1, Math.ceil(coords.length / 5));
  const dotsSvg = coords.map((c, i) => {
    const showLabel = i === 0 || i === coords.length - 1 || i % step === 0;
    const isLast = i === coords.length - 1;
    return `
      <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${isLast ? 4.5 : 3}" fill="${isLast ? color : 'var(--bg-card, #0B0E14)'}" stroke="${color}" stroke-width="2"/>
      ${isLast ? `<text x="${c.x.toFixed(1)}" y="${(c.y - 9).toFixed(1)}" text-anchor="middle" fill="${color}" font-size="10" font-weight="700">${Number(c.value).toFixed(1)}${unit}</text>` : ''}
      ${showLabel ? `<text x="${c.x.toFixed(1)}" y="${H - 7}" text-anchor="middle" fill="var(--chart-label, #64748B)" font-size="9.5">${c.label}</text>` : ''}
    `;
  }).join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" class="svg-chart" preserveAspectRatio="none">
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${color}" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="${color}" stop-opacity="0.01"/>
        </linearGradient>
      </defs>
      ${gridSvg}
      ${goalSvg}
      ${areaPath ? `<path d="${areaPath}" fill="url(#${gradId})"/>` : ''}
      ${coords.length > 1 ? `<path d="${linePath}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
      ${dotsSvg}
    </svg>
  `;
}

export function renderBarChartSVG({ bars = [], color = '#00E59B', height = 140, unit = '' }) {
  if (!bars.length) {
    return `<div class="chart-empty">完成训练后这里将展示每周容量与次数</div>`;
  }
  const W = 340;
  const H = height;
  const padL = 10;
  const padR = 10;
  const padT = 20;
  const padB = 24;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const maxV = Math.max(1, ...bars.map(b => Number(b.value) || 0));
  const slotW = innerW / bars.length;
  const barW = Math.min(28, slotW * 0.62);

  const svgBars = bars.map((b, i) => {
    const v = Number(b.value) || 0;
    const bh = Math.max(v > 0 ? 4 : 1, (v / maxV) * innerH);
    const x = padL + i * slotW + (slotW - barW) / 2;
    const y = padT + innerH - bh;
    const fill = v > 0 ? (b.color || color) : 'var(--chart-empty-bar, rgba(255,255,255,0.08))';
    return `
      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="5" fill="${fill}"/>
      ${v > 0 ? `<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle" fill="var(--text-muted, #CBD5E1)" font-size="9.5">${v}${unit}</text>` : ''}
      <text x="${(x + barW / 2).toFixed(1)}" y="${H - 7}" text-anchor="middle" fill="var(--chart-label, #64748B)" font-size="9.5">${b.label}</text>
    `;
  }).join('');

  return `<svg viewBox="0 0 ${W} ${H}" class="svg-chart">${svgBars}</svg>`;
}
