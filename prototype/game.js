import { HookeJeeves, Dijkstra } from './algorithms.js?dive=6';

const $ = id => document.getElementById(id);
const canvas = $('sea');
const ctx = canvas.getContext('2d');
const names = ['Судно', 'Северный вход', 'Мачта', 'Антенна', 'Восточная кромка', 'Спуск', 'Арка', 'Лаборатория', 'Причал станции', 'Восточный проход', 'Нижний спуск', 'Котлован', 'Перемычка', 'Насосная', 'Шлюз', 'Западный склон', 'Хранилище', 'Тоннель', 'Центральный отсек', 'Восточный склон', 'Южная кромка', 'Архив', 'Южный тоннель', 'Отвал', 'Южный выход'];
const nodes = names.map((name, id) => ({ id, name, x: 2 + (id % 5) * 4, y: 2 + Math.floor(id / 5) * 3, z: 0.6 + Math.sin(id * 1.7) * 0.4 }));
const blocked = new Set(['1-2', '3-8', '8-9', '11-16', '13-14', '16-17', '18-23']);
const edges = [];
for (const n of nodes) {
  for (const to of [n.id % 5 < 4 ? n.id + 1 : -1, n.id < 20 ? n.id + 5 : -1]) {
    if (to < 0) continue;
    const key = `${n.id}-${to}`;
    edges.push({ a: n.id, b: to, key, blocked: blocked.has(key), current: ['2-7', '7-8', '12-13', '17-18', '21-22'].includes(key) });
  }
}
const items = [
  { id: 'r1', name: 'Регистратор 01', node: 7, depth: 4, required: true, hint: [8, 6, 4] },
  { id: 'r2', name: 'Регистратор 02', node: 18, depth: 5, required: true, hint: [12, 12, 4] },
  { id: 'r3', name: 'Регистратор 03', node: 21, depth: 3, required: true, hint: [8, 12, 4] },
  { id: 's1', name: 'Образец кристалла', node: 6, required: false },
  { id: 's2', name: 'Глубинный образец', node: 19, required: false }
];
let state;
let dimensions = { width: 900, height: 650, scale: 24 };
let routeTimer = null;
let loadTimer = null;
let audioContext;
let pulse = null;
let lastDraw = 0;
let terrain;

function point(id) { return nodes[id]; }
function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function message(text = '') { $('message').textContent = text; }
function tone(frequency, duration = .12) {
  if (!audioContext) return;
  const osc = audioContext.createOscillator();
  const gain = audioContext.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(frequency, audioContext.currentTime);
  gain.gain.setValueAtTime(.035, audioContext.currentTime);
  gain.gain.exponentialRampToValueAtTime(.0001, audioContext.currentTime + duration);
  osc.connect(gain); gain.connect(audioContext.destination);
  osc.start(); osc.stop(audioContext.currentTime + duration);
}
function edgeBetween(a, b) { return edges.find(e => (e.a === a && e.b === b) || (e.a === b && e.b === a)); }
function edgeCost(edge, load=state.cargo.length) { return distance(point(edge.a), point(edge.b)) * (edge.current ? 1.8 : 1) * (1 + load * .12); }
function reveal(focus, radius = 3.5) {
  let added = 0;
  for (const node of nodes) if (Math.hypot(node.x - focus[0], node.y - focus[1]) <= radius) {
    if (!state.known.has(node.id)) added++;
    state.known.add(node.id);
  }
  for (const edge of edges) {
    if (covered(edge,focus,radius)) {
      if (!state.knownEdges.has(edge.key)) added++;
      state.knownEdges.add(edge.key);
      state.known.add(edge.a); state.known.add(edge.b);
    }
  }
  for (const item of state.items.filter(i => !i.required)) if (state.known.has(item.node)) item.found = true;
  if (added) { clearRoute(); terrain = null; }
  return added;
}
function clearRoute() {
  clearInterval(routeTimer); routeTimer = null;
  state.search = null;
  state.path = [];
}
const current = () => state.items[state.channel];
const at = id => state.items.find(i => i.node === id && i.found && !i.collected);
const aboard = () => state.position === 0 && state.cargo.length > 0;
const fmt = n => Number(n.toFixed(1)).toLocaleString('ru');
const match = (a,b) => a && b && a.every((v,i) => v === b[i]);
const coords = id => [point(id).x, point(id).y];
const remaining = () => state.items.findIndex(i => i.required && !i.found);
const pathCost = () => state.path.slice(1).reduce((sum,id,i) => sum + edgeCost(edgeBetween(state.path[i],id)),0);

function routeSearch(from,to,load,optimistic=false) {
  const links=[];
  for(const edge of edges) {
    const known=state.knownEdges.has(edge.key);
    if(known ? edge.blocked : !optimistic)continue;
    const cost=known ? edgeCost(edge,load) : distance(point(edge.a),point(edge.b))*(1+load*.12);
    links.push({from:edge.a,to:edge.b,cost},{from:edge.b,to:edge.a,cost});
  }
  return new Dijkstra(optimistic?nodes.map(n=>n.id):[...state.known],links,from,to);
}
function routeEstimate(from,to,load,optimistic=false) {
  const route=routeSearch(from,to,load,optimistic);
  while(!route.done)route.step();
  return {cost:route.distance.get(to),path:route.path()};
}
function shortcut() {
  const possible=routeEstimate(state.position,state.destination,state.cargo.length,true);
  if(state.path.length>1 && pathCost()-possible.cost<=3+.0001)return null;
  const i=possible.path.findIndex((id,j,path)=>j>0 && !state.knownEdges.has(edgeBetween(path[j-1],id).key));
  if(i<1)return null;
  const a=point(possible.path[i-1]),b=point(possible.path[i]);
  return {...possible,focus:[Math.round((a.x+b.x)/2),Math.round((a.y+b.y)/2),state.focus[2]]};
}
function covered(edge,focus,radius=3.5) {
  const a=point(edge.a),b=point(edge.b);
  return Math.hypot((a.x+b.x)/2-focus[0],(a.y+b.y)/2-focus[1])<=radius;
}
function probeName(hj,sign) {
  return ['X','Y','Глубина'][hj.axis]+(sign>0?' +':' −')+fmt(hj.stepSize);
}
function nextFocus(hj) {
  return hj.phase==='explore' && !hj.reverse ? [...hj.point] : hj.next();
}
function choosing() {
  const hj=state.searches[state.channel];
  return state.mode==='sonar' && !state.survey && !state.manual && !current().found && hj.phase==='explore' && !hj.reverse;
}
function probe(sign) {
  const hj=state.searches[state.channel];
  state.focus=hj.next(sign);
  scan();
}

