'use strict';
// «Свой сервер»: живое состояние каждого VPS — отвечает ли, что на нём стоит,
// как нагружен, сколько друзей — и короткие действия «добавить» рядом.
// Только уже собранные данные: пинги серверов, последний SSH-отчёт, список друзей.
window.OwnStatus = (() => {
  const busy = new Set();
  const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const serversOf = o => (S.servers || []).filter(sv => same(sv.host, o.host));
  const panelsOf = o => (S.panels || []).filter(p => same(p.host, o.host));
  const ago = sec => {
    if (!Number.isFinite(sec)) return '';
    const m = Math.max(0, Math.round((Date.now() / 1000 - sec) / 60));
    return m < 1 ? 'только что' : m < 60 ? m + ' мин назад' : m < 1440 ? Math.round(m / 60) + ' ч назад' : Math.round(m / 1440) + ' д назад';
  };
  const pct = (m, k) => m && m[k + '_total'] > 0 && Number.isFinite(m[k + '_used']) ? Math.round(100 * m[k + '_used'] / m[k + '_total']) : null;
  const check = (r, id) => (r && r.checks || []).find(c => c.id === id);

  // Состояние по пингам протоколов: хоть один ответил — сервер жив.
  function health(o) {
    const list = serversOf(o).map(sv => ({ sv, d: delayFor(sv.id), hist: (STATS && STATS.delays && STATS.delays[sv.id]) || [] }));
    const live = list.filter(x => x.d && !x.d.pending && x.d.ms && !x.d.error);
    const dead = list.filter(x => x.d && !x.d.pending && (x.d.error || !x.d.ms));
    const pending = list.some(x => x.d && x.d.pending);
    const cur = typeof currentServer === 'function' ? currentServer() : null;
    const inUse = !!(ST && ST.running && cur && list.some(x => x.sv.id === cur.id));
    const report = (VPS_HISTORY.get(o.id) || []).at(-1);
    let state = 'unknown', word = 'Не проверен';
    if (pending) { state = 'pending'; word = 'Проверяю'; }
    else if (live.length) { state = live.length === list.length ? 'ok' : 'part'; word = live.length === list.length ? 'Работает' : 'Работает частично'; }
    else if (dead.length) { state = 'down'; word = 'Не отвечает'; }
    else if (report) { state = 'ssh'; word = 'SSH доступен'; }
    const best = live.sort((a, b) => a.d.ms - b.d.ms)[0];
    const hist = (best || list.find(x => x.hist.length) || {}).hist || [];
    return { list, live, dead, inUse, state, word, best, hist, report };
  }

  function gauge(label, n, title) {
    const v = Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : null;
    const el = h('div', { class: 'os-gauge', 'data-level': v === null ? 'none' : v >= 90 ? 'bad' : v >= 70 ? 'mid' : 'good', title },
      h('span', { class: 'os-gauge-k' }, label),
      h('span', { class: 'os-gauge-bar' }, h('i')),
      h('b', null, v === null ? '—' : v + '%'));
    el.querySelector('i').style.setProperty('--v', (v || 0) / 100);
    return el;
  }

  async function report(o, creds) {
    if (busy.has(o.id)) return;
    busy.add(o.id); paint(true);
    try {
      const r = await api('/api/vps/report', { host: o.id, ...(creds || {}) });
      if (r.needAuth) { busy.delete(o.id); paint(true); return sshAuthDialog(o, c => report(o, c)); }
      vpsRemember(o.id, r); globalThis.VPSCenter?.observe(o, r);
    } catch (e) {
      globalThis.VPSCenter?.observe(o, null);
      if (creds) { busy.delete(o.id); paint(true); throw e; }
      toast(e.message, true);
    } finally { busy.delete(o.id); paint(true); }
  }
  async function ping(o) {
    for (const sv of serversOf(o)) await testServers(sv.id);
    paint(true);
  }

  function card(o) {
    const H = health(o), r = H.report, m = r && r.metrics, fr = FRIENDS[o.id];
    const sing = check(r, 'service_sing-box'), warn = (r && r.checks || []).filter(c => c.level === 'warning').length;
    const head = h('div', { class: 'os-head' },
      h('span', { class: 'os-led', 'data-state': H.state, 'aria-hidden': 'true' }),
      h('div', { class: 'os-word' }, h('b', null, H.word),
        h('small', null, [H.inUse ? 'вы подключены через него' : '',
          H.best ? H.best.d.ms + ' мс · ' + protoName(H.best.sv) : '',
          H.list.length ? H.live.length + ' из ' + H.list.length + ' протоколов' : 'протоколов в списке нет'].filter(Boolean).join(' · '))),
      H.hist.length > 1 ? h('div', { class: 'os-spark', title: 'Задержка за сеанс' }, spark(H.hist.slice(-30), 120, 28)) : null,
      h('button', { class: 'btn small', disabled: !H.list.length || H.state === 'pending', onclick: () => ping(o), title: 'Проверить, отвечают ли протоколы' }, 'Пинг'));

    const chips = h('div', { class: 'os-chips', role: 'list', 'aria-label': 'Установлено на сервере' },
      H.list.map(({ sv, d }) => h('button', {
        class: 'os-chip', role: 'listitem', 'data-q': !d || d.pending ? 'none' : d.error || !d.ms ? 'bad' : d.ms < 300 ? 'good' : 'mid',
        title: (sv.name || '') + (d && d.ms ? ' · ' + d.ms + ' мс' : d && d.error ? ' · ' + d.error : ''), onclick: () => { go('servers'); requestAnimationFrame(() => document.querySelector(`.scard[data-id="${CSS.escape(sv.id)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })); }
      }, h('i', { 'aria-hidden': 'true' }), protoName(sv), d && d.ms ? h('small', null, d.ms) : null)),
      panelsOf(o).map(p => h('button', { class: 'os-chip panel', role: 'listitem', onclick: () => openPanel(p), title: 'Открыть панель' },
        h('i', { 'aria-hidden': 'true' }), PANEL_TITLE[p.type] || p.type)),
      sing ? h('span', { class: 'os-chip svc', role: 'listitem', 'data-q': sing.value === 'active' ? 'good' : sing.value === 'failed' ? 'bad' : 'mid',
        title: 'Служба sing-box на сервере' }, h('i', { 'aria-hidden': 'true' }), 'sing-box: ' + (VPS_VALUES[sing.value] || sing.value || '?').toLowerCase()) : null,
      h('button', { class: 'os-chip add', role: 'listitem', disabled: !(ST && ST.install), title: 'Поставить ещё протоколы или панель на этот сервер',
        onclick: () => installServerDialog({ host: o.host, port: o.sshPort || 22, user: o.sshUser || 'root', name: o.name || '' }) }, '+ протокол'));

    const load = h('div', { class: 'os-load' },
      m ? [gauge('CPU', m.cpu_usage, 'Загрузка процессора'), gauge('RAM', pct(m, 'memory'), 'Оперативная память'), gauge('Диск', pct(m, 'disk'), 'Корневой диск')]
        : h('div', { class: 'os-empty' }, 'Нагрузка VPS не замерялась'),
      h('div', { class: 'os-facts' },
        m && Number.isFinite(m.uptime) ? h('span', { title: 'Время работы ОС' }, 'аптайм ' + (m.uptime >= 86400 ? Math.floor(m.uptime / 86400) + ' д ' : '') + Math.floor(m.uptime % 86400 / 3600) + ' ч') : null,
        r ? h('span', { 'data-q': warn ? 'bad' : 'good', title: 'Предупреждения аудита' }, warn ? 'предупреждений: ' + warn : 'аудит без замечаний') : null,
        r ? h('span', { title: new Date(r.checkedAt * 1000).toLocaleString('ru-RU') }, ago(r.checkedAt)) : null),
      h('div', { class: 'os-act' },
        h('button', { class: 'btn small', disabled: busy.has(o.id), onclick: () => report(o) }, busy.has(o.id) ? 'Замер…' : r ? 'Обновить' : 'Замерить'),
        r ? h('button', { class: 'btn small', onclick: () => vpsDialog(o) }, 'Подробно') : null));

    const list = fr && fr.list;
    const people = h('div', { class: 'os-people' },
      h('span', { class: 'os-people-n' }, list ? String(list.length) : '—'),
      h('span', null, list ? [
        list.filter(f => !f.paused && !f.expired).length + ' активно',
        list.filter(f => f.paused).length ? list.filter(f => f.paused).length + ' на паузе' : '',
        list.filter(f => f.expired).length ? list.filter(f => f.expired).length + ' истекло' : ''].filter(Boolean).join(' · ') : 'доступы не загружены'),
      h('button', { class: 'btn small', disabled: fr && fr.busy, onclick: () => list ? inviteDialog(o) : friendsCall(o, { action: 'list' }) }, list ? '+ доступ' : 'Показать'));

    return h('div', { class: 'os-body' }, head, chips, h('div', { class: 'os-grid' }, load, people));
  }

  function summary() {
    const hosts = S.ownHosts || [];
    if (!hosts.length) return null;
    const all = hosts.map(health);
    const pl = (n, a, b, c) => { const m = Math.abs(n) % 100, d = m % 10; return m > 10 && m < 20 ? c : d === 1 ? a : d > 1 && d < 5 ? b : c; };
    const tile = (n, label, q) => h('div', { class: 'os-tile', 'data-q': q || '' }, h('b', null, n), h('span', null, label));
    const friends = hosts.reduce((a, o) => a + ((FRIENDS[o.id] && FRIENDS[o.id].list) ? FRIENDS[o.id].list.length : 0), 0);
    const protos = all.reduce((a, x) => a + x.list.length, 0);
    const ok = all.filter(x => x.live.length).length, down = all.filter(x => x.state === 'down').length;
    return h('div', { class: 'os-summary' },
      tile(ok + '/' + hosts.length, 'отвечают', down ? 'bad' : ok ? 'good' : ''),
      tile(protos, pl(protos, 'протокол', 'протокола', 'протоколов')),
      tile((S.panels || []).length, pl((S.panels || []).length, 'панель', 'панели', 'панелей')),
      tile(friends || '—', friends ? pl(friends, 'доступ', 'доступа', 'доступов') : 'доступы'));
  }

  const sig = o => {
    const H = health(o), r = H.report, fr = FRIENDS[o.id];
    return JSON.stringify([o, H.state, H.list.map(x => [x.sv.id, x.d && x.d.ms, x.d && x.d.error, x.d && x.d.pending]), H.inUse, H.hist.length,
      r && r.checkedAt, (S.panels || []).length, fr && fr.list && fr.list.length, fr && fr.busy, busy.has(o.id), ST && ST.install,
      r ? Math.floor((Date.now() / 1000 - r.checkedAt) / 60) : 0]);
  };
  function paint(force) {
    for (const el of document.querySelectorAll('.own-status[data-host]')) {
      const o = (S.ownHosts || []).find(x => x.id === el.dataset.host);
      if (!o) continue;
      const k = sig(o);
      if (!force && el.dataset.sig === k) continue;
      el.dataset.sig = k; el.replaceChildren(card(o));
    }
    const box = document.getElementById('ownSummary');
    if (box) {
      const k = JSON.stringify((S.ownHosts || []).map(sig)) + (S.panels || []).length;
      if (force || box.dataset.sig !== k) { box.dataset.sig = k; box.replaceChildren(...[summary()].filter(Boolean)); }
    }
    const hero = document.querySelector('.own-hero');
    if (hero) hero.classList.toggle('has-hosts', !!(S.ownHosts || []).length);
  }
  setInterval(() => { if (document.querySelector('.own-status, #ownSummary') && !document.hidden) paint(); }, 1200);
  new MutationObserver(() => { if (document.querySelector('.own-status:not([data-sig]), #ownSummary:not([data-sig])')) paint(); })
    .observe(document.getElementById('main') || document.body, { childList: true, subtree: true });
  return { paint, health };
})();
