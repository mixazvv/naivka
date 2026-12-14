'use strict';
// Движение интерфейса: бегунок меню, появление разделов, волна от щелчка, реакция на смену состояния.
// Только оформление: не трогает настройки, ядро и сеть. Уважает «Эффекты» и системное «уменьшить движение».
(() => {
  const root = document.documentElement;
  const level = () => root.dataset.effects || 'balanced';
  const calm = () => level() === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rich = () => !calm() && (level() === 'balanced' || level() === 'full');

  // Бегунок меню: копирует фон текущего пункта текущей темы и переезжает к новому пункту.
  function glider() {
    const rail = document.getElementById('rail');
    if (!rail) return;
    const g = document.createElement('i');
    g.className = 'nav-glider';
    g.setAttribute('aria-hidden', 'true');
    rail.prepend(g);
    let style = '', last = null;
    const sync = (restyle) => {
      const a = rail.querySelector('.nav-item[aria-current="page"]:not([hidden])');
      if (!a || root.dataset.nav === 'wheel' || !a.offsetHeight) { rail.classList.remove('glide', 'glide-on'); last = null; return; }
      if (restyle || !style) {
        rail.classList.add('glide');
        rail.classList.remove('glide-on');
        const cs = getComputedStyle(a);
        style = [cs.backgroundColor, cs.backgroundImage, cs.boxShadow, cs.borderRadius, cs.clipPath].join('|');
        Object.assign(g.style, { backgroundColor: cs.backgroundColor, backgroundImage: cs.backgroundImage, boxShadow: cs.boxShadow,
          borderRadius: cs.borderRadius, clipPath: cs.clipPath });
      }
      const move = last !== null && !calm();
      if (!move) g.style.transition = 'none';
      g.style.width = a.offsetWidth + 'px';
      g.style.height = a.offsetHeight + 'px';
      g.style.transform = `translate(${a.offsetLeft}px, ${a.offsetTop}px)`;
      if (!move) { g.offsetWidth; g.style.transition = ''; }
      last = a;
      rail.classList.add('glide', 'glide-on');
    };
    new MutationObserver(() => sync(false)).observe(rail, { subtree: true, attributes: true, attributeFilter: ['aria-current', 'hidden'] });
    new MutationObserver(() => requestAnimationFrame(() => sync(true))).observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-skin', 'data-atlas', 'data-pereval', 'data-custom', 'data-nav', 'style', 'class'] });
    new ResizeObserver(() => sync(true)).observe(rail);
    requestAnimationFrame(() => sync(true));
  }

  // Раздел открылся: блоки поднимаются по очереди, строки списков въезжают слева.
  function enter(view) {
    if (calm() || !view) return;
    const kids = [...view.children].filter(e => e.offsetParent !== null).slice(0, 14);
    kids.forEach((e, i) => { e.style.setProperty('--i', i); e.classList.add('fx-enter'); });
    requestAnimationFrame(() => rows(view));
    setTimeout(() => view.querySelectorAll('.fx-enter, .fx-enter-row').forEach(e => e.classList.remove('fx-enter', 'fx-enter-row')), 1600);
  }
  function rows(scope) {
    if (!rich()) return;
    const list = scope.querySelectorAll('.scard, .rules-table tr, .fact, .tile');
    [...list].slice(0, 16).forEach((e, i) => { e.style.setProperty('--i', i); e.classList.add('fx-enter-row'); });
  }
  function sections() {
    const body = document.getElementById('drawerBody');
    if (body) new MutationObserver(m => m.forEach(r => r.addedNodes.forEach(n => n.nodeType === 1 && n.classList.contains('view') && enter(n)))).observe(body, { childList: true });
    const main = document.getElementById('main');
    if (main) new MutationObserver(m => m.forEach(r => r.addedNodes.forEach(n => n.nodeType === 1 && n.classList.contains('stage-inner') && enter(n)))).observe(main, { childList: true });
  }

  // Волна от точки щелчка по кнопке.
  function ripple(e) {
    if (calm() || e.button !== 0) return;
    const b = e.target.closest('.btn, .nav-item, .feedback');
    if (!b || b.disabled || b.closest('.home-launch')) return;
    const r = b.getBoundingClientRect(), s = Math.hypot(r.width, r.height) * 2;
    const cs = getComputedStyle(b);
    if (cs.position === 'static') b.classList.add('fx-host');
    else if (cs.overflow === 'visible') b.style.overflow = 'hidden';
    const dot = document.createElement('span');
    dot.className = 'fx-ripple';
    dot.style.cssText = `left:${e.clientX - r.left}px;top:${e.clientY - r.top}px;--r:${s}px`;
    b.append(dot);
    setTimeout(() => dot.remove(), 650);
  }

  // Подсветка под курсором (только «Полный»).
  let spotAt = 0;
  function spot(e) {
    if (level() !== 'full' || calm()) return;
    const now = performance.now();
    if (now - spotAt < 16) return;
    spotAt = now;
    const c = e.target.closest?.('.card, .set-card, .tile, .scard, .lanes-stage, .live-col');
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty('--mx', e.clientX - r.left + 'px');
    c.style.setProperty('--my', e.clientY - r.top + 'px');
  }

  // Смена состояния: подключились — волна от кнопки и вспышка шапки; ошибка — шапка вздрагивает.
  function states() {
    let was = document.body.dataset.state;
    new MutationObserver(() => {
      const now = document.body.dataset.state;
      if (now === was) return;
      const prev = was;
      was = now;
      if (calm()) return;
      const head = document.querySelector('.home-calm .stage-head');
      const again = (cls) => { if (!head) return; head.classList.remove(cls); head.offsetWidth; head.classList.add(cls); setTimeout(() => head.classList.remove(cls), 1000); };
      if (now === 'on' && prev !== 'on') {
        again('fx-flash');
        if (rich() && !document.getElementById('drawer')?.classList.contains('open')) {
          const from = document.querySelector('.home-led') || document.getElementById('homeConnect');
          const r = from?.getBoundingClientRect();
          if (r && r.width) {
            const w = document.createElement('i');
            w.className = 'fx-wave';
            w.style.left = r.left + r.width / 2 + 'px';
            w.style.top = r.top + r.height / 2 + 'px';
            document.body.append(w);
            setTimeout(() => w.remove(), 1200);
          }
        }
      } else if ((now === 'err' || now === 'blocked') && prev !== now) again('fx-shake');
    }).observe(document.body, { attributes: true, attributeFilter: ['data-state'] });
  }

  // Числа скорости и времени на главной слегка «перещёлкиваются» при смене.
  function ticks() {
    const seen = new WeakMap();
    new MutationObserver(m => {
      if (!rich()) return;
      m.forEach(r => {
        const el = r.target.nodeType === 3 ? r.target.parentElement : r.target;
        const part = el?.closest?.('#homeMetrics .metric-part, #statusTitle');
        if (!part || seen.get(part) === part.textContent) return;
        seen.set(part, part.textContent);
        part.classList.remove('fx-tick'); part.offsetWidth; part.classList.add('fx-tick');
      });
    }).observe(document.getElementById('main') || document.body, { subtree: true, childList: true, characterData: true });
  }

  function start() {
    glider();
    sections();
    states();
    ticks();
    document.addEventListener('pointerdown', ripple, { passive: true });
    document.addEventListener('pointermove', spot, { passive: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
