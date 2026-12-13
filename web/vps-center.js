'use strict';
window.VPSCenter = (() => {
  const events = [], alerts = new Map();
  const hint = text => h('p', {class:'hint'}, text);
  const button = (text, onclick, primary=false) => h('button', {class:primary?'btn primary':'btn',type:'button',onclick}, text);
  const gib = n => Number.isFinite(n) ? (n/2**30).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ГиБ' : '—';
  const time = t => new Date(t).toLocaleString('ru-RU');
  function record(host, action) {
    events.unshift({at:Date.now(), host:host.name||host.host, action});
    if (events.length>80) events.pop();
  }
  function load(m) {
    const pct=k=>m[k+'_total']>0 && Number.isFinite(m[k+'_used']) ? 100*m[k+'_used']/m[k+'_total'] : null;
    return [['CPU',m.cpu_usage],['RAM',pct('memory')],['Диск',pct('disk')]];
  }
  function observe(host, report) {
    const problems = report ? load(report.metrics).filter(([,n])=>n>=90).map(([k,n])=>k+' '+Math.round(n)+'%') : ['Не удалось получить отчёт SSH'];
    const key=problems.map(x=>x.split(' ')[0]).join();
    if (alerts.get(host.id)===key) return;
    if (key) {
      record(host,problems.join(' · '));
      toast((host.name||host.host)+' · '+problems.join(' · '),true);
    } else if (alerts.get(host.id)) record(host,'Повторная проверка без предупреждений о нагрузке');
    if(key)alerts.set(host.id,key);else alerts.delete(host.id);
  }
  function dashboard() {
    const content=h('div');
    const d=openDialog(h('h2',null,'Обзор VPS'),content,button('Закрыть',()=>d.close()));
    d.classList.add('wide');
    function paint(){
      const hosts=S.ownHosts||[];
      content.replaceChildren(hint('Последние замеры за сеанс. Предупреждения от 90% и ошибки SSH отслеживаются при проверке. Для регулярных замеров оставьте мониторинг открытым.'),
        ...hosts.map(o=>{
          const history=VPS_HISTORY.get(o.id)||[], r=history.at(-1), rate=r&&vpsNetworkRate(r,history);
          const monitor=button('Мониторинг',()=>{vpsDialog(o).addEventListener('close',paint,{once:true});});
          return h('section',{class:'panel'},h('div',{class:'row'},h('b',{class:'grow'},o.name||o.host),monitor),
            r?h('div',{class:'row'},load(r.metrics).map(([k,n])=>h('span',{class:n>=90?'err-text':''},k+' '+(Number.isFinite(n)?Math.round(n)+'%':'—'))),
              rate?h('span',null,'↓ '+Math.round(rate[0]/1024)+' · ↑ '+Math.round(rate[1]/1024)+' КиБ/с'):null):null,
            hint(r?time(r.checkedAt*1000)+' · '+(r.info?.os||'ОС неизвестна'):'Замеров пока нет'));
        }),
        ...(!hosts.length?[hint('Добавьте существующий VPS или установите новый.')]:[]),
        h('h3',{class:'mt'},'Операции за сеанс'),
        ...(events.length?events.map(e=>hint(time(e.at)+' · '+e.host+' · '+e.action)):[hint('Операций пока нет.')]));
    }
    paint();
  }
  function conflicts(f,r) {
    const ports=new Set();
    if(f.protocols){
      for(const p of [443,8443,2053,2083]){
        ports.add('tcp/'+p);
        if(f.hy2)ports.add('udp/'+p);
      }
      if(f.naive)ports.add('tcp/80');
      if(f.mieru){ports.add('tcp/49997');ports.add('udp/49997');}
    }
    if(f.panel==='3x-ui'&&f.panelAccess==='public')ports.add('tcp/80');
    const busy=[...new Set((r.listeners||[]).map(x=>x.protocol.toLowerCase()+'/'+x.port).filter(x=>ports.has(x)))];
    const warnings=[];
    if(busy.length)warnings.push('Заняты '+busy.join(', ')+'. Это может быть действующий VPN. Для Reality и Hysteria2 установщик проверит запасные порты.');
    if(!r.checks?.some(c=>c.id==='local_listeners'&&c.value==='observed'))warnings.push('Список портов неполный или недоступен.');
    if(!/debian|ubuntu/i.test(r.info?.os||''))warnings.push('Не удалось подтвердить Debian или Ubuntu.');
    if(r.metrics.disk_total-r.metrics.disk_used<2**30)warnings.push('На диске осталось меньше 1 ГиБ.');
    return warnings;
  }
  async function review(body,f,fp,back,start){
    const status=hint('Проверяю систему, ресурсы и порты по SSH…');
    const prev=button('Изменить параметры',back);
    body.replaceChildren(h('h3',null,'Проверка VPS · '+f.host),status,prev);
    body.closest('dialog').scrollTop=0;
    try{
      const r=await api('/api/server/preflight',{...f,port:Number(f.port),fingerprint:fp,confirm:true});
      if(!status.isConnected)return;
      const m=r.metrics, warnings=conflicts(f,r);
      const plan=[f.protocols&&'VLESS Reality',f.protocols&&f.hy2&&'Hysteria2',f.protocols&&f.naive&&'NaiveProxy',f.protocols&&f.mieru&&'Mieru',f.protocols&&f.bbr&&'BBR',f.panel].filter(Boolean);
      const run=button('Установить',()=>{run.disabled=true;record(f,'Начата установка');start();},true);
      run.disabled=!!warnings.length;
      status.replaceWith(h('section',{class:'panel'},h('b',null,'SSH подключён · '+(r.info?.os||'ОС неизвестна')+' · '+(r.info?.arch||'—')),
        hint('RAM всего '+gib(m.memory_total)+' · Свободно на диске '+gib(m.disk_total-m.disk_used)),
        hint('Обнаруженные компоненты · '+(['singbox','xray','caddy','mieru'].map(k=>r.info?.[k]).filter(Boolean).join(', ')||'нет сведений'))),
        h('h3',{class:'mt'},'План установки'),h('p',null,plan.join(' · ')),
        f.protocols?hint('Перед заменой конфигурации sing-box установщик сохранит её копию и проверит локальное соединение. При ошибке попытается восстановить конфигурацию. Установка пакетов, настройки системы и панели в откат не входят.'):hint('Для установки панели автоматического отката нет. Сделайте снимок VPS у хостера.'),
        ...warnings.map(t=>h('p',{class:'err-text'},t)),
        warnings.length?h('label',{class:'check'},h('input',{type:'checkbox',onchange:e=>run.disabled=!e.target.checked}),h('span',null,'Я проверил предупреждения и хочу продолжить')):hint('Среди проверенных портов совпадений нет. Доступ извне не проверялся.'));
      body.append(h('div',{class:'row end mt'},prev,run));
      record(f,'Предварительная проверка · предупреждений '+warnings.length);
    }catch(e){if(status.isConnected){status.className='err-text';status.textContent=e.message;record(f,'Ошибка проверки VPS');}}
  }
  function panel(){
    const origin=h('input',{type:'url',placeholder:'https://panel.example.org',autocomplete:'off'});
    const token=h('input',{type:'password',autocomplete:'off',spellcheck:'false'});
    const content=h('div'), status=h('p',{role:'status'});
    const submit=button('Получить список',()=>fetchPage(0),true);
    const d=openDialog(h('h2',null,'Remnawave'),hint('Только просмотр через официальный API. Используйте публичный HTTPS-адрес своей панели и токен с минимальными правами. Токен не сохраняется в настройках.'),
      h('label',{class:'field'},'Адрес панели',origin),h('label',{class:'field'},'API-токен',token),
      h('div',{class:'row mt'},submit,button('Закрыть',()=>d.close())),status,content);
    d.addEventListener('close',()=>{token.value='';content.replaceChildren();});
    origin.oninput=()=>{token.value='';content.replaceChildren();status.textContent='';};
    token.oninput=()=>{content.replaceChildren();status.textContent='';};
    async function fetchPage(start){
      submit.disabled=origin.disabled=token.disabled=true;
      status.textContent='Получаю пользователей…';content.replaceChildren();
      try{
        const r=await api('/api/server/remnawave',{origin:origin.value.trim(),token:token.value.trim(),start});
        if(!d.open)return;
        status.textContent='Пользователей · '+r.total;
        for(const u of r.users)content.append(h('section',{class:'panel'},h('b',null,u.username+' · '+u.status),
          hint('Трафик '+gib(u.userTraffic?.usedTrafficBytes)+' / '+(u.trafficLimitBytes?gib(u.trafficLimitBytes):'без лимита')+(u.expireAt?' · До '+time(u.expireAt):''))));
        content.append(h('div',{class:'row mt'},start?button('Назад',()=>fetchPage(Math.max(0,start-25))):null,
          start+25<r.total?button('Далее',()=>fetchPage(start+25)):null));
        d.scrollTop=0;
      }catch(e){status.textContent=e.message;}
      finally{submit.disabled=origin.disabled=token.disabled=false;}
    }
  }
  return {review, dashboard, panel, observe, record, conflicts, forget:id=>{alerts.delete(id);VPS_HISTORY.delete(id);}};
})();
