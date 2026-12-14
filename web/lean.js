'use strict';
// Меньше слов: стартовый экран с одной кнопкой, подписи-значки с всплывающими названиями,
// пояснения разделов — за значком «i». Только оформление: действия остаются прежними.
(() => {
  const root = document.documentElement;
  const labels = () => (typeof S !== 'undefined' && S?.experience?.labels) === 'full' ? 'full' : 'minimal';
  const syncLabels = () => { if (root.dataset.labels !== labels()) root.dataset.labels = labels(); };

  // ---------- Стартовый экран ----------
  // Пока VPN не включён, главная — это большая кнопка по центру и выбор сервера под ней.
  function launch() {
    const inner = document.querySelector('#main > .stage-inner');
    if (!inner) return;
    const state = document.body.dataset.state;
    const on = !['off', 'wait', 'err'].includes(state) || !inner.classList.contains('home-compact');
    inner.classList.toggle('home-launch', !on);
    const b = document.getElementById('homeConnect');
    if (b && !on) dial(b.parentElement);
    if (b) {
      const text = b.textContent.trim();
      const kind = /добав/i.test(text) ? 'add' : 'power';
      if (b.dataset.kind !== kind) b.dataset.kind = kind;
      if (b.getAttribute('aria-label') !== text) b.setAttribute('aria-label', text);
      b.dataset.tip = text;
    }
  }

  // Шкала из 72 делений вокруг кнопки: каждое шестое длиннее, сверху метка-указатель.
  function dial(host) {
    if (!host || host.querySelector(':scope > .launch-dial')) return;
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'launch-dial'); svg.setAttribute('viewBox', '0 0 200 200'); svg.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2 - Math.PI / 2, major = i % 6 === 0, r1 = major ? 89 : 91, r2 = 97;
      const l = document.createElementNS(NS, 'line');
      l.setAttribute('x1', (100 + Math.cos(a) * r1).toFixed(2)); l.setAttribute('y1', (100 + Math.sin(a) * r1).toFixed(2));
      l.setAttribute('x2', (100 + Math.cos(a) * r2).toFixed(2)); l.setAttribute('y2', (100 + Math.sin(a) * r2).toFixed(2));
      if (major) l.setAttribute('class', 'major');
      l.style.setProperty('--i', i);
      svg.append(l);
    }
    const idx = document.createElementNS(NS, 'path');
    idx.setAttribute('class', 'dial-index'); idx.setAttribute('d', 'M100 0.5l4 6h-8z');
    svg.append(idx);
    host.prepend(svg);
  }

  // ---------- Всплывающие названия ----------
  let tip = null, tipFor = null;
  function showTip(el) {
    const text = el.dataset.tip || el.getAttribute('aria-label') || '';
    if (!text) return;
    tip ||= Object.assign(document.createElement('div'), { className: 'lean-tip', role: 'tooltip' });
    if (!tip.isConnected) document.body.append(tip);
    tip.textContent = text;
    const r = el.getBoundingClientRect(), side = !!el.closest('.sidebar');
    tip.style.left = (side ? r.right + 10 : r.left + r.width / 2) + 'px';
    tip.style.top = (side ? r.top + r.height / 2 : r.bottom + 8) + 'px';
    tip.style.translate = side ? '0 -50%' : '-50% 0';
    tipFor = el;
    requestAnimationFrame(() => tip.classList.add('show'));
  }
  function hideTip() { tipFor = null; tip?.classList.remove('show'); }
  const tipTargets = '.sidebar .nav-item, .sidebar .feedback, .sidebar .brand, #diagramExpand, .home-pulse > .btn, .stage-help, .home-compact-choice, .lean-info';
  function iconOnly(el) {
    if (root.dataset.labels !== 'minimal') return false;
    if (el.id === 'homeConnect') return !!el.closest('.home-launch');
    return !(el.matches('.sidebar *') && root.dataset.nav === 'wheel') && innerWidth > 0;
  }
  function names() {
    // Подписи, которые прячутся, становятся доступным именем кнопки.
    document.querySelectorAll('.sidebar .nav-item').forEach(b => {
      const name = b.querySelector('.nav-label')?.firstChild?.textContent?.trim();
      if (name && b.getAttribute('aria-label') !== name) b.setAttribute('aria-label', name);
      if (name) b.dataset.tip = name;
    });
    document.querySelectorAll('.sidebar .feedback, .sidebar .brand').forEach(b => { const t = b.querySelector('span')?.textContent.trim(); if (t) { b.dataset.tip = t; b.setAttribute('aria-label', t); } });
    document.querySelectorAll('#diagramExpand, .home-pulse > .btn, .stage-help, .home-compact-choice').forEach(b => {
      const t = b.id === 'homeMetrics' ? 'Скорость и сеанс' : b.textContent.trim();
      if (t) { b.dataset.tip = t; if (b.id !== 'homeMetrics' && b.getAttribute('aria-label') !== t) b.setAttribute('aria-label', t); }
    });
    const sum = document.querySelector('.home-parameters > summary');
    if (sum && root.dataset.labels === 'minimal' && sum.textContent.startsWith('Параметры подключения: ')) {
      sum.dataset.tip = 'Параметры подключения';
      sum.textContent = sum.textContent.slice('Параметры подключения: '.length);
    }
  }

  // ---------- Пояснения за «i» ----------
  const HEAD = 'h1, h2, h3, .title-row, .card-head, summary';
  function hints(scope) {
    if (!scope) return;
    scope.querySelectorAll(':is(p.hint, p.sub, div.sub, div.hint):not([data-lean])').forEach(p => {
        if (!p.closest('.view') || p.closest('.notice, .dialog, dialog, .warn, .err-text, .toast, [role="status"], [aria-live]') || p.matches('.set-empty, [id]') || p.parentElement?.matches('.settings-item-body, .settings-item') || p.classList.contains('warn') || !p.textContent.trim()) { p.dataset.lean = 'skip'; return; }
        p.dataset.lean = '1';
        // Ближайший заголовок перед пояснением в том же блоке.
        let head = p.previousElementSibling;
        while (head && !head.matches(HEAD) && !head.querySelector(':scope > :is(h1, h2, h3)')) head = head.previousElementSibling;
        // Нет заголовка рядом — берём заголовок ближайшей карточки.
        if (!head) { const card = p.parentElement?.closest('.card, .set-card, section, details'); head = card && card.querySelector(':scope > :is(h2, h3, .card-head, summary, .row > b, .title-row)'); if (!head || head.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_PRECEDING) return; }
        const target = head.matches('.title-row, .card-head') ? (head.querySelector('h1, h2, h3, b') || head) : head.querySelector(':scope > :is(h1, h2, h3)') || head;
        let info = target.querySelector(':scope > .lean-info');
        if (!info) {
          info = document.createElement('button');
          info.type = 'button'; info.className = 'lean-info'; info.textContent = 'i';
          info.setAttribute('aria-label', 'Пояснение'); info.dataset.tip = 'Пояснение';
          info.setAttribute('aria-expanded', 'false');
          info._hints = [];
          info.addEventListener('click', e => {
            e.preventDefault(); e.stopPropagation();
            const open = info.getAttribute('aria-expanded') !== 'true';
            info.setAttribute('aria-expanded', String(open));
            info._hints.forEach(h => h.classList.toggle('lean-show', open));
          });
          target.append(info);
        }
        info._hints.push(p);
        p.classList.add('lean-hint');
    });
  }

  let queued = 0;
  function refresh() {
    queued = 0;
    if (tipFor && (!tipFor.isConnected || !tipFor.getClientRects().length || !iconOnly(tipFor))) hideTip();
    syncLabels();
    launch();
    names();
    hints(document.getElementById('drawerBody'));
  }
  const soon = () => { if (!queued) queued = requestAnimationFrame(refresh); };

  function start() {
    syncLabels();
    new MutationObserver(() => { hideTip(); launch(); soon(); }).observe(document.body, { attributes: true, attributeFilter: ['data-state'] });
    const main = document.getElementById('main'), drawer = document.getElementById('drawerBody');
    if (main) new MutationObserver(soon).observe(main, { childList: true, subtree: true, characterData: true });
    if (drawer) new MutationObserver(soon).observe(drawer, { childList: true, subtree: true });
    document.addEventListener('pointerover', e => {
      const el = e.target.closest?.(tipTargets);
      if (!el || el === tipFor) return;
      if (!iconOnly(el) && !el.classList.contains('lean-info')) { hideTip(); return; }
      showTip(el);
    });
    document.addEventListener('pointerout', e => { if (tipFor && !tipFor.contains(e.relatedTarget)) hideTip(); });
    document.addEventListener('pointerdown', hideTip, true);
    addEventListener('blur', hideTip);
    refresh();
  }
  window.NaivkaLean = { refresh, launch };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