const capacity=216;
function reset() {
  clearInterval(routeTimer); routeTimer = null; stopCollect();
  state = {
    energy:capacity, hull:100, position:0, mode:'sonar', channel:0, focus:[...items[0].hint],
    known:new Set([0,5,10,11,12]), knownEdges:new Set(['0-5','5-10','10-11','11-12']),
    items:items.map(i => ({...i, found:false, collected:false, delivered:false, readings:[]})),
    searches:items.slice(0,3).map(i => new HookeJeeves(i.hint,1)),
    cargo:[], destination:0, search:null, path:[], scans:0, surveyScans:0, spentScan:0, spentMove:0,
    moving:null, ended:false, comparison:null, survey:false
  };
  terrain = pulse = null;
  message();
  resize(); sync();
}
function selectChannel(id) {
  state.channel = id; state.manual=false;
  state.mode = 'sonar'; state.survey = false;
  const item = current();
  state.focus = item.found ? [...coords(item.node),item.depth] : nextFocus(state.searches[id]);
  message();
  sync();
}
function aim(focus) {
  state.focus = focus; state.manual=true;
  message();
  sync();
}
function scan() {
  if (state.ended || state.moving || loadTimer) return;
  if (state.energy+.00001 < 3) return message('На скан не хватает заряда');
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (Audio) { audioContext ||= new Audio(); audioContext.resume(); }
  state.energy -= 3; state.spentScan += 3; state.scans++;
  const item = current(), hj = state.searches[state.channel];
  const [x,y,z] = state.focus, target = point(item.node);
  const d = Math.hypot(x-target.x,y-target.y,(z-item.depth)*1.3);
  const signal = 100/(1+.18*d*d);
  const sign=hj.phase==='explore' && !hj.reverse && match(hj.next(-1),state.focus) ? -1 : hj.sign;
  const proposal = !state.survey && !item.found && match(hj.next(sign),state.focus);
  state.manual=!proposal;
  const before = state.path.length > 1 ? pathCost() : null;
  const wasSurvey = state.survey;
  item.readings.push({focus:[...state.focus],signal});
  let note = '';
  if (proposal) hj.observe(signal,sign);
  else state.surveyScans++;
  const fresh=edges.filter(e=>!state.knownEdges.has(e.key) && covered(e,state.focus));
  const added = reveal(state.focus);
  pulse = {focus:[...state.focus],time:performance.now(),fresh};
  const found = !item.found && d <= .6;
  if(proposal && !found && fresh.length===1){
    const edge=fresh[0];
    note=edge.blocked?'Обнаружены обломки':edge.current?'Обнаружено течение':'Открыт проход · '+point(edge.a).name+' — '+point(edge.b).name;
  }
  if (found) {
    item.found = true; state.manual=false;
    if (!wasSurvey) { clearRoute(); state.destination = item.node; }
  } else if (proposal && hj.next()) state.focus = nextFocus(hj);
  else if (!proposal && !wasSurvey && !added) note = 'Участок уже изучен';
  tone(found ? 750 : 240+signal*3,found ? .32 : .17);
  state.survey = false;
  if (wasSurvey || (before !== null && added && !found)) {
    state.comparison = before;
    buildRoute();
  } else { message(note); sync(); }
  checkEnergy();
}
function preferredGoal() {
  const available = state.items.filter(i => i.found && !i.collected);
  if (state.cargo.length === 2) return 0;
  if (available.includes(current())) return current().node;
  return available.find(i => i.required)?.node ?? (state.cargo.length ? 0 : available[0]?.node ?? state.position);
}
function chooseGoal(id) {
  clearRoute(); state.comparison = null;
  state.mode = 'route'; state.survey = false; state.destination = id;
  message();
  sync();
}
function navigate(id) {
  chooseGoal(id);
  if (id !== state.position) buildRoute();
}
function explorePassage() {
  const a = point(state.position), b = point(state.destination);
  const focus = state.shortcut?.focus ?? [Math.round((a.x+b.x)/2),Math.round((a.y+b.y)/2),state.focus[2]];
  state.mode = 'sonar'; state.survey = true; state.focus = focus;
  message();
  sync();
}
function startRoute() {
  state.mode = 'route';
  clearRoute();
  state.search = routeSearch(state.position,state.destination,state.cargo.length);
}
function routeStep() {
  if (!state.search || state.search.done) startRoute();
  const search = state.search;
  const update = search.step();
  if (!search.done) {
    message();
    state.routeInfo = point(update.id).name+' · '+(update.changes.length ? update.changes.map(c => point(c.to).name+' '+fmt(c.distance)).join(', ') : 'Без изменений');
  } else {
    clearInterval(routeTimer); routeTimer = null;
    state.path = search.path();
    if (search.found) {
      const cost = pathCost(), old = state.comparison;
      state.routeInfo = old !== null ? 'Было '+fmt(old)+' · скан 3 · '+(old-cost>3 ? 'экономия '+fmt(old-cost-3) : 'без экономии') : 'Участков до цели: '+(state.path.length-1);
      message(cost > state.energy ? 'Не хватает заряда' : '');
    } else {
      state.routeInfo = 'Нет известного прохода';
      message();
    }
    state.comparison = null;
  }
  sync();
}
function buildRoute() {
  startRoute();
  routeTimer = setInterval(routeStep,155);
  routeStep();
}
function move(to) {
  if (state.ended || state.moving || loadTimer || routeTimer) return;
  const edge = edgeBetween(state.position,to);
  if (!edge || !state.knownEdges.has(edge.key)) return message('Проход не разведан');
  if (edge.blocked) {
    state.hull = Math.max(0,state.hull-15); state.energy -= 2; state.spentMove += 2;
    message('Столкновение. Корпус −15%, заряд −2.'); tone(90,.25); sync(); checkEnergy(); return;
  }
  const cost = edgeCost(edge);
  if (state.energy+.00001 < cost) return message('Не хватает заряда');
  state.mode = 'route'; state.survey = false;
  state.energy -= cost; state.spentMove += cost;
  state.moving = {from:state.position,to,start:performance.now(),duration:edge.current?1000:590};
  message(edge.current ? 'Встречное течение' : '');
  sync();
}
function arrived() {
  state.position = state.moving.to; state.moving = null;
  if (state.path[1] === state.position) state.path.shift();
  else { state.path = []; state.destination = state.position; }
  state.search = null;
  state.routeInfo = 'Участков до цели: '+Math.max(0,state.path.length-1);
  message();
  sync(); checkEnergy();
}
function stopCollect() {
  clearInterval(loadTimer); loadTimer = null; $('loading-fill').style.width = '0%';
}
function beginCollect() {
  const item = at(state.position);
  if (!item || state.cargo.length >= 2 || state.moving || state.ended || loadTimer || routeTimer) return;
  const start = performance.now();
  loadTimer = setInterval(() => {
    const progress = (performance.now()-start)/1100;
    $('loading-fill').style.width = Math.min(1,progress)*100+'%';
    if (progress < 1) return;
    stopCollect(); item.collected = true; state.cargo.push(item.id); tone(610,.24);
    const goal = state.destination;
    clearRoute(); state.mode = 'route';
    state.destination = state.cargo.length === 2 ? 0 : goal !== state.position ? goal : preferredGoal();
    message();
    sync(); checkEnergy();
  },40);
}
function unload() {
  for (const id of state.cargo) state.items.find(i => i.id === id).delivered = true;
  state.cargo = []; clearRoute(); tone(700,.25);
  if (state.items.filter(i => i.required && i.delivered).length === 3) { sync(); return end(true); }
  if (remaining() >= 0) selectChannel(remaining()); else chooseGoal(preferredGoal());
  message();
  sync(); checkEnergy();
}
function checkEnergy() {
  if (state.ended || state.moving) return;
  if (state.hull <= 0) return end(false,'Корпус разрушен.');
  if(aboard())return;
  const minimum=routeEstimate(state.position,0,state.cargo.length,true).cost;
  if(state.energy+.00001<minimum)return end(false,'На возврат '+(state.cargo.length?'с грузом':'без груза')+' нужно не меньше '+fmt(minimum)+' ⚡︎. Осталось '+fmt(state.energy)+' ⚡︎.');
  if(state.energy+.00001<3 && state.position===0)return end(false,'Заряда не хватает на новый рейс.');
}
function end(won,why) {
  state.ended = true; clearInterval(routeTimer); stopCollect();
  $('result-title').textContent = won ? 'Регистраторы доставлены' : 'Экспедиция провалена';
  $('result-text').textContent = won ? '' : why;
  const stats = [['На судне',state.items.filter(i=>i.required && i.delivered).length+' / 3'],['Образцы',state.items.filter(i=>!i.required && i.delivered).length],['Сонар',state.spentScan],['Движение',fmt(state.spentMove)],['Остаток заряда',fmt(Math.max(0,state.energy))]];
  $('result-stats').replaceChildren(...stats.flatMap(([label,value]) => {
    const dt=document.createElement('dt'), dd=document.createElement('dd');
    dt.textContent=label; dd.textContent=value; return [dt,dd];
  }));
  $('result').showModal();
}
function action(id,label,fn) {
  $(id).hidden = false;
  if (label) $(id).textContent = label;
  if (fn) $(id).onclick = fn;
}
function controls() {
  for (const id of ['scan','next','travel','collect','unload','secondary']) $(id).hidden = true;
  const item = at(state.position), path = state.path, goal = state.destination, next = remaining();
  const sonar = state.mode === 'sonar';
  const canLoad = item && state.cargo.length < 2;
  const home = () => navigate(0);
  const continueSearch = () => selectChannel(next);
  const go = () => move(path[1]);
  $('directions').hidden=true;
  if (state.moving || routeTimer) {
    action('next',state.moving ? 'В пути…' : 'Расчёт пути…');
    $('next').disabled = true; return;
  }
  $('next').disabled = false;
  if (sonar) {
    if (current().found && !state.survey && match(state.focus,[...coords(current().node),current().depth])) {
      if (current().collected) {
        if (state.cargo.length) action('next','К судну',home);
        else if (next >= 0) action('next','Следующий сигнал',continueSearch);
        else action('next','К грузу',() => navigate(preferredGoal()));
      } else if (current().node === state.position && canLoad) action('collect');
      else if (state.cargo.length === 2) action('next','К судну',home);
      else action('next','Проложить путь',() => navigate(current().node));
      if (next >= 0 && !current().collected && state.cargo.length<2) action('secondary','Следующий сигнал',continueSearch);
    } else if(choosing()) {
      $('directions').hidden=false;
      const hj=state.searches[state.channel];
      for(const sign of [-1,1]){
        const btn=$(sign<0?'minus':'plus'),focus=hj.next(sign);
        const count=edges.filter(e=>!state.knownEdges.has(e.key)&&covered(e,focus)).length;
        btn.textContent=hj.axis===2?(sign<0?'Мельче':'Глубже'):probeName(hj,sign);
        const gain=document.createElement('span');
        gain.textContent=hj.axis===2?'Глубина '+fmt(focus[2]):count?count+(count===1?' новый участок':count<5?' новых участка':' новых участков'):'Уже на карте';
        btn.append(gain);
      }
    } else {
      action('scan');
      $('scan-label').textContent = state.survey ? 'Проверить проход' : state.manual ? 'Свой замер' : state.searches[state.channel].phase==='pattern' ? 'Повторить смещение' : state.searches[state.channel].reverse ? 'Проверить '+probeName(state.searches[state.channel],state.searches[state.channel].sign) : 'Сканировать';
      if (state.survey) action('secondary','Назад к маршруту',() => setMode('route'));
    }
  } else if (aboard()) {
    action('unload');
    if (path.length > 1) action('secondary','Продолжить путь',go);
  } else if (canLoad && path.length>1 && !item.required) {
    action('travel','Плыть · '+fmt(edgeCost(edgeBetween(path[0],path[1])))+' ⚡︎',go);
    action('collect');
  } else if (canLoad && (goal === state.position || path.length > 1)) {
    action('collect');
    if (path.length > 1) action('secondary','Пропустить',go);
    else if (!item.required) action('secondary','Продолжить поиск',() => selectChannel(next < 0 ? state.channel : next));
  } else if (path.length > 1) {
    action('travel','Плыть · '+fmt(edgeCost(edgeBetween(path[0],path[1])))+' ⚡︎',go);
    if (state.cargo.length && goal !== 0) action('secondary','К судну',home);
  } else if (state.search?.done && !state.search.found) {
    action('next','Разведать проход',explorePassage);
  } else if (goal !== state.position && !state.search) {
    action('next',goal === 0 ? 'Путь к судну' : 'Проложить путь',buildRoute);
    if (state.cargo.length < 2 && next >= 0) action('secondary',state.cargo.length?'Искать второй груз':'Следующий сигнал',continueSearch);
    else if(state.cargo.length===1 && goal===0 && state.items.some(i=>i.required&&i.found&&!i.collected))
      action('secondary','Ко второму грузу',()=>navigate(preferredGoal()));
  } else if (state.search && !state.search.done) {
    action('next','Завершить расчёт',() => { routeTimer=setInterval(routeStep,155); routeStep(); });
  } else if (state.cargo.length) action('next','К судну',home);
  else if (next >= 0) action('next','К сонару',continueSearch);
  else action('next','К грузу',() => navigate(preferredGoal()));
}
function guide() {
  const sonar=state.mode==='sonar',item=current(),hj=state.searches[state.channel];
  const here=at(state.position),load=state.cargo.length,goal=state.destination;
  const ready=state.path.length>1, target=at(goal), label='0'+(state.channel+1);
  const loaded=here && load<2, last=item.readings.at(-1);
  let title='',hint='';
  if(state.moving){
    title='К точке «'+point(state.moving.to).name+'»';
  } else if(sonar) {
    if(state.survey) {
      title='Проверить проход';
      hint='Скан откроет участок под прицелом. Если проход закрыт, потеряешь 3 заряда.';
    } else if(item.found && match(state.focus,[...coords(item.node),item.depth])) {
      title=item.delivered?'Уже на судне':item.collected?'Груз в трюме':'Регистратор '+label+' найден';
      if(!item.collected)hint=load===2?'Трюм полон. Сначала выгрузи груз.':'Построй путь от ▲ к ◆ и подними груз.';
    } else {
      title='Найди регистратор '+label;
      if(state.manual)hint='Сканируй выбранную точку или вернись к подсказке.';
      else if(!last)hint=state.scans===0?'Сканируй отмеченную точку. При 100% появится ◆. Заряд один на все рейсы.':'Чем ближе прицел к цели, тем сильнее сигнал.';
      else if(hj.phase==='pattern')hint='Сигнал вырос. Повтори удачное смещение или выбери точку сам.';
      else if(hj.reverse)hint='Сигнал не вырос. Проверь другую сторону.';
      else if(state.scans===1 && state.channel===0)hint='Минус проверит проход к судну, плюс — дальний участок. Чем сильнее сигнал, тем ближе цель.';
      else if(hj.axis===2)hint='Выбери глубину. Сильнее сигнал — ближе цель.';
      else hint='Чем сильнее сигнал, тем ближе цель. Пунктир показывает, что проверит каждая проба.';
    }
  } else if(aboard()){
    title='Выгрузи груз на судне';
    hint='Заряд между рейсами не восстанавливается.';
  } else if(loaded && (here.required || ready || goal===state.position)){
    title=here.name;
    hint=here.required?'Груз займёт одно место в трюме.':'Образец не нужен для победы. Он займёт место в трюме.';
  } else if(state.search && !state.search.done){
    title='Расчёт маршрута';
    hint='Сначала проверяем точку с наименьшими затратами.';
  } else if(state.search && !state.search.found){
    title='Проход не найден';
    hint='Проверь участок с вопросом или выбери точку сканирования.';
  } else if(ready) {
    title=goal===0?'Вернись на судно':target?'Забери груз':'Следуй по маршруту';
    hint=state.shortcut?'Пунктир — возможный срез. Если он открыт, путь обойдётся в '+fmt(state.shortcut.cost)+' вместо '+fmt(pathCost())+'.':'Золотая линия — путь. Кнопка перемещает на один участок.';
  } else if(load && (goal===0 || goal===state.position)) {
    const more=state.items.some(i=>i.required&&!i.collected);
    title=load===2?'Трюм полон':more?'Осталось одно место':'Вернись на судно';
    hint=load===2?'Вернись на судно и выгрузи груз.':more?'За двумя сразу — меньше рейсов. Каждый груз добавляет 12% к расходу.':'Выгрузи последний регистратор.';
  } else if(goal!==state.position) {
    title='Путь к цели';
    hint='Построй маршрут по открытым проходам.';
  } else {
    title='Выбери цель на карте';
    hint=remaining()>=0?'Сонар ищет регистраторы. Маршрут ведёт к уже найденным точкам.':'Нажми на ромб или выбери груз в списке.';
  }
  if(sonar && choosing() && hj.axis!==2) {
    const unexplored=edges.some(e=>!state.knownEdges.has(e.key) && (covered(e,hj.next(-1)) || covered(e,hj.next(1))));
    if(!unexplored)hint='Выбери сторону. Если сигнал станет слабее, проверь обратную.';
  }
  $('task').textContent=title;
  $('hint').textContent=hint;
  const reserve=$('reserve');
  reserve.replaceChildren();
  const row=(name,value,warn=false)=>{
    const line=document.createElement('div'),num=document.createElement('b');
    line.className='line'+(warn?' negative':'');num.textContent=fmt(value)+' ⚡︎';
    line.append(name,num);reserve.append(line);
  };
  if(state.moving || aboard() || routeTimer)return;
  if(!state.scans && sonar){
    reserve.textContent='Проигрыш — поломка корпуса или нехватка заряда на возврат.';
    return;
  }
  const travelling=ready && (!sonar || state.survey);
  const from=travelling?goal:state.position;
  const pickup=load<2 && at(from) && (travelling || !sonar);
  const back=routeEstimate(from,0,load+(pickup?1:0)).cost;
  const out=travelling?pathCost():0;
  if(!Number.isFinite(back) || (!back && !out))return;
  const balance=state.energy-out-back;
  if(back)row(pickup?'Назад с грузом':'До судна',back, balance<-.00001);
  if(travelling || balance<12)row(balance<-.00001?'Не хватит':'После возврата',Math.abs(balance),balance<-.00001);
}

