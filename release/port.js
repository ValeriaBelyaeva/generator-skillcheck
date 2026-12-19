'use strict';

const el=id=>document.getElementById(id);
const log=readLog();
const number=n=>String(n+1).padStart(2,'0');
const firstUnfinished=()=>missions.findIndex((_,i)=>!log.best[i]);
let selected,sector;
function nextMission(i){
  if(i>=missions.length)return missions.length;
  for(let offset=1;offset<missions.length;offset++){
    const next=(i+offset)%missions.length;
    if(!log.best[next])return next;
  }
  return missions.length;
}
function showPort(id=firstUnfinished()){
  if(id<0)id=missions.length;
  el('completed').textContent='Пройдено  '+Object.keys(log.best).length+' / '+missions.length;
  el('samples').textContent='Образцы  '+log.samples;
  el('sectors').replaceChildren(...missions.map((m,i)=>{
    const button=document.createElement('button');
    button.title=m.name;
    button.textContent=number(i);
    button.setAttribute('aria-label',number(i)+' '+m.name+(log.best[i]?' · пройдено':''));
    button.classList.toggle('passed',!!log.best[i]);
    button.onclick=()=>select(i);
    return button;
  }));
  el('free').onclick=()=>select(missions.length);
  el('gear').replaceChildren(...gear.map((g,i)=>{
    const locked=log.samples<g.cost;
    const option=new Option(locked?g.name.split('   ')[0]+' · нужно образцов: '+g.cost:g.name,i);
    option.disabled=locked;
    return option;
  }));
  el('gear').value=log.gear;
  el('gear').onchange=()=>{log.gear=Number(el('gear').value);writeLog(log);inventory();};
  select(id);
  el('port').showModal();
  el('play').focus({preventScroll:true});
  el('port').scrollTop=0;
}
function select(i){
  selected=i;
  const free=i===missions.length;
  sector=expedition(i,free?Math.floor(Math.random()*4294967296):431+i*701);
  [...el('sectors').children].forEach((b,j)=>b.setAttribute('aria-pressed',j===i));
  el('free').setAttribute('aria-pressed',free);
  el('sector-caption').textContent=free?'Случайная карта':i===0?'Обучение':'Экспедиция '+number(i);
  el('sector-name').textContent=sector.name;
  el('sector-info').textContent=sector.intro;
  inventory();
  el('outfit').hidden=sector.training;
  el('record').textContent=free?'Завершено экспедиций: '+log.dives:log.best[i]?'Лучший результат · ходов: '+log.best[i]:'';
  el('play').textContent=sector.training?'Начать обучение':free?'Сгенерировать карту':'Начать экспедицию';
}
function inventory(){
  el('inventory').textContent='Заряд '+(sector.power+(!sector.training && log.gear===1?25:0))+'   /   Трюм '+sector.hold+'   /   Цели '+sector.targets.length+(sector.sample?' + образец':'');
}
function finish(sector,turns,samples){
  const previousBest=log.best[sector.number];
  const before=log.samples;
  log.samples+=samples;
  const i=sector.number;
  if(i===missions.length)log.dives++;
  else log.best[i]=Math.min(log.best[i]??Infinity,turns);
  writeLog(log);
  const unlocked=gear.filter(g=>g.cost>before && g.cost<=log.samples);
  const messages=unlocked.map(g=>'Открыто: '+g.name);
  if(turns<previousBest)messages.unshift('Новый рекорд по ходам: '+previousBest+' → '+turns);
  return messages.join(' · ');
}
function bindPort(start){
  el('manual').onclick=()=>el('intro').showModal();
  el('port').oncancel=e=>e.preventDefault();
  el('play').onclick=()=>{
    el('port').close();
    start(sector.number,sector.seed,sector.training?0:log.gear);
    window.scrollTo(0,0);
  };
  el('resume').onclick=()=>el('pause').close();
  el('quit').onclick=()=>{el('pause').close();showPort(selected);};
  el('to-port').onclick=()=>{el('result').close();showPort(selected);};
  el('advance').onclick=()=>{
    el('result').close();
    showPort(nextMission(selected));
  };
}
