(function () {
  'use strict';

  // --- Utilities -----------------------------------------------------------
  function formatNumber(num) {
    return num.toLocaleString(undefined, { maximumFractionDigits: 0 });
  }

  function formatPercent(value, digits) {
    return (value * 100).toFixed(digits == null ? 1 : digits) + '%';
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function seedRandom(seed) {
    // Mulberry32 PRNG
    let t = seed >>> 0;
    return function () {
      t += 0x6D2B79F5;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  // --- Sample data generation ---------------------------------------------
  function generateSampleData(days) {
    const rng = seedRandom(1337 + days);

    // Visits trend
    const dailyVisits = Array.from({ length: days }, (_, i) => {
      const base = 1000 + i * 10;
      const seasonal = 100 * Math.sin((i / 7) * Math.PI * 2);
      const noise = (rng() - 0.5) * 120;
      return Math.max(200, Math.round(base + seasonal + noise));
    });

    const totalVisits = dailyVisits.reduce((a, b) => a + b, 0);

    // Funnel rates
    const signupRate = clamp(0.22 + (rng() - 0.5) * 0.04, 0.15, 0.28);
    const onboardRate = clamp(0.70 + (rng() - 0.5) * 0.10, 0.50, 0.85);
    const activateRate = clamp(0.65 + (rng() - 0.5) * 0.12, 0.40, 0.85);
    const retainW4Rate = clamp(0.38 + (rng() - 0.5) * 0.10, 0.20, 0.55);

    const signups = Math.round(totalVisits * signupRate);
    const onboarded = Math.round(signups * onboardRate);
    const activated = Math.round(onboarded * activateRate);
    const retainedW4 = Math.round(activated * retainW4Rate);

    // Cohorts: 12 weeks
    const cohorts = [];
    const weeks = 12;
    for (let c = 0; c < 8; c++) {
      const cohortSize = Math.round(300 + rng() * 900);
      const row = { label: `W${c + 1}`, size: cohortSize, rates: [] };
      let decay = clamp(0.55 + (rng() - 0.5) * 0.1, 0.45, 0.65);
      for (let w = 0; w < weeks; w++) {
        const rate = w === 0 ? 1 : Math.pow(decay, w) * clamp(0.96 + (rng() - 0.5) * 0.08, 0.85, 1.05);
        row.rates.push(clamp(rate, 0, 1));
      }
      cohorts.push(row);
    }

    // Retention curve: average across cohorts
    const avgRetention = Array.from({ length: weeks }, (_, w) => {
      const mean = cohorts.reduce((acc, row) => acc + row.rates[w], 0) / cohorts.length;
      return clamp(mean + (rng() - 0.5) * 0.03, 0, 1);
    });

    // MAU estimate from activated users proportion
    const mau = Math.round(activated * (0.6 + rng() * 0.3));

    return {
      dailyVisits,
      funnel: {
        steps: [
          { label: 'Visited', value: totalVisits, rate: 1 },
          { label: 'Signed Up', value: signups, rate: signupRate },
          { label: 'Onboarded', value: onboarded, rate: onboardRate },
          { label: 'Activated', value: activated, rate: activateRate },
          { label: 'Retained (W4)', value: retainedW4, rate: retainW4Rate }
        ],
        overallConversion: retainedW4 / totalVisits
      },
      cohorts,
      retention: avgRetention,
      northStar: {
        label: 'Activated Users',
        value: activated,
        delta: clamp((rng() - 0.5) * 0.12, -0.25, 0.25),
        trend: Array.from({ length: Math.min(days, 30) }, () => 0.8 + (rng() - 0.5) * 0.3)
      },
      mau
    };
  }

  // --- Rendering helpers ---------------------------------------------------
  function renderSparkline(svg, data) {
    const width = 300;
    const height = 60;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const min = Math.min.apply(null, data);
    const max = Math.max.apply(null, data);
    const scaleX = (i) => (i / (data.length - 1)) * (width - 8) + 4;
    const scaleY = (v) => {
      if (max === min) return height / 2;
      return height - 6 - ((v - min) / (max - min)) * (height - 12);
    };

    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    let d = '';
    data.forEach((v, i) => {
      const x = scaleX(i);
      const y = scaleY(v);
      d += (i === 0 ? 'M' : ' L') + x + ' ' + y;
    });
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', '#2563eb');
    path.setAttribute('stroke-width', '2');
    svg.appendChild(path);

    // Area fill
    const area = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    let da = 'M' + scaleX(0) + ' ' + height;
    data.forEach((v, i) => {
      da += ' L' + scaleX(i) + ' ' + scaleY(v);
    });
    da += ' L' + scaleX(data.length - 1) + ' ' + height + ' Z';
    area.setAttribute('d', da);
    area.setAttribute('fill', '#60a5fa33');
    svg.insertBefore(area, path);
  }

  function renderFunnel(container, steps) {
    container.innerHTML = '';

    const maxValue = Math.max.apply(null, steps.map(s => s.value));

    steps.forEach(function (step) {
      const row = document.createElement('div');
      row.className = 'ns-funnel-step';

      const label = document.createElement('div');
      label.className = 'ns-funnel-label';
      label.textContent = step.label;

      const value = document.createElement('div');
      value.className = 'ns-funnel-value';
      value.textContent = formatNumber(step.value);

      const rate = document.createElement('div');
      rate.className = 'ns-funnel-rate ns-muted';
      rate.textContent = step.label === 'Visited' ? '' : formatPercent(step.value / maxValue, 1);

      const bar = document.createElement('div');
      bar.className = 'ns-funnel-bar';
      bar.style.width = (Math.max(8, (step.value / maxValue) * 100)) + '%';

      row.appendChild(label);
      row.appendChild(value);
      row.appendChild(rate);
      row.appendChild(bar);

      container.appendChild(row);
    });
  }

  function renderCohortTable(container, cohorts) {
    container.innerHTML = '';

    const table = document.createElement('table');
    table.className = 'ns-cohort-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');

    const th0 = document.createElement('th');
    th0.textContent = 'Cohort';
    headRow.appendChild(th0);

    for (let w = 0; w < cohorts[0].rates.length; w++) {
      const th = document.createElement('th');
      th.textContent = 'W' + w;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);

    const tbody = document.createElement('tbody');

    cohorts.forEach(function (row) {
      const tr = document.createElement('tr');

      const label = document.createElement('td');
      label.className = 'ns-cohort-label';
      label.textContent = row.label + ' (' + formatNumber(row.size) + ')';
      tr.appendChild(label);

      tbody.appendChild(tr);
      row.rates.forEach(function (rate, w) {
        const td = document.createElement('td');
        td.className = 'ns-cohort-cell';
        td.textContent = formatPercent(rate, 0);

        const hue = 210; // blue scale
        const light = 96 - Math.round(rate * 56);
        const sat = 80;
        td.style.background = 'hsl(' + hue + ', ' + sat + '%, ' + light + '%)';

        tr.appendChild(td);
      });
    });

    table.appendChild(thead);
    table.appendChild(tbody);
    container.appendChild(table);
  }

  function renderRetentionLine(svg, values) {
    const width = 720;
    const height = 280;
    const padding = { left: 36, right: 8, top: 8, bottom: 28 };

    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const innerWidth = width - padding.left - padding.right;
    const innerHeight = height - padding.top - padding.bottom;

    const maxX = values.length - 1;
    const minY = 0;
    const maxY = Math.max.apply(null, values);

    const scaleX = (i) => padding.left + (i / maxX) * innerWidth;
    const scaleY = (v) => padding.top + innerHeight - ((v - minY) / (maxY - minY)) * innerHeight;

    // Axes
    const axis = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    axis.setAttribute('d', 'M' + padding.left + ' ' + (padding.top + innerHeight) + ' H ' + (padding.left + innerWidth));
    axis.setAttribute('stroke', '#e5e7eb');
    axis.setAttribute('fill', 'none');
    svg.appendChild(axis);

    // Ticks
    for (let i = 0; i <= maxX; i++) {
      const x = scaleX(i);
      const tick = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      tick.setAttribute('d', 'M' + x + ' ' + (padding.top + innerHeight) + ' v 4');
      tick.setAttribute('stroke', '#e5e7eb');
      svg.appendChild(tick);

      const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      label.setAttribute('x', x);
      label.setAttribute('y', height - 8);
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('font-size', '10');
      label.setAttribute('fill', '#6b7280');
      label.textContent = 'W' + i;
      svg.appendChild(label);
    }

    // Area
    const area = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    let da = 'M' + scaleX(0) + ' ' + (padding.top + innerHeight);
    values.forEach((v, i) => { da += ' L' + scaleX(i) + ' ' + scaleY(v); });
    da += ' L' + scaleX(maxX) + ' ' + (padding.top + innerHeight) + ' Z';
    area.setAttribute('d', da);
    area.setAttribute('fill', '#86efac55');
    svg.appendChild(area);

    // Line
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    let d = '';
    values.forEach((v, i) => { d += (i === 0 ? 'M' : ' L') + scaleX(i) + ' ' + scaleY(v); });
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', '#16a34a');
    path.setAttribute('stroke-width', '2');
    svg.appendChild(path);
  }

  // --- Orchestration -------------------------------------------------------
  function update(periodDays) {
    const data = generateSampleData(periodDays);

    // North Star metric
    document.getElementById('ns-metric-value').textContent = formatNumber(data.northStar.value);
    const deltaEl = document.getElementById('ns-metric-delta');
    const deltaPct = data.northStar.delta;
    deltaEl.textContent = (deltaPct >= 0 ? '+' : '') + (deltaPct * 100).toFixed(1) + '%';
    deltaEl.style.color = deltaPct >= 0 ? '#059669' : '#dc2626';

    renderSparkline(document.getElementById('ns-sparkline'), data.northStar.trend);

    // KPIs
    document.getElementById('kpi-conversion').textContent = formatPercent(data.funnel.overallConversion, 1);
    document.getElementById('kpi-retention').textContent = formatPercent(data.retention[Math.min(4, data.retention.length - 1)], 1);
    document.getElementById('kpi-mau').textContent = formatNumber(data.mau);

    // Funnel
    renderFunnel(document.getElementById('funnel-chart'), data.funnel.steps);

    // Cohorts
    renderCohortTable(document.getElementById('cohort-table-container'), data.cohorts);

    // Retention curve
    renderRetentionLine(document.getElementById('retention-chart'), data.retention);
  }

  function init() {
    const select = document.getElementById('period-select');
    const initial = parseInt(select.value, 10) || 28;
    update(initial);

    select.addEventListener('change', function () {
      update(parseInt(select.value, 10));
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();