function sync() {
  const sonar = state.mode === 'sonar', busy = !!(state.moving || routeTimer);
  const item = current(), hj = state.searches[state.channel], readings = item.readings;
  const last = readings.at(-1), previous = readings.at(-2);
  const count = state.items.filter(i=>i.delivered && i.required).length;
  document.querySelector('.workspace').classList.toggle('routing',!sonar);
  $('energy').textContent = fmt(Math.max(0,state.energy));
  $('battery').style.width = Math.max(0,state.energy*100/capacity)+'%';
  $('energy').classList.toggle('low',state.energy<40);
  $('hull').textContent = state.hull+'%'; $('hull').classList.toggle('low',state.hull<35);
  $('score').textContent = count+' / 3';
  $('cargo-count').textContent = state.cargo.length+' / 2';
  $('cargo').textContent = state.cargo.map(id=>state.items.find(i=>i.id===id).name).join(' · ');
  $('obstacle-key').hidden=!edges.some(e=>e.blocked && state.knownEdges.has(e.key));
  $('recorder-key').hidden = !state.items.some(i=>i.required && i.found && !i.collected);
  $('sample-key').hidden = !state.items.some(i=>!i.required && i.found && !i.collected);
  $('flow-key').hidden = !edges.some(e=>e.current && state.knownEdges.has(e.key));
  for (const id of ['sonar','route']) {
    $(id+'-panel').hidden = state.mode !== id;
    $(id+'-mode').setAttribute('aria-pressed',state.mode === id);
    $(id+'-mode').disabled = busy;
  }
  for (const btn of document.querySelectorAll('[data-channel]')) {
    const i = Number(btn.dataset.channel), obj = state.items[i];
    btn.setAttribute('aria-pressed',i===state.channel);
    btn.dataset.found = obj.found; btn.dataset.loaded = obj.collected;
    btn.textContent = '0'+(i+1)+(obj.collected?' ✓':obj.found?' ◆':'');
    btn.title = obj.name+(obj.delivered?' на судне':obj.collected?' в трюме':obj.found?' найден':'');
  }
  $('reading').hidden = !last;
  $('signal').textContent = last ? fmt(last.signal)+'%' : '';
  const change = previous ? last.signal-previous.signal : 0;
  $('delta').textContent = previous ? (change>0?'+':'')+fmt(change)+' п.п.' : '';
  $('last-depth').textContent = last && last.focus[2] !== state.focus[2] ? 'Замер на глубине '+fmt(last.focus[2]) : '';
  $('delta').classList.toggle('negative',change<0);
  $('depth').textContent = fmt(state.focus[2]);
  $('level').style.left = state.focus[2]*10+'%';
  $('up').disabled = state.focus[2]<=0; $('down').disabled = state.focus[2]>=10;
  const suggested = !state.survey && !item.found && match(hj.next(),state.focus);
  const located = item.found && match(state.focus,[...coords(item.node),item.depth]);
  $('recommended').hidden = choosing() || state.survey || (suggested && !state.manual) || located;
  $('recommended').textContent = item.found ? 'К цели' : 'К пробе';
  const phase = hj.phase==='base' ? '' : hj.phase==='pattern' ? 'По образцу' : ['X','Y','Глубина'][hj.axis]+(hj.sign>0?' +':' −')+fmt(hj.stepSize);
  $('probe').textContent = located ? item.name : (suggested && phase ? phase+'  ·  ' : '')+'X '+fmt(state.focus[0])+'  Y '+fmt(state.focus[1]);
  if(choosing())$('probe').textContent='Одна проба · 3 ⚡︎';
  $('survey').hidden=true;
  if (!sonar) {
    const dest = $('destination');
    const order = id => at(id)?.required ? 0 : id===0 ? 1 : at(id) ? 2 : 3;
    dest.replaceChildren(...[...state.known].sort((a,b)=>order(a)-order(b)||a-b).map(id=>
      new Option((at(id)?.name || point(id).name)+(state.position===id?' · здесь':''),id)));
    dest.value = state.destination; dest.disabled = busy;
    const search = state.search, ready = state.path.length>1, running = search && !search.done;
    $('route-step').disabled = busy || state.destination===state.position;
    $('route-step').textContent = running?'Ещё шаг':'Расчёт по шагам';
    $('route-step').hidden = state.destination===state.position || busy || aboard();
    document.querySelector('.path-data').hidden=!ready && !search;
    $('cost-label').textContent = running ? 'Минимум до точки' : 'Расход до цели';
    $('cost').textContent = ready ? fmt(pathCost())+' ⚡︎' : running ? fmt(search.distance.get(search.current))+' ⚡︎' : '—';
    $('route-status').textContent = ready || search ? state.routeInfo : state.destination===state.position ? point(state.position).name : 'Из точки «'+point(state.position).name+'»';
    $('frontier').replaceChildren(...(running ? search.frontier().slice(0,3) : []).map(([id,cost])=>{
      const s=document.createElement('span');s.textContent=point(id).name+' · '+fmt(cost);return s;
    }));
    state.shortcut=(!busy && (ready || (search?.done&&!search.found))) ? shortcut() : null;
    $('survey').hidden = !ready || busy || !state.shortcut;
  }
  controls(); guide(); updateMapNodes(); draw(performance.now());
}
function setMode(mode) {
  if (mode === state.mode) return;
  if (mode === 'sonar') {
    if (state.path.length>1) explorePassage();
    else selectChannel(current().found && remaining()>=0 ? remaining() : state.channel);
  } else if (state.survey || state.path.length>1 || state.search) {
    state.mode='route'; state.survey=false;
    message(); sync();
  } else chooseGoal(preferredGoal());
}
function updateMapNodes() {
  const layer=$('map-nodes');
  layer.replaceChildren(...[...state.known].map(id=>{
    const node=point(id), p=project(node.x,node.y);
    const button=document.createElement('button');
    button.className='node'; button.style.left=p.x+'px'; button.style.top=p.y+'px';
    button.title=at(id)?.name || node.name;
    button.setAttribute('aria-label','Выбрать: '+button.title);
    button.disabled=!!(state.moving || routeTimer);
    button.onclick=()=>state.mode==='sonar' ? aim([...coords(id),state.focus[2]]) : chooseGoal(id);
    return button;
  }));
  if(state.mode!=='sonar'||state.survey)return;
  function marker(p,name,onclick){
    const button=document.createElement('button');
    button.className='node marker';button.style.left=p.x+'px';button.style.top=p.y+'px';
    button.setAttribute('aria-label',name);button.onclick=onclick;layer.append(button);
  }
  state.items.slice(0,3).forEach((item,index)=>{
    if(!item.found && index!==state.channel)marker(project(...item.hint),'Искать '+item.name.toLowerCase(),()=>selectChannel(index));
  });
  if(choosing()){
    const hj=state.searches[state.channel];
    for(const sign of [-1,1])marker(probePosition(sign),'Проба '+probeName(hj,sign),()=>probe(sign));
  }
}
function probePosition(sign){
  const focus=state.searches[state.channel].next(sign),p=project(...focus);
  p.y+=(focus[2]-4)*(dimensions.width<540?9:15);
  return p;
}
function relief(u,v) {
  const x=.9063*u-.4226*v, y=.4226*u+.9063*v;
  const r=Math.hypot(x,y), a=Math.atan2(y,x);
  const lip=1.16+.065*Math.sin(3*a+.6)+.06*Math.cos(5*a);
  const ridge=Math.exp(-(((r-lip)/.19)**2))*Math.max(0,.35-.75*y);
  const rock=(cx,cy,w,d)=>Math.exp(-(((x-cx)/w)**2+((y-cy)/d)**2));
  const z=.078*ridge+.095*rock(.98,-.28,.27,.39)+.062*rock(-.9,.37,.22,.21)
    -.055*rock(.48,.43,.32,.28)+.029*rock(-.34,-.03,.43,.4)
    +.010*Math.sin(6*u-3*v)*Math.cos(5*v)+.006*Math.sin(10*v+u)*Math.cos(9*u);
  return {x,y,z,r,a,ridge};
}
function projectSurface(q) {
  const {width,height,sx,sy}=dimensions;
  const k=1+.07*q.y;
  return {x:width*.5+q.x*sx*2*k, y:height*.589+q.y*sy*2*k-q.z*height};
}
function project(x,y) {return projectSurface(relief((x-10)/8,(y-8)/6));}
function pos(id) { return project(...coords(id)); }
function resize() {
  const {width,height} = canvas.getBoundingClientRect();
  const dpr = Math.min(2,window.devicePixelRatio || 1);
  canvas.width = Math.round(width*dpr); canvas.height = Math.round(height*dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  dimensions = {width,height,dpr,sx:Math.min(width*.151,height*.239),sy:height*.111};
  terrain=null; updateMapNodes(); draw(performance.now());
}
function seabed() {
  const {width:w,height:h,dpr,sx}=dimensions;
  terrain=document.createElement('canvas');
  terrain.width=canvas.width; terrain.height=canvas.height;
  const c=terrain.getContext('2d');
  c.scale(dpr,dpr);
  c.fillStyle='#000'; c.fillRect(0,0,w,h);
  const noise=(i,j)=>{const v=Math.sin(i*12.9898+j*78.233)*43758.5453;return v-Math.floor(v);};
  const known=[...state.known].map(id=>[(point(id).x-10)/8,(point(id).y-8)/6]);
  const step=w<540?1/10:1/14;
  const stroke=(a,b,t)=>{
    c.strokeStyle='rgba(169,245,172,'+Math.min(1,t*1.14)+')';
    c.lineWidth=(w<540 ? .85 : 1.18)+t*.79;
    c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke();
  };
  const vertex=(u,v)=>{
    const q=relief(u,v);
    const boundary=1.50+.045*Math.sin(q.a*4)+.065*Math.cos(q.a*3+.4)+.03*Math.sin(q.a*9);
    const outer=boundary-q.r;
    const k=noise(u,v);
    if(outer<-.032*k)return null;
    const p=projectSurface(q);
    let echo=0;
    for(const [x,y] of known)echo=Math.max(echo,1-Math.hypot(u-x,v-y)/.47);
    const slope=Math.abs(relief(u+.035,v).z-q.z)+Math.abs(relief(u,v+.035).z-q.z);
    const t=(.17+.39*q.ridge+.15*echo+8.8*slope+.13*k)*Math.min(1,Math.max(.08,outer*7+k*.28));
    return {...p,t};
  };
  for(let i=1;i<2300;i++){
    const x=noise(i,1)*w,y=noise(i,3)*h;
    const k=noise(i,2),size=k>.98?1.8:1;
    c.fillStyle='rgba(190,235,182,'+(.03+k**7*.43)+')';c.fillRect(x,y,size,size);
  }
  // Вертикальные срезы на дальней кромке скана.
  function wall(from,to,columns,rows,height) {
    let prev;
    for(let i=0;i<=columns;i++){
      const t=i/columns,a=from+(to-from)*t,r=1.27+.055*Math.sin(a*6);
      const u=r*Math.cos(a-.4363), v=r*Math.sin(a-.4363);
      const q=relief(u,v),row=[];
      for(let j=0;j<=rows;j++){
        const f=j/rows, k=noise(i,j);
        const z=height*f*(.95+.065*Math.cos(t*5)+.02*Math.sin(i))+.0015*k;
        const p=projectSurface({...q,x:q.x*(1+f*.08),y:q.y-.05*f,z:q.z+z});
        row.push(p);
        const light=.18+.16*k+.39*(i<2||i>columns-2)+.32*(1-f)**3;
        if(j && k>.04)stroke(row[j-1],p,light);
        if(prev && k>.08)stroke(prev[j],p,light*.87);
      }
      prev=row;
    }
  }
  wall(-2.61,-1.62,w<540?13:19,10,.207);
  wall(-1.48,-1.08,w<540?6:9,4,.072);
  const n=Math.ceil(1.7/step);
  let prev;
  for(let j=-n;j<=n;j++){
    const row=[];
    for(let i=-n;i<=n;i++){
      const p=vertex(i*step,j*step),left=row.at(-1),back=prev?.[i+n];
      row.push(p);
      if(!p)continue;
      if(back && left && prev[i+n-1]){
        const d=prev[i+n-1];
        c.fillStyle='#000b';c.beginPath();c.moveTo(d.x,d.y);c.lineTo(back.x,back.y);c.lineTo(p.x,p.y);c.lineTo(left.x,left.y);c.closePath();c.fill();
      }
      if(left)stroke(left,p,(left.t+p.t)/2);
      if(back)stroke(back,p,(back.t+p.t)/2);
      if(noise(i,j)>.7){
        c.fillStyle='rgba(209,255,199,'+p.t+')';c.fillRect(p.x-.9,p.y-.9,1.8,1.8);
      }
      if(p.t>.38 || !back || !left)for(let k=0;k<4;k++){
        c.fillStyle='rgba(184,242,176,'+(.12+.37*noise(i+k,j))+')';
        c.fillRect(p.x+(noise(j,k+i)-.5)*sx*.13,p.y+(noise(i,j+k)-.5)*sx*.1,1.4,1.4);
      }
    }
    prev=row;
  }
  c.globalCompositeOperation='lighter';
  c.globalAlpha=.38;
  c.filter='blur('+Math.max(1.3,dpr*1.5)+'px)';
  c.drawImage(terrain,0,0,w,h);
}
function line(a,b,color,width=1,dash=[]) {
  ctx.strokeStyle=color; ctx.lineWidth=width; ctx.setLineDash(dash); ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.setLineDash([]);
}
function ring(p,r,color,fill,width=1,ratio=1) {
  ctx.beginPath();ctx.ellipse(p.x,p.y,r,r*ratio,0,0,Math.PI*2);
  if(fill){ctx.fillStyle=fill;ctx.fill();}
  if(color){ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();}
}
function label(p,text,color,offset) {
  ctx.font=(dimensions.width<540?12:14)+'px monospace';
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
  const w=ctx.measureText(text).width+16,x=Math.max(w/2+3,Math.min(dimensions.width-w/2-3,p.x)),y=p.y+offset;
  ctx.fillStyle='#000000d6';ctx.fillRect(x-w/2,y-10,w,20);
  ctx.fillStyle=color;ctx.fillText(text,x,y);
}
function vehicle(now) {
  const p=pos(state.position), m=state.moving;
  if(m){
    const t=Math.min(1,(now-m.start)/m.duration),k=t*t*(3-2*t),b=pos(m.to);
    p.x+=(b.x-p.x)*k;p.y+=(b.y-p.y)*k;
  }
  const target=m?.to ?? state.path[1];
  ctx.save();ctx.translate(p.x,p.y);
  if(target!==undefined){
    const from=pos(state.position),to=pos(target);
    ctx.rotate(Math.atan2(to.y-from.y,to.x-from.x)+Math.PI/2);
  }
  if(dimensions.width<540)ctx.scale(.74,.74);
  ctx.beginPath();ctx.moveTo(0,-16);ctx.lineTo(14,11);ctx.lineTo(0,6);ctx.lineTo(-14,11);ctx.closePath();
  ctx.strokeStyle='#050603';ctx.lineWidth=3;ctx.stroke();
  ctx.fillStyle='#fff7d6';ctx.shadowColor='#fff5bd88';ctx.shadowBlur=6;ctx.fill();
  ctx.restore();
}
function draw(now) {
  const {width:w,height:h,sx,sy}=dimensions;
  const sonar=state.mode==='sonar', small=w<540;
  if(!terrain)seabed();
  ctx.drawImage(terrain,0,0,w,h);
  const gold='#ffe7a0',green='#ccf9c9';
  for(const e of edges) if(state.knownEdges.has(e.key)){
    const a=pos(e.a),b=pos(e.b);
    line(a,b,'#000000bc',sonar?3:5);
    line(a,b,e.blocked?'#ed7969':e.current?'#c2e9ca':sonar?'#acd6a2a3':'#d0efbf',sonar?1.2:1.8,e.blocked?[3,5]:sonar?[5,4]:[]);
    if(e.blocked){
      const x=(a.x+b.x)/2,y=(a.y+b.y)/2;
      for(const k of [-1,1])line({x:x-5,y:y-5*k},{x:x+5,y:y+5*k},'#ff877b',2.5);
    }else if(e.current)for(let i=0;i<3;i++){
      const t=(now/1900+i/3)%1;
      ring({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t},2.4,null,'#f2ffe1');
    }
  }
  if(!sonar && state.search && !state.search.done){
    for(const id of state.search.settled)ring(pos(id),13,'#a3e59699','#a6eb8e33');
    for(const [id,cost] of state.search.frontier()){
      ring(pos(id),11,gold,'#fcd69233');
      if(!small)label(pos(id),fmt(cost),gold,23);
    }
  }
  ctx.shadowBlur=10;ctx.shadowColor='#ffdf81';
  for(let i=1;i<state.path.length;i++)line(pos(state.path[i-1]),pos(state.path[i]),gold,3.5);
  ctx.shadowBlur=0;
  for(const id of state.known) {
    const p=pos(id),item=at(id);
    if(id!==state.position || state.moving)ring(p,id===0?8:sonar?3.5:5,green,'#030703',1.4);
    if(item) {
      ctx.save();ctx.translate(p.x,p.y);ctx.fillStyle=item.required?gold:'#b0d7ff';ctx.shadowColor=ctx.fillStyle;ctx.shadowBlur=12;
      ctx.beginPath();ctx.moveTo(0,-10);ctx.lineTo(9,item.required?0:7);if(item.required)ctx.lineTo(0,10);ctx.lineTo(-9,item.required?0:7);ctx.closePath();ctx.fill();ctx.restore();
      if(item.required)label(p,small?'Р'+item.id[1]:item.name,gold,24);
    }
    if(!sonar && id===state.destination && id!==state.position)ring(p,15+2*Math.sin(now/350),gold,null,2);
  }
  label(pos(0),state.position===0&&!state.moving?'Вы · судно':'Судно',green,small?-21:-26);
  if(!sonar && state.shortcut){
    const path=state.shortcut.path;
    for(let i=1;i<path.length;i++){
      const e=edgeBetween(path[i-1],path[i]);
      if(!state.knownEdges.has(e.key))line(pos(path[i-1]),pos(path[i]),'#fff2cc',2,[4,5]);
    }
    const p=project(...state.shortcut.focus);
    label(p,'?',gold,0);
  }
  if(sonar && !state.survey){
    state.items.slice(0,3).forEach((item,index)=>{
      if(item.found || state.channel===index)return;
      const p=project(...item.hint);
      ctx.setLineDash([3,5]);ring(p,small?15:23,'#d7c78caa','#0009');ctx.setLineDash([]);
      label(p,'0'+(index+1),'#d7c78c',0);
    });
  }
  if(sonar && (state.survey || !current().found || !match(state.focus,[...coords(current().node),current().depth]))){
    const item=current(),[x,y,z]=state.focus,p=project(x,y);
    if(!item.found){
      for(const reading of item.readings.slice(-8)){
        const rp=project(...reading.focus);
        ring(rp,2+reading.signal*.035,'#020502',reading.signal>65?'#ffe8a3':'#d6ba8077');
      }
    }
    if(choosing()){
      const hj=state.searches[state.channel];
      if(hj.axis!==2)for(const e of edges){
        if(state.knownEdges.has(e.key))continue;
        const minus=covered(e,hj.next(-1)),plus=covered(e,hj.next(1));
        if(!minus&&!plus)continue;
        const a=pos(e.a),b=pos(e.b);
        const color=minus&&plus?gold:minus?'#a2d9ff':'#ffe19a';
        line(a,b,'#000',4);
        line(a,b,color,1.8,[4,4]);
        label({x:(a.x+b.x)/2,y:(a.y+b.y)/2},minus&&plus?'±':minus?'−':'+',color,0);
      }
      for(const sign of [-1,1]){
        const v=probePosition(sign);
        const r=small?8:11,color=sign<0?'#a2d9ff':'#ffe19a';
        ring(v,r,color,'#100d04',1.5);
        line({x:v.x-r*.52,y:v.y},{x:v.x+r*.52,y:v.y},color,1.8);
        if(sign>0)line({x:v.x,y:v.y-r*.52},{x:v.x,y:v.y+r*.52},color,1.8);
      }
    } else {
      const f={x:p.x,y:p.y+(z-4)*(small?9:15)};
      if(z!==4)line(p,f,gold,1.4,[3,3]);
      const size=small?10:14;
      ring(f,size,'#ffe6a9','#100d0480',1.3);
      for(const d of [-1,1]){
        line({x:f.x+d*size*.65,y:f.y},{x:f.x+d*size*1.5,y:f.y},gold,1.4);
        line({x:f.x,y:f.y+d*size*.65},{x:f.x,y:f.y+d*size*1.5},gold,1.4);
      }
      ring(f,2,null,gold);
      if(!item.readings.length || state.survey)label(f,state.survey?'Разведка':'Прицел 0'+(state.channel+1),gold,small?-25:-32);
    }
  }
  if(pulse){
    const age=(now-pulse.time)/1050;
    if(age>=1)pulse=null;
    else {
      ring(project(...pulse.focus),age*sx*1.75,'rgba(203,255,190,'+(1-age)+')','rgba(149,255,137,'+(.085*(1-age))+')',1.5,sy/sx);
      ctx.globalAlpha=1-age;
      for(const edge of pulse.fresh)line(pos(edge.a),pos(edge.b),edge.blocked?'#ff826d':green,3);
      ctx.globalAlpha=1;
    }
  }
  vehicle(now);
}
function frame(now) {
  if (state.moving && now-state.moving.start>=state.moving.duration) arrived();
  if (now-lastDraw>33) { draw(now); lastDraw=now; }
  requestAnimationFrame(frame);
}
$('minus').onclick=()=>probe(-1);
$('plus').onclick=()=>probe(1);
$('scan').onclick=scan;
$('recommended').onclick=()=>selectChannel(state.channel);
$('up').onclick=()=>aim([...state.focus.slice(0,2),Math.max(0,state.focus[2]-1)]);
$('down').onclick=()=>aim([...state.focus.slice(0,2),Math.min(10,state.focus[2]+1)]);
for(const btn of document.querySelectorAll('[data-channel]'))btn.onclick=()=>selectChannel(Number(btn.dataset.channel));
$('sonar-mode').onclick=()=>setMode('sonar');
$('route-mode').onclick=()=>setMode('route');
$('destination').onchange=e=>chooseGoal(Number(e.target.value));
$('route-step').onclick=routeStep;
$('survey').onclick=()=>{
  state.focus=state.shortcut.focus;
  state.survey=true;
  scan();
};
$('collect').onpointerdown=e=>{e.preventDefault();$('collect').setPointerCapture(e.pointerId);beginCollect();};
$('collect').onpointerup=$('collect').onpointercancel=stopCollect;
$('unload').onclick=unload;
$('restart').onclick=reset;
$('again').onclick=()=>{$('result').close();reset();};
$('help').onclick=()=>$('intro').showModal();
$('result').oncancel=e=>e.preventDefault();
canvas.onclick=e=>{
  if(state.moving || routeTimer || state.ended)return;
  if(state.mode==='route'){
    if(state.shortcut && state.path.length>1){
      const p=project(...state.shortcut.focus);
      if(Math.hypot(p.x-e.offsetX,p.y-e.offsetY)<18)return explorePassage();
    }
    return message('Выбери точку маршрута');
  }
  let nearest, distance = dimensions.sx*.34;
  for(let x=0;x<=20;x++)for(let y=0;y<=16;y++){
    const p=project(x,y), d=Math.hypot(p.x-e.offsetX,p.y-e.offsetY);
    if(d<distance){nearest=[x,y,state.focus[2]];distance=d;}
  }
  if(nearest)aim(nearest);
  else message('Вне карты');
};
document.addEventListener('keydown',e=>{
  if($('intro').open || $('result').open || e.target.tagName==='SELECT')return;
  const k=e.key.toLowerCase();
  if(k==='e' || k==='у' || (e.target===$('collect') && [' ','enter'].includes(k))){
    e.preventDefault();if(!e.repeat)beginCollect();return;
  }
  const i=['arrowup','arrowright','arrowdown','arrowleft','w','d','s','a','ц','в','ы','ф'].indexOf(k);
  if(i<0)return;
  e.preventDefault();
  const to=state.position+[-5,1,5,-1][i%4];
  if(edgeBetween(state.position,to))move(to);
});
document.addEventListener('keyup',e=>{if(['e','у',' ','enter'].includes(e.key.toLowerCase()))stopCollect();});
window.addEventListener('blur',stopCollect);
reset();
new ResizeObserver(resize).observe(canvas.parentElement);
requestAnimationFrame(frame);
