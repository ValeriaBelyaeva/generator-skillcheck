import { HookeJeeves, Dijkstra } from './algorithms.js';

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
function message(text) { $('message').textContent = text; }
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
function edgeCost(edge) { return distance(point(edge.a), point(edge.b)) * (edge.current ? 1.8 : 1) * (1 + state.cargo.length * .12); }
function reveal(focus, radius = 3.5) {
  let added = 0;
  for (const node of nodes) if (Math.hypot(node.x - focus[0], node.y - focus[1]) <= radius) {
    if (!state.known.has(node.id)) added++;
    state.known.add(node.id);
  }
  for (const edge of edges) {
    const a = point(edge.a), b = point(edge.b);
    if (Math.hypot((a.x + b.x) / 2 - focus[0], (a.y + b.y) / 2 - focus[1]) <= radius) {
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
function knownGraph() {
  const result = [];
  for (const edge of edges) if (state.knownEdges.has(edge.key) && !edge.blocked) {
    const cost = edgeCost(edge);
    result.push({ from: edge.a, to: edge.b, cost }, { from: edge.b, to: edge.a, cost });
  }
  return result;
}
const current = () => state.items[state.channel];
const at = id => state.items.find(i => i.node === id && i.found && !i.collected);
const aboard = () => state.position === 0 && state.cargo.length > 0;
const fmt = n => Number(n.toFixed(1)).toLocaleString('ru');
const match = (a,b) => a && b && a.every((v,i) => v === b[i]);
const coords = id => [point(id).x, point(id).y];
const remaining = () => state.items.findIndex(i => i.required && !i.found);
const pathCost = () => state.path.slice(1).reduce((sum,id,i) => sum + edgeCost(edgeBetween(state.path[i],id)),0);

function reset() {
  clearInterval(routeTimer); routeTimer = null; stopCollect();
  state = {
    energy:240, hull:100, position:0, mode:'sonar', channel:0, focus:[...items[0].hint],
    known:new Set([0,5,10,11,12]), knownEdges:new Set(['0-5','5-10','10-11','11-12']),
    items:items.map(i => ({...i, found:false, collected:false, delivered:false, readings:[]})),
    searches:items.slice(0,3).map(i => new HookeJeeves(i.hint,1)),
    cargo:[], destination:0, search:null, path:[], scans:0, surveyScans:0, spentScan:0, spentMove:0,
    moving:null, ended:false, comparison:null, survey:false
  };
  terrain = pulse = null;
  message('Сканируй отмеченную точку, чтобы поймать первый сигнал.');
  resize(); sync();
}
function selectChannel(id) {
  state.channel = id;
  state.mode = 'sonar'; state.survey = false;
  const item = current();
  state.focus = item.found ? [...coords(item.node),item.depth] : state.searches[id].next();
  message(item.delivered ? 'Уже на судне.' : item.collected ? 'Регистратор в трюме.' : item.found ? 'Сигнал найден. Забери регистратор.' : 'Сканируй метку или выбери свою точку на карте.');
  sync();
}
function aim(focus) {
  state.focus = focus;
  const next = state.searches[state.channel].next();
  if (!state.survey && match(next,focus) && !current().found) {
    state.survey = false;
    message('Метка показывает следующую пробу метода.');
  } else if (state.survey) message('Сканируй эту точку, чтобы обновить путь.');
  else message('Своя точка. Импульс проверит сигнал и откроет проходы.');
  sync();
}
function scan() {
  if (state.ended || state.moving || loadTimer) return;
  if (state.energy < 3) return message('Разгрузи трюм на судне.');
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (Audio) { audioContext ||= new Audio(); audioContext.resume(); }
  state.energy -= 3; state.spentScan += 3; state.scans++;
  const item = current(), hj = state.searches[state.channel];
  const [x,y,z] = state.focus, target = point(item.node);
  const d = Math.hypot(x-target.x,y-target.y,(z-item.depth)*1.3);
  const signal = 100/(1+.18*d*d);
  const proposal = !state.survey && !item.found && match(hj.next(),state.focus);
  const before = state.path.length > 1 ? pathCost() : null;
  const wasSurvey = state.survey;
  const prior = item.readings.at(-1);
  item.readings.push({focus:[...state.focus],signal});
  let note;
  if (proposal) {
    const result = hj.observe(signal);
    note = result.reason;
    if (hj.phase === 'pattern') note = 'Сигнал усилился. Повтори удачное смещение.';
    else if (hj.phase === 'explore' && hj.axis === 2) note = 'Теперь проверь глубину. Чем ближе фокус к цели, тем сильнее сигнал.';
    else if (!prior) note = 'Есть отклик. Проверь соседнюю точку по X.';
    else if (prior.focus[2] !== z && prior.focus[0] === x && prior.focus[1] === y)
      note = signal > prior.signal ? 'На этой глубине сигнал сильнее.' : 'Здесь сигнал слабее. Проверь другую точку.';
  } else {
    state.surveyScans++;
    note = 'Проба сохранена. Можно вернуться к поиску.';
  }
  const added = reveal(state.focus);
  pulse = {focus:[...state.focus],time:performance.now()};
  const found = !item.found && d <= .6;
  if (found) {
    item.found = true;
    note = item.name + ' найден. Построй путь к нему.';
    if (!wasSurvey) { clearRoute(); state.destination = item.node; }
  } else if (proposal && hj.next()) state.focus = hj.next();
  else if (!proposal && !wasSurvey) note = added ? 'Открыты новые участки. Вернись к пробе или продолжай разведку.' : 'Участок уже изучен. Выбери другую точку.';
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
  message(id === state.position ? 'Выбери другую точку на карте.' : 'Построй путь или проследи расчёт по шагам.');
  sync();
}
function navigate(id) {
  chooseGoal(id);
  if (id !== state.position) buildRoute();
}
function explorePassage() {
  const a = point(state.position), b = point(state.destination);
  const focus = [Math.round((a.x+b.x)/2),Math.round((a.y+b.y)/2),state.focus[2]];
  state.mode = 'sonar'; state.survey = true; state.focus = focus;
  message('Выбери точку между проходами. После импульса маршрут пересчитается.');
  sync();
}
function startRoute() {
  state.mode = 'route';
  clearRoute();
  state.search = new Dijkstra([...state.known],knownGraph(),state.position,state.destination);
}
function routeStep() {
  if (!state.search || state.search.done) startRoute();
  const search = state.search;
  const update = search.step();
  if (!search.done) {
    message('Сначала проверяем точку с наименьшим расходом заряда.');
    state.routeInfo = point(update.id).name+' · '+(update.changes.length ? 'Уточнено: '+update.changes.map(c => point(c.to).name+' '+fmt(c.distance)).join(', ') : 'Без изменений');
  } else {
    clearInterval(routeTimer); routeTimer = null;
    state.path = search.path();
    if (search.found) {
      const cost = pathCost(), old = state.comparison;
      state.routeInfo = old !== null ? 'Было '+fmt(old)+' · импульс 3 · '+(old-cost>3 ? 'экономия '+fmt(old-cost-3) : 'без экономии') : 'Участков до цели: '+(state.path.length-1);
      message(cost > state.energy ? 'Не хватает заряда. Разведай другой проход.' :
        old !== null ? (cost < old ? 'Нашёлся более короткий путь.' : 'Новые данные не сократили путь.') :
        'Можно плыть или поискать короткий проход.');
    } else {
      state.routeInfo = 'Нет известного прохода';
      message('Просканируй разрыв между открытыми участками.');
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
  if (!edge || !state.knownEdges.has(edge.key)) return message('Сначала открой проход сонаром.');
  if (edge.blocked) {
    state.hull = Math.max(0,state.hull-15); state.energy -= 2; state.spentMove += 2;
    message('Столкновение. Корпус −15%, заряд −2.'); tone(90,.25); sync(); checkEnergy(); return;
  }
  const cost = edgeCost(edge);
  if (state.energy < cost) return message('На этот переход не хватает заряда.');
  state.mode = 'route'; state.survey = false;
  state.energy -= cost; state.spentMove += cost;
  state.moving = {from:state.position,to,start:performance.now(),duration:edge.current?1000:590};
  message(edge.current ? 'Встречное течение увеличивает расход.' : 'Идём к точке «'+point(to).name+'».');
  sync();
}
function arrived() {
  state.position = state.moving.to; state.moving = null;
  if (state.path[1] === state.position) state.path.shift();
  else { state.path = []; state.destination = state.position; }
  state.search = null;
  const item = at(state.position);
  state.routeInfo = 'Участков до цели: '+Math.max(0,state.path.length-1);
  message(aboard() ? 'Груз можно передать на судно.' :
    item && state.cargo.length < 2 ? (item.required ? 'Регистратор рядом. Удерживай кнопку погрузки.' : 'Образец займёт место в трюме. Можно плыть дальше.') :
    state.path.length > 1 ? 'Следующий участок — '+point(state.path[1]).name+'.' :
    state.cargo.length === 2 ? 'Трюм полон. Вернись на судно.' : 'Ты у точки «'+point(state.position).name+'».');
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
    message(state.cargo.length === 2 ? 'Трюм полон. Вернись на судно.' : 'Груз на борту. Можно взять ещё один или вернуться.');
    sync(); checkEnergy();
  },40);
}
function unload() {
  for (const id of state.cargo) state.items.find(i => i.id === id).delivered = true;
  state.cargo = []; clearRoute(); tone(700,.25);
  if (state.items.filter(i => i.required && i.delivered).length === 3) { sync(); return end(true); }
  if (remaining() >= 0) selectChannel(remaining()); else chooseGoal(preferredGoal());
  message('Груз доставлен. Заряд на следующий рейс остался прежним.');
  sync(); checkEnergy();
}
function checkEnergy() {
  if (state.ended || state.moving) return;
  if (state.hull <= 0) return end(false,'Корпус разрушен.');
  if (!aboard() && state.energy < 3 && !edges.some(e => !e.blocked && state.knownEdges.has(e.key) && [e.a,e.b].includes(state.position) && edgeCost(e) <= state.energy)) end(false,'Не хватило заряда на возвращение.');
}
function end(won,why) {
  state.ended = true; clearInterval(routeTimer); stopCollect();
  $('result-title').textContent = won ? 'Все регистраторы спасены' : 'Связь потеряна';
  $('result-text').textContent = won ? 'Данные станции доставлены на судно.' : why;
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
  if (state.moving || routeTimer) {
    action('next',state.moving ? 'В пути…' : 'Расчёт пути…');
    $('next').disabled = true; return;
  }
  $('next').disabled = false;
  if (sonar) {
    if (current().found && !state.survey && match(state.focus,[...coords(current().node),current().depth])) {
      if (current().collected) {
        if (state.cargo.length) action('next','Вернуться на судно',home);
        else if (next >= 0) action('next','Искать следующий сигнал',continueSearch);
        else action('next','К найденному грузу',() => navigate(preferredGoal()));
      } else if (current().node === state.position && canLoad) action('collect');
      else if (state.cargo.length === 2) action('next','Вернуться на судно',home);
      else action('next','Проложить путь',() => navigate(current().node));
      if (next >= 0 && !current().collected && state.cargo.length<2) action('secondary','Искать следующий сигнал',continueSearch);
    } else {
      action('scan');
      $('scan-label').textContent = state.survey ? 'Разведать' : 'Сканировать';
      if (state.survey) action('secondary','Назад к маршруту',() => setMode('route'));
    }
  } else if (aboard()) {
    action('unload');
    if (path.length > 1) action('secondary','Продолжить путь',go);
  } else if (canLoad && path.length>1 && !item.required) {
    action('travel','Плыть дальше · '+fmt(edgeCost(edgeBetween(path[0],path[1])))+' ⚡',go);
    action('collect');
  } else if (canLoad && (goal === state.position || path.length > 1)) {
    action('collect');
    if (path.length > 1) action('secondary','Пропустить и плыть дальше',go);
    else if (!item.required) action('secondary','Продолжить поиск',() => selectChannel(next < 0 ? state.channel : next));
  } else if (path.length > 1) {
    action('travel','Плыть дальше · '+fmt(edgeCost(edgeBetween(path[0],path[1])))+' ⚡',go);
    if (state.cargo.length && goal !== 0) action('secondary','Вернуться на судно',home);
  } else if (state.search?.done && !state.search.found) {
    action('next','Разведать проход',explorePassage);
  } else if (goal !== state.position && !state.search) {
    action('next',goal === 0 ? 'Путь к судну' : 'Проложить путь',buildRoute);
    if (state.cargo.length < 2 && next >= 0) action('secondary','Искать следующий сигнал',continueSearch);
  } else if (state.search && !state.search.done) {
    action('next','Завершить расчёт',() => { routeTimer=setInterval(routeStep,155); routeStep(); });
  } else if (state.cargo.length) action('next','Вернуться на судно',home);
  else if (next >= 0) action('next','К сонару',continueSearch);
  else action('next','К найденному грузу',() => navigate(preferredGoal()));
}
function sync() {
  const sonar = state.mode === 'sonar', busy = !!(state.moving || routeTimer);
  const item = current(), hj = state.searches[state.channel], readings = item.readings;
  const last = readings.at(-1), previous = readings.at(-2);
  const count = state.items.filter(i=>i.delivered && i.required).length;
  document.querySelector('.workspace').classList.toggle('routing',!sonar);
  $('energy').textContent = fmt(Math.max(0,state.energy));
  $('battery').style.width = Math.max(0,state.energy/2.4)+'%';
  $('energy').classList.toggle('low',state.energy<40);
  $('hull').textContent = state.hull+'%'; $('hull').classList.toggle('low',state.hull<35);
  $('score').textContent = count+' из 3';
  $('delivered').replaceChildren(...[0,1,2].map(n=>{const bar=document.createElement('i'); if(n<count) bar.className='done'; return bar;}));
  $('cargo-count').textContent = state.cargo.length+' / 2';
  $('cargo').textContent = state.cargo.map(id=>state.items.find(i=>i.id===id).name).join(' · ');
  $('coverage').textContent = 'Карта '+Math.round(state.knownEdges.size/edges.length*100)+'%';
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
  $('signal').textContent = last ? fmt(last.signal)+'%' : '— %';
  const change = previous ? last.signal-previous.signal : 0;
  $('delta').textContent = previous ? (change>0?'+':'')+fmt(change)+' п.п.' : '';
  $('last-depth').textContent = last ? 'Замер на глубине '+fmt(last.focus[2]) : '';
  $('delta').classList.toggle('negative',change<0);
  $('depth').textContent = fmt(state.focus[2]);
  $('level').style.left = state.focus[2]*10+'%';
  $('up').disabled = state.focus[2]<=0; $('down').disabled = state.focus[2]>=10;
  const suggested = !state.survey && !item.found && match(hj.next(),state.focus);
  const located = item.found && match(state.focus,[...coords(item.node),item.depth]);
  $('recommended').hidden = state.survey || suggested || located;
  $('recommended').textContent = item.found ? 'К цели' : 'К пробе';
  const phase = hj.phase==='base' ? 'Первая проба' : hj.phase==='pattern' ? 'По образцу' : ['X','Y','Глубина'][hj.axis]+(hj.sign>0?' +':' −')+fmt(hj.stepSize);
  $('probe').textContent = suggested ? phase+'  ·  X '+fmt(state.focus[0])+'  Y '+fmt(state.focus[1]) : located ? item.name : 'X '+fmt(state.focus[0])+'  Y '+fmt(state.focus[1]);
  if (!sonar) {
    const dest = $('destination');
    const order = id => at(id)?.required ? 0 : id===0 ? 1 : at(id) ? 2 : 3;
    dest.replaceChildren(...[...state.known].sort((a,b)=>order(a)-order(b)||a-b).map(id=>
      new Option((at(id)?.name || point(id).name)+(state.position===id?' · здесь':''),id)));
    dest.value = state.destination; dest.disabled = busy;
    const search = state.search, ready = state.path.length>1, running = search && !search.done;
    $('route-step').disabled = busy || state.destination===state.position;
    $('route-step').textContent = running?'Ещё шаг':'По шагам';
    $('route-step').hidden = state.destination===state.position || !!routeTimer;
    $('cost-label').textContent = running ? 'Минимум до точки' : 'Расход до цели';
    $('cost').textContent = ready ? fmt(pathCost())+' ⚡' : running ? fmt(search.distance.get(search.current))+' ⚡' : '—';
    $('route-status').textContent = ready || search ? state.routeInfo : state.destination===state.position ? point(state.position).name : 'Из точки «'+point(state.position).name+'»';
    $('frontier').replaceChildren(...(running ? search.frontier().slice(0,3) : []).map(([id,cost])=>{
      const s=document.createElement('span');s.textContent=point(id).name+' · '+fmt(cost);return s;
    }));
    $('survey').hidden = !ready || busy;
    $('survey').textContent = 'Разведать проход · 3 ⚡';
  }
  controls(); updateMapNodes(); draw(performance.now());
}
function setMode(mode) {
  if (mode === state.mode) return;
  if (mode === 'sonar') {
    if (state.path.length>1) explorePassage();
    else selectChannel(current().found && remaining()>=0 ? remaining() : state.channel);
  } else if (state.survey || state.path.length>1 || state.search) {
    state.mode='route'; state.survey=false;
    message('Выбери цель или следуй проложенному пути.'); sync();
  } else chooseGoal(preferredGoal());
}
function updateMapNodes() {
  $('map-nodes').replaceChildren(...[...state.known].map(id=>{
    const node=point(id), p=project(node.x,node.y);
    const button=document.createElement('button');
    button.className='node'; button.style.left=p.x+'px'; button.style.top=p.y+'px';
    button.title=at(id)?.name || node.name;
    button.setAttribute('aria-label','Выбрать: '+button.title);
    button.disabled=!!(state.moving || routeTimer);
    button.onclick=()=>state.mode==='sonar' ? aim([...coords(id),state.focus[2]]) : chooseGoal(id);
    return button;
  }));
}
function project(x,y) {
  const {width,height,sx,sy} = dimensions;
  return {x:width/2+((x-10)/4-(y-8)/3)*sx, y:height*.555+((x-10)/4+(y-8)/3)*sy};
}
function pos(id) { return project(...coords(id)); }
function resize() {
  const {width,height} = canvas.getBoundingClientRect();
  const dpr = Math.min(2,window.devicePixelRatio || 1);
  canvas.width = Math.round(width*dpr); canvas.height = Math.round(height*dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  dimensions = {width,height,dpr,sx:width*.098,sy:height*.081};
  terrain=null; updateMapNodes(); draw(performance.now());
}
function seabed() {
  const {width:w,height:h,dpr,sx,sy}=dimensions;
  terrain=document.createElement('canvas');
  terrain.width=canvas.width; terrain.height=canvas.height;
  const c=terrain.getContext('2d');
  c.scale(dpr,dpr);
  c.fillStyle='#061826'; c.fillRect(0,0,w,h);
  const known=[...state.known].map(pos);
  const peaks=[[-.03,.49,.21,.23,.26],[.17,.77,.13,.16,.17],[.36,1.08,.24,.21,.21],
    [.76,.26,.15,.13,.19],[.94,.39,.2,.17,.27],[.63,.98,.17,.18,.16],
    [.88,.83,.18,.23,.25],[.43,.2,.19,.16,.09],[.19,.4,.12,.13,.1],[.63,.66,.12,.11,.08]];
  const density=Math.max(7,Math.round(w/95));
  const rows=Math.ceil(h*1.35/(density*.56)),cols=Math.ceil(w/density)+4;
  let previous;
  for(let j=0;j<=rows;j++){
    const row=[];
    for(let i=0;i<cols;i++){
      const x=(i-2+(j%2)*.5)*density, y=j*density*.56;
      const u=x/w,v=y/h;
      let z=0;
      for(const [a,b,rx,ry,r] of peaks) z+=r*Math.exp(-(((u-a)/rx)**2+((v-b)/ry)**2)*1.65);
      const n=Math.sin(27*u+13*v)*.16+Math.sin(63*u-8*v)*.1+Math.cos(81*v+30*u)*.08+Math.sin(139*u+127*v)*.042;
      z=Math.max(.004,z*(1+n)+.009*Math.sin(16*u+12*v)+.006*Math.sin(32*v-13*u));
      const py=y-z*h;
      let light=0;
      for(const p of known) light=Math.max(light,1-Math.hypot((p.x-x)/sx,(p.y-py)/sy)/2);
      row.push({x,y:py,z,light});
    }
    if(previous) for(let i=1;i<cols;i++){
      const a=previous[i-1],b=previous[i],d=row[i-1],e=row[i];
      const intensity=Math.min(1,.085+a.z*2.7+.26*a.light);
      const lum=Math.max(0,Math.min(1,a.z*2.7+(b.z-a.z)*6+.35*a.light));
      c.fillStyle='rgb('+Math.round(5+lum*7)+','+Math.round(22+lum*44)+','+Math.round(37+lum*55)+')';
      c.strokeStyle='rgba(68,177,204,'+intensity+')';c.lineWidth=.68;
      c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.lineTo(e.x,e.y);c.lineTo(d.x,d.y);c.closePath();c.fill();
      c.beginPath();c.moveTo(a.x,a.y);c.lineTo(d.x,d.y);c.lineTo(e.x,e.y);c.stroke();
      c.strokeStyle='rgba(57,154,187,'+intensity*.55+')';
      c.beginPath();c.moveTo(j%2?d.x:e.x,j%2?d.y:e.y);c.lineTo(j%2?b.x:a.x,j%2?b.y:a.y);c.stroke();
    }
    previous=row;
  }
  const shade=c.createRadialGradient(w*.49,h*.51,0,w*.5,h*.5,Math.max(w,h)*.69);
  shade.addColorStop(0,'#05142100');shade.addColorStop(.58,'#04111f18');shade.addColorStop(1,'#030e1bd9');
  c.fillStyle=shade;c.fillRect(0,0,w,h);
  const fade=c.createLinearGradient(0,0,0,h);
  fade.addColorStop(0,'#051321f5');fade.addColorStop(.27,'#06152300');fade.addColorStop(.76,'#06152300');fade.addColorStop(1,'#061523ed');
  c.fillStyle=fade;c.fillRect(0,0,w,h);
  for(let i=1;i<850;i++){
    c.fillStyle='rgba(150,220,245,'+(.085+.23*(i%13)/13)+')';
    c.fillRect((.5+.5*Math.sin(i*117.34))*w,(.5+.5*Math.sin(i*31.317))*h,1.2,1.2);
  }
  for(let x=0;x<=4;x++) for(let y=0;y<=4;y++){
    const p=project(2+x*4,2+y*3);
    c.fillStyle='#7faec557'; c.fillRect(p.x-3,p.y,7,1);c.fillRect(p.x,p.y-3,1,7);
  }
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
  ctx.font='600 '+(dimensions.width<540?12:14)+'px -apple-system,Arial,sans-serif';
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
  const w=ctx.measureText(text).width+16,x=Math.max(w/2+3,Math.min(dimensions.width-w/2-3,p.x)),y=p.y+offset;
  ctx.fillStyle='#061522e8';ctx.beginPath();ctx.roundRect(x-w/2,y-12,w,24,5);ctx.fill();
  ctx.fillStyle=color;ctx.fillText(text,x,y);
}
function vehicle(now) {
  const p=pos(state.position), m=state.moving;
  if(m){
    const t=Math.min(1,(now-m.start)/m.duration),k=t*t*(3-2*t),b=pos(m.to);
    p.x+=(b.x-p.x)*k;p.y+=(b.y-p.y)*k;
  }
  ctx.save();ctx.translate(p.x,p.y-9+Math.sin(now/600)*1.7);
  if(dimensions.width<540)ctx.scale(.72,.72);
  ctx.rotate(.17);
  const beam=ctx.createLinearGradient(10,0,120,0);
  beam.addColorStop(0,'#9bfff97a');beam.addColorStop(1,'#6adcf300');
  ctx.beginPath();ctx.moveTo(14,-2);ctx.lineTo(120,-25);ctx.lineTo(120,35);ctx.lineTo(14,3);ctx.fillStyle=beam;ctx.fill();
  ctx.shadowColor='#40f3ff';ctx.shadowBlur=15;
  ctx.fillStyle='#4ee2e5';ctx.fillRect(-21,-5,9,10);
  ctx.fillStyle='#143d50';ctx.fillRect(-25,-8,5,16);ctx.fillRect(-8,-13,12,6);
  ctx.fillStyle='#baf9ff';ctx.fillRect(-7,-14,10,3);ctx.fillRect(-23,-7,2,14);
  ctx.shadowBlur=0;
  const paint=ctx.createLinearGradient(0,-10,0,10);
  paint.addColorStop(0,'#d7ffff');paint.addColorStop(.45,'#6de9e6');paint.addColorStop(.52,'#30b3c2');paint.addColorStop(1,'#15618a');
  ring({x:0,y:0},19,'#051421',paint,1.4,.54);
  ring({x:9,y:-1},6,'#a5eff1','#082636',1.8);
  ring({x:10,y:-2},2,null,'#8eefff');
  ctx.fillStyle='#1d596c';for(let x=-12;x<=-4;x+=4)ctx.fillRect(x,-4,2,7);
  ctx.fillStyle='#d5ffff';ctx.fillRect(17,-2,4,4);
  ctx.restore();
}
function drawWave(now) {
  const el=$('wave'), c=el.getContext('2d'), w=el.clientWidth,h=el.clientHeight;
  if(!w || !h)return;
  if(el.width!==w*2 || el.height!==h*2){el.width=w*2;el.height=h*2;c.scale(2,2);}
  c.clearRect(0,0,w,h);
  const data=current().readings;
  for(const [index,color] of [[-2,'#7896ad70'],[-1,'#61ebe7']]){
    const sample=data.at(index);if(!sample && index===-2)continue;
    const strength=sample?sample.signal/100:0;
    c.beginPath();
    for(let x=0;x<=w;x++){
      const t=x/w,amp=Math.exp(-((t-.52)**2)*32);
      const y=h*.635+(Math.sin(x*.29-now*.003)+.35*Math.cos(x*.47-now*.004))*(1+amp*(sample?strength*h*.19:3))+Math.sin(x*.103+now*.002)*1.5;
      c.lineTo(x,y);
    }
    c.strokeStyle=color;c.shadowColor=color;c.shadowBlur=index===-1?6:0;c.lineWidth=1.6;c.stroke();c.shadowBlur=0;
  }
}
function draw(now) {
  const {width:w,height:h,sx,sy}=dimensions;
  const sonar=state.mode==='sonar', small=w<540;
  if(!terrain)seabed();
  ctx.drawImage(terrain,0,0,w,h);
  const orange='#ffc078',cyan='#79f5ef';
  for(const e of edges) if(state.knownEdges.has(e.key)){
    const a=pos(e.a),b=pos(e.b);
    line(a,b,'#041522b5',6);
    line(a,b,e.blocked?'#fc857e99':e.current?'#76aeff':'#55b6c4',2,e.blocked?[3,5]:[]);
    if(e.blocked){
      const x=(a.x+b.x)/2,y=(a.y+b.y)/2;
      for(const k of [-1,1])line({x:x-5,y:y-5*k},{x:x+5,y:y+5*k},'#ff877b',2.5);
    }else if(e.current)for(let i=0;i<3;i++){
      const t=(now/1900+i/3)%1;
      ring({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t},2.4,null,'#d4ecff');
    }
  }
  if(!sonar && state.search && !state.search.done){
    for(const id of state.search.settled)ring(pos(id),13,'#5de3db88','#68efe73b');
    for(const [id,cost] of state.search.frontier()){
      ring(pos(id),11,orange,'#ffb35833');
      if(!small)label(pos(id),fmt(cost),orange,23);
    }
  }
  ctx.shadowBlur=10;ctx.shadowColor='#ffad42';
  for(let i=1;i<state.path.length;i++)line(pos(state.path[i-1]),pos(state.path[i]),orange,3.5);
  ctx.shadowBlur=0;
  for(const id of state.known) {
    const p=pos(id),item=at(id);
    ring(p,id===0?10:5.5,cyan,'#092335',1.8);
    ring(p,2,null,cyan);
    if(item) {
      ctx.save();ctx.translate(p.x,p.y);ctx.fillStyle=item.required?orange:'#dca5ff';ctx.shadowColor=ctx.fillStyle;ctx.shadowBlur=12;
      ctx.beginPath();ctx.moveTo(0,-10);ctx.lineTo(9,item.required?0:7);if(item.required)ctx.lineTo(0,10);ctx.lineTo(-9,item.required?0:7);ctx.closePath();ctx.fill();ctx.restore();
      if(item.required)label(p,small?'Р'+item.id[1]:item.name,orange,24);
    }
    if(!sonar && id===state.destination && id!==state.position)ring(p,15+2*Math.sin(now/350),orange,null,2);
  }
  label(pos(0),'Судно',cyan,small?-24:-34);
  if(sonar && (state.survey || !current().found || !match(state.focus,[...coords(current().node),current().depth]))){
    const item=current(),[x,y,z]=state.focus,p=project(x,y),r=Math.max(32,sx*.98),ratio=Math.min(.85,sy/sx);
    if(!item.found){
      const hint=project(...item.hint);
      ctx.setLineDash([4,6]);ring(hint,r*1.32,'#ffbc738f','#ffc2780a',1.3,ratio);ctx.setLineDash([]);
      for(const reading of item.readings.slice(-8)){
        const rp=project(...reading.focus);
        ring(rp,2+reading.signal*.035,'#071624',reading.signal>65?'#ffbf6a':'#d99d6688');
      }
    }
    const f={x:p.x,y:p.y+(z-4)*(small?5:9)};
    const grad=ctx.createRadialGradient(f.x,f.y,0,f.x,f.y,r);
    grad.addColorStop(0,'#ffb76332');grad.addColorStop(1,'#ffbe7900');
    ring(f,r,null,grad);
    if(z!==4)line(p,f,orange,1.5,[3,3]);
    ring(f,16+((now/65)%24),'rgba(255,191,113,'+(.65*(1-(now/65)%24/24))+')',null,1.3);
    ring(f,15,orange,'#2e2418aa',1.7);
    for(const d of [-1,1]){
      line({x:f.x+d*9,y:f.y},{x:f.x+d*23,y:f.y},orange,1.6);
      line({x:f.x,y:f.y+d*9},{x:f.x,y:f.y+d*23},orange,1.6);
    }
    ring(f,3,null,orange);
    if(!item.found || state.survey)label(f,state.survey?'Разведка':'Сигнал 0'+(state.channel+1),orange,-37);
  }
  if(sonar)drawWave(now);
  if(pulse){
    const age=(now-pulse.time)/1050;
    if(age>=1)pulse=null;
    else ring(project(...pulse.focus),age*sx*1.5,'rgba(91,240,235,'+(1-age)+')','#75f9f209',2,sy/sx);
  }
  vehicle(now);
}
function frame(now) {
  if (state.moving && now-state.moving.start>=state.moving.duration) arrived();
  if (now-lastDraw>33) { draw(now); lastDraw=now; }
  requestAnimationFrame(frame);
}
$('scan').onclick=scan;
$('recommended').onclick=()=>selectChannel(state.channel);
$('up').onclick=()=>aim([...state.focus.slice(0,2),Math.max(0,state.focus[2]-1)]);
$('down').onclick=()=>aim([...state.focus.slice(0,2),Math.min(10,state.focus[2]+1)]);
for(const btn of document.querySelectorAll('[data-channel]'))btn.onclick=()=>selectChannel(Number(btn.dataset.channel));
$('sonar-mode').onclick=()=>setMode('sonar');
$('route-mode').onclick=()=>setMode('route');
$('destination').onchange=e=>chooseGoal(Number(e.target.value));
$('route-step').onclick=routeStep;
$('survey').onclick=explorePassage;
$('collect').onpointerdown=e=>{e.preventDefault();$('collect').setPointerCapture(e.pointerId);beginCollect();};
$('collect').onpointerup=$('collect').onpointercancel=stopCollect;
$('unload').onclick=unload;
$('restart').onclick=reset;
$('again').onclick=()=>{$('result').close();reset();};
$('help').onclick=()=>$('intro').showModal();
$('result').oncancel=e=>e.preventDefault();
canvas.onclick=e=>{
  if(state.moving || routeTimer || state.ended)return;
  if(state.mode==='route')return message('Выбери отмеченную точку или цель в списке.');
  const {width,height,sx,sy}=dimensions;
  const a=(e.offsetX-width/2)/sx,b=(e.offsetY-height*.555)/sy;
  const x=Math.round(10+2*(a+b)),y=Math.round(8+1.5*(b-a));
  if(x<0 || x>20 || y<0 || y>16)return message('За пределами района поиска.');
  aim([x,y,state.focus[2]]);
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
