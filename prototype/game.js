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

function point(id) { return nodes[id]; }
function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function project(x, y, z = 0) {
  const { width, height, scale } = dimensions;
  return { x: width / 2 + (x - 11 - (y - 8)) * scale, y: height / 2 + (x - 11 + y - 8) * scale * .46 - z * scale * .32 };
}
function unproject(x, y) {
  const { width, height, scale } = dimensions;
  const a = (x - width / 2) / scale;
  const b = (y - height / 2) / (scale * .46);
  return [Math.round((a + b) / 2 + 11), Math.round((b - a) / 2 + 8), state.focus[2]];
}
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
  if (added) clearRoute();
  return added;
}
function clearRoute() {
  clearInterval(routeTimer); routeTimer = null;
  state.search = null;
  state.path = [];
}
function reset() {
  clearInterval(routeTimer); clearInterval(loadTimer); loadTimer = null;
  state = {
    energy: 240, hull: 100, position: 0, mode: 'sonar', channel: 0, focus: [8, 6, 4],
    known: new Set([0, 5, 10, 11, 12]), knownEdges: new Set(['0-5', '5-10', '10-11', '11-12']),
    items: items.map(i => ({ ...i, found: false, collected: false, delivered: false })),
    searches: items.slice(0, 3).map(i => new HookeJeeves(i.hint, 1)),
    cargo: [], destination: 0, search: null, path: [], scans: 0, surveyScans: 0, moves: 0,
    spentScan: 0, spentMove: 0, lastSignal: null, moving: null, ended: false, tutorial: 0,
    startedAt: performance.now(), expanded: 0, routePlans: 0, loading: 0
  };
  pulse = null;
  $('signal').textContent = '—'; $('signal-fill').style.width = '0%'; $('signal-delta').textContent = '';
  $('route-status').textContent = 'Выбери известную точку на карте.';
  $('scan-explanation').textContent = 'Один импульс уточняет сигнал и раскрывает проходы.';
  message('Сначала измерь сигнал: нажми «Сканировать».');
  sync(); resize();
  document.querySelector('.instruments').scrollTop = 0;
}
function setMode(mode) { state.mode = mode; sync(); }
function recommended() {
  const next = state.searches[state.channel].next();
  if (next) { state.focus = next; setMode('sonar'); sync(); }
}
function scan() {
  if (state.ended || state.moving) return;
  if (state.energy < 3) { end(false, 'Заряда не хватило на возвращение.'); return; }
  state.energy -= 3; state.spentScan += 3; state.scans++;
  const item = state.items[state.channel];
  const target = point(item.node);
  const d = Math.hypot(state.focus[0] - target.x, state.focus[1] - target.y, (state.focus[2] - item.depth) * 1.3);
  const signal = 100 / (1 + .18 * d * d);
  const delta = state.lastSignal === null ? 0 : signal - state.lastSignal;
  $('signal').textContent = `${signal.toFixed(1)}%`;
  $('signal-fill').style.width = `${signal}%`;
  $('signal-delta').textContent = state.lastSignal === null ? '' : `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}`;
  state.lastSignal = signal;
  const hj = state.searches[state.channel];
  const next = hj.next();
  let report;
  if (!item.found && next && next.every((v, i) => Math.abs(v - state.focus[i]) < .02)) {
    report = hj.observe(signal).reason;
  } else {
    state.surveyScans++;
    report = 'Разведочный импульс. Пробы метода сохранены, карта уточнена.';
  }
  const added = reveal(state.focus);
  if (d <= .6 && !item.found) {
    item.found = true;
    report = `${item.name}: координаты определены. Теперь подними его и вернись на судно.`;
    tone(720, .3);
  } else tone(260 + signal * 2, .2);
  pulse = { focus: [...state.focus], time: performance.now() };
  message(`${report}${added ? ` Новых участков: ${added}.` : ' Новых проходов нет.'}`);
  state.tutorial = Math.max(state.tutorial, item.found ? 2 : 1);
  sync(); checkEnergy();
}
function selectChannel(channel) {
  state.channel = channel; state.lastSignal = null;
  $('signal').textContent = '—'; $('signal-delta').textContent = ''; $('signal-fill').style.width = '0%';
  const item = state.items[channel];
  state.focus = item.found ? [point(item.node).x, point(item.node).y, item.depth] : state.searches[channel].next();
  state.mode = 'sonar'; sync();
}
function knownGraph() {
  const result = [];
  for (const edge of edges) if (state.knownEdges.has(edge.key) && !edge.blocked) {
    const cost = edgeCost(edge);
    result.push({ from: edge.a, to: edge.b, cost }, { from: edge.b, to: edge.a, cost });
  }
  return result;
}
function startRoute() {
  clearRoute();
  state.search = new Dijkstra([...state.known], knownGraph(), state.position, state.destination);
  state.routePlans++;
  state.mode = 'route';
}
function routeStep() {
  if (state.ended || state.moving) return;
  if (!state.search || state.search.done || state.search.source !== state.position || state.search.target !== state.destination) startRoute();
  const update = state.search.step(); state.expanded++;
  if (update.id !== undefined) {
    const improved = update.changes.map(c => `${point(c.to).name}: ${c.distance.toFixed(1)}`).join('; ');
    $('route-status').textContent = `Ближайшая точка — ${point(update.id).name}, цена ${update.cost.toFixed(1)}.${improved ? ` Уточнили: ${improved}.` : ''}`;
  }
  if (state.search.done) {
    clearInterval(routeTimer); routeTimer = null;
    state.path = state.search.path();
    if (state.search.found) {
      const cost = state.search.distance.get(state.destination);
      $('route-status').textContent = state.position === state.destination ? 'Аппарат уже в этой точке.' : `Путь найден: ${cost.toFixed(1)} заряда, ${state.path.length - 1} участков. Только по известным проходам.`;
      if (cost > state.energy) message('На этот путь не хватает заряда. Разведай более короткий проход или возвращайся.');
      else message('Жёлтая линия — найденный путь. «Пройти участок» перемещает аппарат до следующего прохода.');
    } else {
      $('route-status').textContent = 'Известного пути нет. Просканируй разрыв между проходами.';
      message('Дейкстра не использует скрытую карту: неизвестный проход сначала надо открыть сонаром.');
    }
  }
  sync();
}
function routeAuto() {
  if (state.ended || state.moving) return;
  startRoute(); routeStep();
  if (!state.search.done) routeTimer = setInterval(routeStep, 130);
}
function move(to) {
  if (state.ended || state.moving || loadTimer) return;
  const edge = edgeBetween(state.position, to);
  if (!edge) { message('Выбери соседний проход или следуй проложенному пути.'); return; }
  if (!state.knownEdges.has(edge.key)) { message('Проход ещё не обследован. Наведи сонар между этими точками.'); return; }
  if (edge.blocked) {
    state.hull = Math.max(0, state.hull - 15); state.energy -= 2;
    message('Здесь обломки. Корпус повреждён; путь надо обойти.'); tone(90, .25); sync(); checkEnergy(); return;
  }
  const cost = edgeCost(edge);
  if (state.energy < cost) { message('Для этого участка не хватает заряда. Найди более короткий путь.'); return; }
  state.energy -= cost; state.spentMove += cost; state.moves++;
  state.moving = { from: state.position, to, start: performance.now(), duration: 700 + (edge.current ? 500 : 0), current: edge.current };
  clearInterval(routeTimer); routeTimer = null;
  message(edge.current ? 'Встречное течение. Расход на этом участке выше.' : `Идём: ${point(to).name}.`);
  sync();
}
function travel() {
  if (state.path.length > 1 && state.path[0] === state.position) move(state.path[1]);
  else move(state.destination);
}
function availableItem() { return state.items.find(i => i.node === state.position && i.found && !i.collected && !i.delivered); }
function beginCollect() {
  const item = availableItem();
  if (!item || state.cargo.length >= 2 || state.moving || state.ended || loadTimer) return;
  state.loading = 0;
  message('Удерживай «Поднять груз», пока манипулятор закрепляет находку.');
  loadTimer = setInterval(() => {
    state.loading += .08;
    $('loading-fill').style.width = `${Math.min(1, state.loading) * 100}%`;
    if (state.loading >= 1) {
      clearInterval(loadTimer); loadTimer = null;
      item.collected = true; state.cargo.push(item.id); state.loading = 0;
      clearRoute(); tone(560, .2);
      message(`${item.name} в трюме. ${state.cargo.length === 2 ? 'Трюм полон. Вернись на судно для разгрузки.' : 'Можно продолжить сбор или вернуться.'}`);
      state.tutorial = 3; sync();
    }
  }, 100);
}
function stopCollect() { clearInterval(loadTimer); loadTimer = null; state.loading = 0; $('loading-fill').style.width = '0%'; }
function unload() {
  if (state.position !== 0 || !state.cargo.length || state.moving) return;
  for (const id of state.cargo) state.items.find(i => i.id === id).delivered = true;
  state.cargo = []; clearRoute(); tone(650, .2);
  message('Груз на судне. Заряд не пополняется: оцени, хватит ли его на следующий рейс.');
  sync();
  if (state.items.filter(i => i.required && i.delivered).length === 3) end(true);
}
function checkEnergy() {
  if (state.ended) return;
  if (state.hull <= 0) end(false, 'Корпус не выдержал столкновений.');
  else if (state.energy <= .01 && !state.moving && !(state.position === 0 && state.cargo.length)) end(false, 'Заряд закончился до возвращения.');
}
function end(won, why = '') {
  state.ended = true; clearInterval(routeTimer); stopCollect();
  const required = state.items.filter(i => i.required && i.delivered).length;
  const optional = state.items.filter(i => !i.required && i.delivered).length;
  $('result-title').textContent = won ? 'Данные спасены' : 'Связь с аппаратом потеряна';
  $('result-text').textContent = won ? `Все три регистратора доставлены. ${optional ? `Дополнительно поднято образцов: ${optional}.` : 'Аппарат вернулся на судно.'}` : `${why} Доставлено регистраторов: ${required} из 3.`;
  const stats = [['Сканирований', state.scans], ['Из них разведочных', state.surveyScans], ['Потрачено на сонар', state.spentScan], ['Потрачено на движение', state.spentMove.toFixed(1)], ['Осталось заряда', Math.max(0, state.energy).toFixed(1)], ['Время экспедиции', `${Math.floor((performance.now() - state.startedAt) / 60000)} мин`]];
  $('result-stats').replaceChildren(...stats.flatMap(([label, value]) => { const dt = document.createElement('dt'); dt.textContent = label; const dd = document.createElement('dd'); dd.textContent = value; return [dt, dd]; }));
  $('result').showModal(); sync();
}
function sync() {
  $('energy').textContent = Math.max(0, state.energy).toFixed(0);
  $('energy-meter').value = Math.max(0, state.energy);
  $('hull').textContent = `${state.hull}%`;
  $('delivered').textContent = `${state.items.filter(i => i.required && i.delivered).length} / 3`;
  $('coverage').textContent = `Проходы раскрыты на ${Math.round(state.knownEdges.size / edges.length * 100)}%`;
  $('sonar-mode').setAttribute('aria-pressed', state.mode === 'sonar');
  $('route-mode').setAttribute('aria-pressed', state.mode === 'route');
  $('map-hint').textContent = state.mode === 'sonar' ? 'Выбери точку импульса' : 'Выбери конечную точку пути';
  for (const button of document.querySelectorAll('[data-channel]')) {
    const i = Number(button.dataset.channel);
    button.setAttribute('aria-pressed', i === state.channel);
    button.dataset.found = state.items[i].found;
    button.title = `${state.items[i].name}${state.items[i].found ? ': найден' : ''}`;
  }
  const hj = state.searches[state.channel];
  $('focus-coords').textContent = `X ${state.focus[0]} · Y ${state.focus[1]}`;
  $('depth').textContent = `Глубина ${state.focus[2]}`;
  $('probe-label').textContent = state.items[state.channel].found ? 'Регистратор отмечен на карте' : `${hj.label()} · шаг ${hj.stepSize}`;
  $('recommended').disabled = state.items[state.channel].found || hj.done || state.ended;
  $('scan').disabled = state.ended || !!state.moving;
  const previous = String(state.destination);
  $('destination').replaceChildren(...[...state.known].sort((a, b) => a - b).map(id => {
    const option = document.createElement('option'); option.value = id;
    const item = state.items.find(i => i.node === id && i.found && !i.delivered);
    option.textContent = item ? `${point(id).name} · ${item.name}` : point(id).name;
    return option;
  }));
  $('destination').value = previous;
  $('frontier').replaceChildren(...(state.search ? state.search.frontier().slice(0, 3) : []).map(([id, cost]) => { const span = document.createElement('span'); span.textContent = `${point(id).name}: ${cost.toFixed(1)}`; return span; }));
  const direct = edgeBetween(state.position, state.destination);
  const canTravel = state.path.length > 1 || (direct && !direct.blocked && state.knownEdges.has(direct.key));
  $('travel').disabled = !canTravel || !!state.moving || state.ended;
  $('travel').textContent = state.moving ? 'Аппарат движется…' : state.path.length > 1 ? `Пройти участок · ${edgeCost(edgeBetween(state.path[0], state.path[1])).toFixed(1)}` : 'Пройти участок';
  $('route-step').disabled = !!state.moving || state.ended;
  $('route-auto').disabled = !!state.moving || state.ended;
  $('cargo-count').textContent = `Трюм ${state.cargo.length} / 2`;
  $('cargo').textContent = state.cargo.length ? state.cargo.map(id => state.items.find(i => i.id === id).name).join(', ') : 'Пусто';
  $('collect').disabled = !availableItem() || state.cargo.length >= 2 || !!state.moving || state.ended;
  $('unload').disabled = state.position !== 0 || !state.cargo.length || !!state.moving || state.ended;
  if (state.tutorial === 0) { $('phase-label').textContent = 'Первый импульс'; $('guidance').textContent = 'Сканируй предложенную точку. Один импульс измеряет отклик регистратора и открывает участок карты.'; }
  else if (state.tutorial === 1) { $('phase-label').textContent = 'Поиск сигнала'; $('guidance').textContent = '«К пробе метода» выбирает следующую точку Хука — Дживса. Можно сканировать в стороне, чтобы открыть короткий проход.'; }
  else if (state.tutorial === 2) { $('phase-label').textContent = 'К найденному регистратору'; $('guidance').textContent = 'Переключись на «Маршрут», выбери регистратор и проложи путь. На месте удерживай «Поднять груз».'; }
  else { $('phase-label').textContent = 'Сбор и возвращение'; $('guidance').textContent = state.cargo.length === 2 ? 'Трюм полон. Проложи путь к судну и разгрузи находки.' : 'Подними остальные регистраторы. В трюме два места; разгрузка на судне не пополняет заряд.'; }
  updateMapNodes(); draw(performance.now());
}
function updateMapNodes() {
  $('map-nodes').replaceChildren(...[...state.known].map(id => {
    const node = point(id), p = project(node.x, node.y, node.z);
    const item = state.items.find(i => i.node === id && i.found && !i.collected && !i.delivered);
    const button = document.createElement('button');
    button.className = `map-node${id === state.destination && state.mode === 'route' ? ' selected' : ''}${item ? ' cargo-node' : ''}${id === 0 ? ' ship-node' : ''}`;
    button.style.left = `${p.x}px`; button.style.top = `${p.y}px`;
    button.setAttribute('aria-label', `Выбрать: ${item ? item.name : node.name}`);
    button.title = `${node.name}${item ? `: ${item.name}` : ''}`;
    button.textContent = id === 0 ? '⌂' : item ? item.required ? '◇' : '✧' : '';
    button.addEventListener('click', () => selectMapPoint(node.x, node.y, id));
    return button;
  }));
}
function selectMapPoint(x, y, nodeId) {
  if (state.ended) return;
  if (state.mode === 'sonar') {
    state.focus = [x, y, state.focus[2]];
    $('scan-explanation').textContent = 'Свободная точка: импульс откроет рельеф и измерит сигнал. Ход метода сохраняется.';
  } else if (nodeId !== undefined) {
    state.destination = nodeId; clearRoute();
    $('route-status').textContent = `${point(state.position).name} → ${point(nodeId).name}. Выбери «Шаг метода» или «Проложить путь».`;
  }
  sync();
}
function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  dimensions = { width: rect.width, height: rect.height, scale: Math.min(rect.width / 39, rect.height / 19) };
  if (state) { updateMapNodes(); draw(performance.now()); }
}
function line(a, b, color, width = 1, dash = []) {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
}
function groundHeight(x, y) { return .3 + Math.sin(x * .5) * Math.cos(y * .6) * .65; }
function revealedAt(x, y) { return [...state.known].some(id => Math.hypot(point(id).x - x, point(id).y - y) < 3.1); }
function draw(now) {
  const { width, height, scale } = dimensions;
  ctx.clearRect(0, 0, width, height);
  for (let x = 0; x <= 22; x += 1) for (let y = 0; y <= 16; y += 1) {
    const known = revealedAt(x, y);
    const p = project(x, y, known ? groundHeight(x, y) : 0);
    const color = known ? '#2b59614a' : '#29424d26';
    if (x < 22) line(p, project(x + 1, y, known ? groundHeight(x + 1, y) : 0), color);
    if (y < 16) line(p, project(x, y + 1, known ? groundHeight(x, y + 1) : 0), color);
  }
  for (const edge of edges) {
    if (!state.knownEdges.has(edge.key)) continue;
    const a = point(edge.a), b = point(edge.b), pa = project(a.x, a.y, a.z), pb = project(b.x, b.y, b.z);
    if (edge.blocked) {
      line(pa, pb, '#a4605a55', 3, [3, 5]);
      const m = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
      line({ x: m.x - 6, y: m.y - 6 }, { x: m.x + 6, y: m.y + 6 }, '#e38f7c', 2);
      line({ x: m.x + 6, y: m.y - 6 }, { x: m.x - 6, y: m.y + 6 }, '#e38f7c', 2);
    } else {
      line(pa, pb, edge.current ? '#bd945d88' : '#71b9ae66', 2);
      if (edge.current) {
        const t = now / 1800 % 1;
        ctx.fillStyle = '#eac07e'; ctx.beginPath(); ctx.arc(pa.x + (pb.x - pa.x) * t, pa.y + (pb.y - pa.y) * t, 2, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  if (state.search && state.mode === 'route') {
    for (const id of state.search.settled) {
      const n = point(id), p = project(n.x, n.y, n.z);
      ctx.fillStyle = '#72d4ae26'; ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, Math.PI * 2); ctx.fill();
    }
    for (const [id] of state.search.frontier()) {
      const n = point(id), p = project(n.x, n.y, n.z);
      ctx.strokeStyle = '#b8905c88'; ctx.beginPath(); ctx.arc(p.x, p.y, 12, 0, Math.PI * 2); ctx.stroke();
    }
  }
  for (let i = 1; i < state.path.length; i++) {
    const a = point(state.path[i - 1]), b = point(state.path[i]);
    line(project(a.x, a.y, a.z), project(b.x, b.y, b.z), '#ffd28c', 3);
  }
  for (const node of nodes) if (state.known.has(node.id)) {
    const p = project(node.x, node.y, node.z);
    ctx.fillStyle = node.id === 0 ? '#f4c27a' : '#78adab';
    ctx.beginPath(); ctx.arc(p.x, p.y, node.id === 0 ? 6 : 3.5, 0, Math.PI * 2); ctx.fill();
    if ([0, 7, 18, 21].includes(node.id)) {
      ctx.font = '12px ui-monospace, monospace'; ctx.fillStyle = '#a4c7c0'; ctx.textAlign = 'center'; if (node.id === 0 || state.items.some(i => i.node === node.id && i.found)) ctx.fillText(node.name, p.x, p.y + 24);
    }
  }
  if (state.mode === 'sonar') {
    const item = state.items[state.channel];
    if (!item.found) {
      const h = item.hint, p = project(h[0], h[1]);
      ctx.strokeStyle = '#b89bd05c'; ctx.setLineDash([4, 6]); ctx.beginPath(); ctx.ellipse(p.x, p.y, scale * 2.8, scale * 1.3, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      ctx.font = '12px ui-monospace, monospace'; ctx.fillStyle = '#c9abd3'; ctx.textAlign = 'center'; ctx.fillText(`Район сигнала 0${state.channel + 1}`, p.x, p.y - scale * 1.7);
    }
    const [x, y, z] = state.focus, p = project(x, y, z), bottom = project(x, y, 0);
    line(p, bottom, '#75e8ca55', 1, [3, 4]);
    ctx.strokeStyle = '#7ceacc'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 13, 6, 0, 0, Math.PI * 2); ctx.stroke();
    line({ x: p.x - 20, y: p.y }, { x: p.x + 20, y: p.y }, '#7ceacc');
    line({ x: p.x, y: p.y - 13 }, { x: p.x, y: p.y + 13 }, '#7ceacc');
    const next = state.searches[state.channel].next();
    if (next && !item.found) {
      const q = project(...next);
      ctx.strokeStyle = '#f4c27a'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.arc(q.x, q.y, 20, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  if (pulse) {
    const age = (now - pulse.time) / 1000;
    if (age < 1.4) {
      const p = project(pulse.focus[0], pulse.focus[1]);
      ctx.strokeStyle = `rgba(116,239,206,${.6 * (1 - age / 1.4)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, age * scale * 3.5, age * scale * 1.6, 0, 0, Math.PI * 2); ctx.stroke();
    } else pulse = null;
  }
  let vehicle = point(state.position), vx = vehicle.x, vy = vehicle.y, vz = vehicle.z;
  if (state.moving) {
    const m = state.moving, t = Math.min(1, (now - m.start) / m.duration), ease = t * t * (3 - 2 * t);
    const a = point(m.from), b = point(m.to);
    vx = a.x + (b.x - a.x) * ease; vy = a.y + (b.y - a.y) * ease; vz = a.z + (b.z - a.z) * ease;
  }
  const sub = project(vx, vy, vz + .7 + Math.sin(now / 800) * .12);
  ctx.fillStyle = '#9befe0'; ctx.shadowColor = '#68eaca'; ctx.shadowBlur = 12;
  ctx.beginPath(); ctx.ellipse(sub.x, sub.y, 12, 6, -.15, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
  ctx.fillStyle = '#163d43'; ctx.beginPath(); ctx.arc(sub.x + 3, sub.y - 1, 3, 0, Math.PI * 2); ctx.fill();
  line({ x: sub.x - 13, y: sub.y }, { x: sub.x - 19, y: sub.y + 1 }, '#9befe0', 2);
  for (let y = 0; y < height; y += 4) { ctx.fillStyle = '#0000000a'; ctx.fillRect(0, y, width, 1); }
}
function frame(now) {
  if (state?.moving && now - state.moving.start >= state.moving.duration) {
    state.position = state.moving.to; state.moving = null;
    if (state.path[1] === state.position) state.path.shift(); else state.path = [];
    state.search = null;
    const item = availableItem();
    message(item ? `${item.name} рядом. Удерживай «Поднять груз».` : state.position === 0 ? 'Аппарат у судна. Нажми «Разгрузить».' : `Прибыли: ${point(state.position).name}.`);
    sync(); checkEnergy();
  }
  if (state && now - lastDraw > 40) { draw(now); lastDraw = now; }
  requestAnimationFrame(frame);
}

$('scan').addEventListener('click', scan);
$('recommended').addEventListener('click', () => { recommended(); $('scan-explanation').textContent = 'Это следующая проба метода. Сравни отклик с предыдущим измерением.'; });
$('depth-up').addEventListener('click', () => { state.focus[2] = Math.max(0, state.focus[2] - 1); sync(); });
$('depth-down').addEventListener('click', () => { state.focus[2] = Math.min(10, state.focus[2] + 1); sync(); });
for (const button of document.querySelectorAll('[data-channel]')) button.addEventListener('click', () => selectChannel(Number(button.dataset.channel)));
$('sonar-mode').addEventListener('click', () => setMode('sonar'));
$('route-mode').addEventListener('click', () => setMode('route'));
$('destination').addEventListener('change', event => { state.destination = Number(event.target.value); clearRoute(); $('route-status').textContent = 'Путь строится по известным проходам. Короткий маршрут может открыться после разведки.'; sync(); });
$('route-step').addEventListener('click', routeStep);
$('route-auto').addEventListener('click', routeAuto);
$('travel').addEventListener('click', travel);
$('collect').addEventListener('pointerdown', event => { event.preventDefault(); $('collect').setPointerCapture(event.pointerId); beginCollect(); });
$('collect').addEventListener('pointerup', stopCollect);
$('collect').addEventListener('pointercancel', stopCollect);
$('collect').addEventListener('keydown', event => { if ([' ', 'Enter'].includes(event.key)) { event.preventDefault(); beginCollect(); } });
$('collect').addEventListener('keyup', stopCollect);
$('unload').addEventListener('click', unload);
$('restart').addEventListener('click', () => { reset(); });
$('again').addEventListener('click', () => { $('result').close(); reset(); });
$('start').addEventListener('click', () => {
  $('intro').close(); state.startedAt = performance.now();
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (Audio) { audioContext ||= new Audio(); audioContext.resume(); }
  tone(300, .2);
});
$('help').addEventListener('click', () => $('intro').showModal());
canvas.addEventListener('pointerdown', event => {
  const rect = canvas.getBoundingClientRect();
  const x = event.clientX - rect.left, y = event.clientY - rect.top;
  if (state.mode === 'sonar') {
    const p = unproject(x, y);
    selectMapPoint(Math.max(0, Math.min(22, p[0])), Math.max(0, Math.min(16, p[1])));
  }
});
document.addEventListener('keydown', event => {
  if ($('intro').open || $('result').open || ['SELECT', 'INPUT'].includes(event.target.tagName)) return;
  const vector = { ArrowUp: [0, -1], w: [0, -1], ц: [0, -1], ArrowDown: [0, 1], s: [0, 1], ы: [0, 1], ArrowLeft: [-1, 0], a: [-1, 0], ф: [-1, 0], ArrowRight: [1, 0], d: [1, 0], в: [1, 0] }[event.key];
  if (vector) {
    event.preventDefault();
    const p = point(state.position);
    const next = nodes.find(n => n.x === p.x + vector[0] * 4 && n.y === p.y + vector[1] * 3);
    if (next) move(next.id);
  }
  if (event.key.toLowerCase() === 'e') beginCollect();
});
document.addEventListener('keyup', event => { if (event.key.toLowerCase() === 'e') stopCollect(); });
window.addEventListener('blur', stopCollect);
new ResizeObserver(resize).observe(canvas.parentElement);
reset(); $('intro').showModal(); requestAnimationFrame(frame);
