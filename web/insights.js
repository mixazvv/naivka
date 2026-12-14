'use strict';
// Графика вместо слов: живой график скорости и кольцо «куда идёт трафик» на главной,
// сводка сеанса в пустой колонке «Сейчас», пинг выбранного сервера на стартовом экране,
// шкала качества у серверов, распределение и «нагрев» правил, точки состояния в меню.
// Только чтение данных, которые app.js уже получил: новых запросов и действий нет.
(() => {
  const root = document.documentElement;
  const NS = 'http://www.w3.org/2000/svg';
  // Данные app.js — глобальные let/function; CSP запрещает eval, поэтому обращаемся по имени явно.
  const G = {
    STATS: () => typeof STATS !== 'undefined' ? STATS : undefined,
    S: () => typeof S !== 'undefined' ? S : undefined,
    fmtBytes: () => typeof fmtBytes === 'function' ? fmtBytes : undefined,
    currentServer: () => typeof currentServer === 'function' ? currentServer : undefined,
    delayFor: () => typeof delayFor === 'function' ? delayFor : undefined,
    pingBars: () => typeof pingBars === 'function' ? pingBars : undefined,
    spark: () => typeof spark === 'function' ? spark : undefined,
    openDiag: () => typeof openDiag === 'function' ? openDiag : undefined,
  };
  const g = n => G[n]?.();
  const calm = () => root.dataset.effects === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cssVar = (name, el = document.body) => getComputedStyle(el).getPropertyValue(name).trim();
  const el = (tag, cls, attrs = {}) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  const svg = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  const bytes = n => (g('fmtBytes') || (x => Math.round(x) + ' Б'))(n || 0);
  const pct = (a, sum) => sum ? Math.round(a / sum * 100) : 0;
  const on = () => document.body.dataset.state === 'on';

  // Доли трафика по маршрутам за сеанс.
  function shares() {
    const t = g('STATS')?.totals || [];
    const parts = [
      { key: 'proxy', name: 'Через сервер', color: 'var(--chart-tunnel, var(--tunnel))', v: (t[0] || 0) + (t[1] || 0) },
      { key: 'direct', name: 'Напрямую', color: 'var(--chart-direct, var(--direct))', v: (t[2] || 0) + (t[3] || 0) },
      { key: 'zapret', name: 'zapret', color: 'var(--warn)', v: (t[4] || 0) + (t[5] || 0) },
      { key: 'tg', name: 'Telegram', color: 'var(--tg, var(--direct))', v: (t[6] || 0) + (t[7] || 0) },
    ];
    const sum = parts.reduce((a, p) => a + p.v, 0);
    return { parts: parts.filter(p => p.v > 0), sum };
  }

  // Кольцо-диаграмма: сегменты анимируются через stroke-dasharray.
  function donut(size, width, cls) {
    const r = (size - width) / 2, c = 2 * Math.PI * r;
    const box = svg('svg', { class: 'ins-donut ' + (cls || ''), viewBox: `0 0 ${size} ${size}`, width: size, height: size, 'aria-hidden': 'true' });
    box.append(svg('circle', { class: 'ins-donut-track', cx: size / 2, cy: size / 2, r, 'stroke-width': width, fill: 'none' }));
    const segs = [0, 1, 2, 3].map(() => { const s = svg('circle', { cx: size / 2, cy: size / 2, r, 'stroke-width': width, fill: 'none', transform: `rotate(-90 ${size / 2} ${size / 2})`, 'stroke-dasharray': `0 ${c}` }); box.append(s); return s; });
    box._set = (parts, sum) => {
      let at = 0;
      segs.forEach((s, i) => {
        const p = parts[i];
        const len = p && sum ? p.v / sum * c : 0, gap = parts.length > 1 && len > 3 ? 1.5 : 0;
        s.style.stroke = p ? p.color : 'transparent';
        s.setAttribute('stroke-dasharray', `${Math.max(0, len - gap)} ${c}`);
        s.setAttribute('stroke-dashoffset', String(-at));
        at += len;
      });
    };
    return box;
  }

  // ---------- Главная: живой график скорости в полосе метрик ----------
  let chart = null, chartData = null, chartShift = 0, chartRaf = 0, lastSampleT = 0;
  function homeChart() {
    const metrics = document.getElementById('homeMetrics');
    if (!metrics) return;
    if (!chart || !metrics.contains(chart)) {
      chart = el('canvas', 'ins-chart', { 'aria-hidden': 'true', width: 240, height: 56 });
      metrics.append(chart);
    }
    chart.hidden = !on();
    const samples = g('STATS')?.samples || [];
    if (!on() || samples.length < 2) return;
    const last = samples[samples.length - 1].t;
    if (last !== lastSampleT) { chartShift = lastSampleT ? 1 : 0; lastSampleT = last; }
    chartData = samples.slice(-41);
    if (!chartRaf) chartRaf = requestAnimationFrame(drawChart);
  }
  function drawChart(time) {
    chartRaf = 0;
    if (!chart || !chart.isConnected || chart.hidden || !chartData) return;
    const dpr = Math.min(2, devicePixelRatio || 1), W = chart.clientWidth || 120, H = chart.clientHeight || 28;
    if (chart.width !== Math.round(W * dpr)) { chart.width = Math.round(W * dpr); chart.height = Math.round(H * dpr); }
    const ctx = chart.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const n = chartData.length, step = W / (n - 2);
    const proxy = chartData.map(s => (s.pd || 0) + (s.pu || 0)), direct = chartData.map(s => (s.dd || 0) + (s.du || 0) + (s.zd || 0) + (s.zu || 0) + (s.td || 0) + (s.tu || 0));
    const max = Math.max(2048, ...proxy.map((v, i) => v + direct[i])) * 1.15;
    if (!calm() && chartShift > 0) { chartShift = Math.max(0, chartShift - 1 / 50); chartRaf = requestAnimationFrame(drawChart); } else chartShift = 0;
    const x = i => (i - 1 + chartShift) * step, y = v => H - 1 - v / max * (H - 3);
    const area = (top, base, color, alpha) => {
      ctx.beginPath();
      top.forEach((v, i) => { const X = x(i), Y = y(v + base[i]); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
      for (let i = n - 1; i >= 0; i--) ctx.lineTo(x(i), y(base[i]));
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, color); grad.addColorStop(1, 'transparent');
      ctx.globalAlpha = alpha; ctx.fillStyle = grad; ctx.fill();
      ctx.globalAlpha = 1; ctx.beginPath();
      top.forEach((v, i) => { const X = x(i), Y = y(v + base[i]); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
      ctx.strokeStyle = color; ctx.lineWidth = 1.4; ctx.stroke();
    };
    const tunnel = cssVar('--chart-tunnel') || cssVar('--tunnel'), dir = cssVar('--chart-direct') || cssVar('--direct');
    const zero = proxy.map(() => 0);
    area(direct, zero, dir, .35);
    area(proxy, direct, tunnel, .45);
    // Точка «сейчас» на правом краю.
    const lx = x(n - 1), ly = y(proxy[n - 1] + direct[n - 1]);
    ctx.fillStyle = tunnel; ctx.beginPath(); ctx.arc(Math.min(W - 3, lx), ly, 2.4, 0, Math.PI * 2); ctx.fill();
  }

  // Кольцо «куда идёт трафик» рядом с метриками.
  let ring = null;
  function homeRing() {
    const pulse = document.getElementById('homePulse');
    if (!pulse) return;
    if (!ring || !pulse.contains(ring)) {
      ring = el('button', 'btn ins-ring-btn', { type: 'button' });
      ring.append(donut(26, 5));
      ring.addEventListener('click', () => g('openDiag')?.('traffic'));
      const metrics = document.getElementById('homeMetrics');
      metrics ? metrics.after(ring) : pulse.prepend(ring);
    }
    const { parts, sum } = shares();
    ring.hidden = !on() || !sum;
    if (ring.hidden) return;
    ring.firstChild._set(parts, sum);
    const tip = parts.map(p => `${p.name} ${pct(p.v, sum)}%`).join(' · ') + ' · всего ' + bytes(sum);
    ring.dataset.tip = tip; ring.setAttribute('aria-label', 'Куда идёт трафик: ' + tip);
  }

  // ---------- «Сейчас» без трафика: сводка сеанса кольцом ----------
  function liveSummary() {
    const col = document.getElementById('liveCol');
    if (!col) return;
    let card = col.querySelector(':scope > .ins-session');
    const idle = col.classList.contains('live-idle');
    const { parts, sum } = shares();
    if (!on() || !sum) { card?.remove(); col.classList.remove('ins-has-session'); return; }
    if (!card) {
      card = el('div', 'ins-session');
      const ringBox = el('div', 'ins-session-ring');
      ringBox.append(donut(132, 14, 'big'), el('div', 'ins-session-total'));
      card.append(ringBox, el('ul', 'ins-legend'));
      col.classList.add('ins-has-session');
    }
    // Без строк трафика — в центре вместо надписи, со строками — внизу колонки.
    const empty = col.querySelector('.live-empty');
    if (idle && empty && card.nextElementSibling !== empty) empty.before(card);
    else if (!idle && col.lastElementChild !== card) col.append(card);
    card.classList.toggle('tight', !idle && card.clientHeight < 100);
    card.querySelector('.ins-donut')._set(parts, sum);
    const total = card.querySelector('.ins-session-total');
    const totalText = bytes(sum);
    if (total.dataset.v !== totalText) { total.dataset.v = totalText; total.replaceChildren(Object.assign(el('b'), { textContent: totalText }), Object.assign(el('small'), { textContent: 'за сеанс' })); }
    const legend = card.querySelector('.ins-legend'), sig = parts.map(p => p.key + pct(p.v, sum)).join();
    if (legend.dataset.sig !== sig) {
      legend.dataset.sig = sig;
      legend.replaceChildren(...parts.map(p => { const li = el('li'); const dot = el('i'); dot.style.background = p.color; li.append(dot, Object.assign(el('span'), { textContent: p.name }), Object.assign(el('b'), { textContent: pct(p.v, sum) + '%' })); return li; }));
    }
  }

  // ---------- Стартовый экран: пинг выбранного сервера ----------
  function launchPing() {
    const server = document.querySelector('.home-launch .home-server');
    document.querySelectorAll('.ins-launch').forEach(e => { if (!server || !server.contains(e)) e.remove(); });
    if (!server) return;
    const cs = g('currentServer')?.();
    const d = cs?.id ? g('delayFor')?.(cs.id) : null;
    const hist = cs?.id ? g('STATS')?.delays?.[cs.id] : null;
    let chip = server.querySelector('.ins-launch');
    if (!chip) { chip = el('div', 'ins-launch'); server.append(chip); }
    const sig = JSON.stringify([d?.ms, d?.error, hist?.length, hist?.[hist.length - 1]?.ms]);
    if (chip.dataset.sig === sig) return;
    chip.dataset.sig = sig;
    const kids = [];
    if (g('pingBars')) kids.push(g('pingBars')(d));
    kids.push(Object.assign(el('span', 'ins-launch-ms ' + (d?.error ? 'bad' : '')), { textContent: d?.ms ? d.ms + ' мс' : d?.error ? '×' : '—' }));
    if (hist?.length > 1 && g('spark')) kids.push(g('spark')(hist, 90, 22));
    chip.replaceChildren(...kids.filter(Boolean));
    chip.dataset.tip = d?.ms ? `Задержка ${d.ms} мс` + (hist?.length > 1 ? ' · за последний час' : '') : 'Сервер ещё не проверен';
    chip.hidden = !d && !(hist?.length > 1);
  }

  // ---------- Серверы: шкала качества по задержке ----------
  function serverGauges() {
    const list = document.getElementById('srvList');
    if (!list) return;
    const delayFor = g('delayFor');
    list.querySelectorAll('.scard[data-id]').forEach(card => {
      const id = card.dataset.id;
      if (!id || id === 'auto' || id === 'wl' || card.classList.contains('wide')) return;
      const d = delayFor?.(id);
      let gauge = card.querySelector(':scope > .ins-gauge');
      if (!gauge) { gauge = el('i', 'ins-gauge', { 'aria-hidden': 'true' }); card.append(gauge); }
      // 50 мс и меньше — полная шкала, 1000 мс — почти пустая; без ответа — красная точка.
      const q = !d || d.pending ? 0 : d.error || !d.ms ? .04 : Math.max(.06, Math.min(1, 1 - Math.log(d.ms / 50) / Math.log(20)));
      const cls = d?.pending ? 'pending' : !d ? '' : d.error || !d.ms ? 'bad' : d.ms < 300 ? 'good' : d.ms < 800 ? 'mid' : 'bad';
      gauge.style.setProperty('--q', q.toFixed(3));
      if (gauge.dataset.q !== cls) gauge.dataset.q = cls;
    });
  }

  // ---------- Правила: распределение по действиям и «нагрев» по срабатываниям ----------
  function rules() {
    const sum = document.getElementById('ruleSummary'), body = document.getElementById('ruleBody');
    if (!sum || !body) return;
    const list = g('S')?.rules || [];
    let bar = sum.parentElement.querySelector(':scope > .ins-dist');
    if (!list.length) { bar?.remove(); return; }
    if (!bar) { bar = el('div', 'ins-dist', { role: 'img' }); sum.after(bar); }
    const n = { proxy: 0, direct: 0, zapret: 0, block: 0 };
    list.forEach(r => { if (r.action in n) n[r.action]++; });
    const sig = JSON.stringify(n);
    if (bar.dataset.sig !== sig) {
      bar.dataset.sig = sig;
      const names = { proxy: 'через сервер', direct: 'напрямую', zapret: 'через zapret', block: 'блокируются' };
      bar.replaceChildren(...Object.entries(n).filter(([, v]) => v).map(([k, v]) => { const s = el('i', 'ins-dist-' + k); s.style.flexGrow = v; s.dataset.tip = `${v} ${names[k]}`; s.title = `${v} ${names[k]}`; return s; }));
      bar.setAttribute('aria-label', Object.entries(n).filter(([, v]) => v).map(([k, v]) => `${v} ${names[k]}`).join(', '));
    }
    // Нагрев: доля срабатываний правила от самого «горячего».
    const cells = [...body.querySelectorAll('td.hits')];
    const vals = cells.map(c => parseInt(c.textContent, 10) || 0), max = Math.max(1, ...vals);
    cells.forEach((c, i) => c.style.setProperty('--heat', (vals[i] / max).toFixed(3)));
  }

  // ---------- Меню: точки состояния у значков ----------
  function navDots() {
    const servers = document.querySelector('.nav-item[data-view="servers"]'), diag = document.querySelector('.nav-item[data-view="diag"]');
    const cs = g('currentServer')?.();
    const d = cs?.id ? g('delayFor')?.(cs.id) : null;
    const q = !d || d.pending ? '' : d.error || !d.ms ? 'bad' : d.ms < 300 ? 'good' : d.ms < 800 ? 'mid' : 'bad';
    if (servers && servers.dataset.q !== q) servers.dataset.q = q;
    const s = g('STATS')?.samples, last = s?.[s.length - 1];
    const speed = last ? (last.pd || 0) + (last.dd || 0) + (last.pu || 0) + (last.du || 0) : 0;
    const busy = on() && speed > 4096 ? 'busy' : '';
    if (diag && (diag.dataset.live || '') !== busy) { if (busy) diag.dataset.live = busy; else delete diag.dataset.live; }
  }

  function tick() {
    if (document.hidden || !g('S')) return;
    for (const f of [homeChart, homeRing, liveSummary, launchPing, serverGauges, rules, navDots]) { try { f(); } catch (e) { /* оформление не должно ломать приложение */ } }
  }
  let queued = 0;
  const soon = () => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; tick(); }); };
  function start() {
    setInterval(tick, 1000);
    const main = document.getElementById('main'), drawer = document.getElementById('drawerBody');
    // Пересборка главной или раздела — сразу дорисовать графику, без ожидания секунды.
    if (main) new MutationObserver(m => { if (m.some(r => [...r.addedNodes].some(n => n.nodeType === 1 && !n.classList?.contains('ins-launch')))) soon(); }).observe(main, { childList: true, subtree: true });
    if (drawer) new MutationObserver(soon).observe(drawer, { childList: true, subtree: true });
    new MutationObserver(soon).observe(document.body, { attributes: true, attributeFilter: ['data-state'] });
    soon();
  }
  window.NaivkaInsights = { refresh: tick };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
