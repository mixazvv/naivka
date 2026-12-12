'use strict';
// Local UI helpers. Reuse existing snapshots, dialogs and connection controls.
window.Companion = (() => {
  const ui = window.NaivkaExperience;
  const root = document.documentElement;
  const notices = [];
  // Only selection intervals observed by this window, never credentials or destinations.
  const intervals = [];
  function track(running, tag) {
    const id = running && tag?.startsWith('s-') ? tag.slice(2) : null;
    const previous = intervals[0];
    if (previous && !previous.end) {
      if (previous.id === id) return;
      previous.end = Date.now();
    }
    if (id) {
      intervals.unshift({id,start:Date.now()});
      intervals.length=Math.min(60,intervals.length);
    }
  }
  function preferences() {
    const prefs = S.experience ||= {};
    const field = (label, key, values) => h('label', {class:'field'}, h('span',null,label),
      h('select',{onchange:e => {
        prefs[key] = e.target.value;
        ui.configure(prefs);
        save();
      }},values.map(([value,name])=>h('option',{value,selected:(prefs[key]||'default')===value},name))));
    const d = openDialog(h('h2',null,'Пейзаж и нагрузка'),
      field('Пейзаж в теме «Перевал»','landscape',[['default','Горы'],['lake','Озеро'],['plain','Без рисунка']]),
      field('Погода в пейзаже','weather',[['default','Ясно'],['cloud','Облака'],['rain','Дождь'],['snow','Снег']]),
      h('p',{class:'hint'},'Освещение зависит от настройки «Атмосфера». Погода декоративная, без геолокации.'),
      h('label',{class:'check'},h('input',{type:'checkbox',checked:!!prefs.economy,onchange:e=>{
        prefs.economy=e.target.checked; ui.configure(prefs); save();
      }}),h('span',null,h('b',null,'Экономия ресурсов'),h('small',null,'Отключает декоративное движение и реже обновляет фоновые показатели.'))),
      h('div',{class:'row end mt'},h('button',{class:'btn',onclick:()=>d.close()},'Готово')));
  }

  function react(event) {
    if (MINI || !S) return;
    const title = {'connection.connected':'Подключено','connection.disconnected':'Отключено',
      'connection.failed':'Ошибка подключения','server.changed':'Сервер изменён'}[event.type];
    notices.unshift({title,target:event.type==='server.changed'?'servers':'overview',bad:event.type==='connection.failed',at:new Date().toLocaleTimeString()});
    notices.length=Math.min(30,notices.length);
    if (document.hidden || ui.motion.matches) return;
    const head = document.querySelector('.stage-head');
    if (view === 'overview' && head && head.animate) {
      const shift = event.type === 'server.changed' ? '4px 0' : '0 3px';
      head.animate([{translate:shift,opacity:.85},{translate:'0 0',opacity:1}],
        {duration:230,easing:root.dataset.skin==='blocks'?'steps(3)':'ease-out'});
    }
    if (typeof Pet === 'undefined' || !S.mascot || (S.petTaskbar && window.NAIVKA_HOST) || view !== 'overview') return;
    if (event.type === 'connection.failed') Pet.startle();
    if (event.type === 'server.changed') Pet.cheer('Новый маршрут!');
    if (event.type === 'connection.connected') Pet.cheer('На связи!');
  }
  for (const name of ['connection.connected','connection.failed','server.changed','connection.disconnected']) ui.on(name,react);

  function remember(msg,bad) {
    if (!msg || MINI) return;
    // Do not retain arbitrary errors, credentials, addresses or links.
    const topics = [
      [/подписк/i,'Подписки'], [/маршрут|правил/i,'Маршрутизация'],
      [/обновлен|обновлён/i,'Обновление'], [/подключ/i,'Подключение'],
      [/буфер|скопир/i,'Буфер обмена'], [/сервер/i,'Серверы'], [/настро/i,'Настройки']
    ];
    const topic = topics.find(([re])=>re.test(msg))?.[1];
    const title = (bad ? 'Ошибка' : 'Уведомление') + (topic ? ' · '+topic : '');
    const target = ['servers','settings','rules','own','bypass','diag'].includes(view) ? view : 'overview';
    notices.unshift({title,target,bad,at:new Date().toLocaleTimeString()});
    notices.length=Math.min(30,notices.length);
  }
  function history() {
    const rows=h('div',{class:'notice-history'});
    const paint=()=>rows.replaceChildren(...(notices.length?notices.map(n=>{
      const section=document.querySelector('#rail [data-view="'+n.target+'"] .nav-label')?.textContent ||
        ({servers:'Серверы',settings:'Настройки',rules:'Правила',own:'Свой сервер',bypass:'Обход',overview:'Главная',diag:'Сводка'})[n.target];
      return h('div',{class:'row'},h('time',{class:'hint'},n.at),h('span',{class:n.bad?'err-text':''},n.title),
        h('button',{class:'btn small',onclick:()=>{d.close();go(n.target);}},section));
    }):[h('p',{class:'hint'},'Уведомлений пока нет.')]));
    const d=openDialog(h('h2',null,'Уведомления'),h('p',{class:'hint'},'Последние 30 действий за сеанс. Текст сообщений и адреса здесь не сохраняются.'),rows,
      h('div',{class:'row end mt'},h('button',{class:'btn',onclick:()=>{notices.length=0;paint();}},'Очистить'),
        h('button',{class:'btn',onclick:()=>{d.close();openDiag('check');}},'Проверить соединение'),
        h('button',{class:'btn',onclick:()=>d.close()},'Закрыть')));
    paint();
  }

  function quality(hist) {
    if (!hist?.length) return '';
    const replies=hist.filter(p=>p.ms>0);
    return replies.length+' из '+hist.length+' с ответом';
  }
  function serverHistory(sv) {
    const hist=STATS?.delays?.[sv.id]||[];
    const recent = intervals.filter(row=>row.id===sv.id).slice(0,5);
    const sessions = recent.length ? h('details',null,h('summary',null,'Выбор сервера в этом окне'),
      ...recent.map(row=>h('p',{class:'hint'},new Date(row.start).toLocaleTimeString()+
        ' — '+(row.end ? new Date(row.end).toLocaleTimeString() : 'сейчас')))) : null;
    if(!hist.length)return sessions;
    const data=hist.map(p=>p.ms).filter(ms=>ms>0).sort((a,b)=>a-b);
    const mid=Math.floor(data.length/2);
    const median=data.length?Math.round((data[mid]+data[Math.floor((data.length-1)/2)])/2):0;
    return h('div',{class:'server-trend'},h('b',null,'Последние замеры'),spark(hist),
      h('p',{class:'hint'},quality(hist)+(median?' · медиана '+median+' мс':'')),
      sessions,
      h('button',{class:'btn small',onclick:()=>serverScoresDialog()},'Качество серверов'));
  }

  // Same offline Natural Earth grid and lat/lon order as the traffic globe.
  function map() {
    const groups=new Map();
    for(const sv of S.servers) {
      const cc=(S.showIp && srvGeo[sv.id]?.info?.countryCode)||nameCountry(sv.name);
      const key=COUNTRY_POS[cc]?cc:'';
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(sv);
    }
    const canvas=h('canvas',{width:960,height:480,'aria-hidden':'true'});
    const surface=h('div',{class:'fleet-map'},canvas);
    const list=h('div',{class:'fleet-list'});
    const choices=h('select',{'aria-label':'Страна сервера',class:'fleet-countries'});
    const active=ST?.running?currentServer().id:null;
    const origin=S.showIp && ip.data?.direct?.info?.countryCode;
    const start=origin && COUNTRY_POS[origin];
    let destination;
    const pins=new Map();
    const label=cc=>cc?countryName(cc):'Без координат';
    function show(key) {
      choices.value=key;
      for(const [cc,pin] of pins)pin.setAttribute('aria-pressed',String(cc===key));
      const rows=groups.get(key)||[];
      const measured=rows.map(sv=>({sv,ms:delayFor(sv.id)?.ms})).sort((a,b)=>(a.ms||Infinity)-(b.ms||Infinity));
      list.replaceChildren(...measured.map(({sv,ms})=>h('button',{class:'btn fleet-entry',onclick:()=>{
        const live=S.servers.find(s=>s.id===sv.id);
        d.close();
        if(live)WorkspaceUI.server(live);
        else toast('Обновите список серверов',true);
      }},
        h('span',null,sv.name||protoName(sv)),active===sv.id?h('b',null,'Сейчас'):null,
        h('span',{class:'hint'},ms>0?ms+' мс':'—'))));
      list.scrollTop=0;
    }
    choices.onchange=()=>show(choices.value);
    if (!groups.size) {
      choices.disabled=true;
      choices.append(h('option',null,'Нет серверов'));
    }
    let initial, current;
    for(const [cc,rows] of groups) {
      choices.append(h('option',{value:cc},label(cc)+' · '+rows.length));
      const live=rows.some(sv=>sv.id===active);
      if(live) current=cc;
      if(initial===undefined||(!initial&&cc))initial=cc;
      if(!cc)continue;
      if(live)destination=COUNTRY_POS[cc];
      const pin=h('button',{class:'fleet-pin'+(live?' live':''),title:label(cc),'aria-label':label(cc),onclick:()=>show(cc)},String(rows.length));
      surface.append(pin);pins.set(cc,pin);
    }
    const d=openDialog(h('h2',null,'Карта серверов'),surface,
      h('p',{class:'hint'},'Точки показывают страны приблизительно, по имеющимся данным или названию. Для близких точек используйте список.'),
      choices,list,h('div',{class:'row end mt'},h('button',{class:'btn',onclick:()=>d.close()},'Закрыть')));
    d.classList.add('wide');
    // Displace overlapping labels, keeping their anchors on the country centres.
    const guides=s('svg',{class:'fleet-guides','aria-hidden':'true'});
    surface.append(guides);
    function arrange() {
      const width=surface.clientWidth, height=surface.clientHeight;
      if (!width || !height) return;
      const used=[],lines=[];
      for(const [cc,pin] of pins){
        const [lat,lon]=COUNTRY_POS[cc];
        const cx=(lon+180)*width/360,cy=(90-lat)*height/180;
        let x=cx,y=cy;
        const radius=Math.max(16,pin.offsetWidth/2+3);
        let found=false;
        for(let i=0;i<180;i++){
          const r=9*Math.sqrt(i),angle=i*2.4;
          x=cx+Math.cos(angle)*r;y=cy+Math.sin(angle)*r;
          if(x<radius||y<radius||x>width-radius||y>height-radius)continue;
          if(used.every(p=>Math.hypot(p.x-x,p.y-y)>=radius+p.radius)){found=true;break;}
        }
        pin.hidden=!found;
        if(!found)continue;
        used.push({x,y,radius});
        pin.style.left=x+'px';pin.style.top=y+'px';
        if(x!==cx||y!==cy)lines.push(s('line',{x1:cx,y1:cy,x2:x,y2:y,stroke:'currentColor'}));
      }
      guides.replaceChildren(...lines);
    }
    const observer=new ResizeObserver(arrange);
    observer.observe(surface);
    d.addEventListener('close',()=>observer.disconnect(),{once:true});
    arrange();
    const ctx=canvas.getContext('2d');
    if(ctx) {
      const {step,top,cols,rows,data}=WORLD_DOTS;
      const abc='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
      ctx.fillStyle=getComputedStyle(surface).color;
      for(let i=0;i<rows*cols;i++){
        if(!(abc.indexOf(data[i/6|0]) & (32>>(i%6))))continue;
        const row=Math.floor(i/cols);
        ctx.fillRect((i%cols+.25+(row%2)/2)*step*960/360,(90-top+row*step)*480/180,2.4,2.4);
      }
    }
    if(ctx && start && destination) {
      const [lat,lon]=start;
      const x=(lon+180)*960/360,y=(90-lat)*480/180;
      const x2=(destination[1]+180)*960/360,y2=(90-destination[0])*480/180;
      ctx.strokeStyle=getComputedStyle(surface).getPropertyValue('--direct').trim();
      ctx.lineWidth=4;
      ctx.beginPath();ctx.arc(x,y,6,0,Math.PI*2);ctx.stroke();
      ctx.beginPath();ctx.moveTo(x,y);
      ctx.quadraticCurveTo((x+x2)/2,Math.max(3,Math.min(y,y2)-60),x2,y2);
      ctx.stroke();
    }
    if (groups.size) show(current ?? initial);
  }
  return {preferences,remember,history,quality,serverHistory,map,track};
})();
