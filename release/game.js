import { HookeJeeves, Dijkstra } from './algorithms.js?route=3';
import { Hunter, shelters } from './hunt.js?route=3';
import { nodes, edges, spine, chart } from './world.js?route=3';
import { expedition, missions } from './campaign.js?route=3';
import { bindPort, showPort, finish, log } from './port.js?route=3';
import { animateOcean } from './ocean.js';
import { createMapRenderer } from './renderer.js?route=3';

const $ = id => document.getElementById(id);
const canvas = $('sea');
let state;
let loadTimer = null;
let audioContext;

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
  if (added) renderer.clear();
  return added;
}
function clearRoute() {
  state.question = null;
  state.search = null;
  state.path = [];
}
const current = () => state.items[state.channel];
const at = id => state.items.find(i => i.node === id && i.found && !i.collected);
const aboard = () => state.position === 0 && state.cargo.length > 0;
const fmt = n => Number(n.toFixed(1)).toLocaleString('ru');
const match = (a,b) => a && b && a.every((v,i) => v === b[i]);
const coords = id => [point(id).x, point(id).y];
const sampleMissing=()=>state.sector.sample && !state.items.some(i=>!i.required && i.delivered);
const delivered=()=>state.items.filter(i=>i.required && i.delivered).length;
const complete=()=>delivered()===state.total && !sampleMissing();
const remaining = () => state.items.findIndex(i => i.required && !i.found);
const pathCost = () => state.path.slice(1).reduce((sum,id,i) => sum + edgeCost(edgeBetween(state.path[i],id)),0);

function routeSearch(from,to,load,optimistic=false,strategy='eco') {
  const links=[];
  for(const edge of edges) {
    const known=state.knownEdges.has(edge.key);
    if(known ? edge.blocked : !optimistic)continue;
    const cost=known && !(strategy==='reserve' && state.sector.tide) ? edgeCost(edge,load) : distance(point(edge.a),point(edge.b))*(1+load*.12);
    const weight = (a,b) => strategy==='fast' ? 1 : strategy==='safe' ? cost+state.hunter.risk(b,a===from && state.beacon===1) : cost;
    links.push({from:edge.a,to:edge.b,cost:weight(edge.a,edge.b)},{from:edge.b,to:edge.a,cost:weight(edge.b,edge.a)});
  }
  return new Dijkstra(optimistic?nodes.map(n=>n.id):[...state.known],links,from,to);
}
function routeEstimate(from,to,load,optimistic=false,strategy='eco') {
  const route=routeSearch(from,to,load,optimistic,strategy);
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
  return state.mode==='sonar' && !needsDive() && !state.survey && !state.manual && !current().found && hj.phase==='explore' && !hj.reverse;
}
function outOfRange(item = current()) {
  return !!item.zone && !item.zone.includes(state.position);
}
function needsDive() {
  return !current().found && !state.survey && outOfRange();
}
function exits() {
  return edges.filter(e=>!e.blocked && state.knownEdges.has(e.key) && (e.a===state.position || e.b===state.position))
    .map(e=>e.a===state.position ? e.b : e.a);
}
function listeningSteps() {
  const item=current();
  if(!item.zone || item.found || state.survey || needsDive() || state.cargo.length===state.hold)return [];
  const cost=id=>edgeCost(edgeBetween(state.position,id))+state.hunter.risk(id,state.beacon===1);
  return exits().filter(id=>item.zone.includes(id) && !item.visited.has(id)).sort((a,b)=>cost(a)-cost(b));
}
function probe(sign) {
  const hj=state.searches[state.channel];
  state.focus=hj.next(sign);
  scan();
}

const renderer = createMapRenderer({
  canvas, nodes, edges, point, coords, at, match, fmt, covered, choosing, probeName, edgeBetween,
  locked, selectChannel, aim, navigate, probe, needsDive, useBait, move, exits, listeningSteps, quietProbe, approach, chooseVertex
});
function reset(number=0,seed=431,module=0) {
  const sector=expedition(number,seed),items=chart(sector);
  const capacity=sector.power+(module===1?25:0);
  const total=sector.targets.length;
  document.body.classList.toggle('training',!!sector.training);
  $('sector').textContent=sector.name;
  $('pause-title').textContent=sector.name;
  $('pause-goal').textContent='При выходе текущий рейс не сохранится.';
  $('strategy').querySelector('[value=safe]').disabled=!!sector.training;
  if($('pause').open)$('pause').close();
  stopCollect();
  state = {
    sector,total,capacity,module,hold:sector.hold, period:sector.period+(module===3?1:0),
    hunter:new Hunter(nodes,edges,sector),turn:0,bait:sector.bait+(module===2?2:0),repairs:sector.repairs,
    aiming:false,strategy:sector.training?'eco':'safe',
    event:'Судно в безопасности. Скан привлечёт хищника к прицелу.',
    energy:capacity, hull:sector.hull, position:0, mode:'sonar', channel:0, focus:[...items[0].hint],
    known:new Set(sector.training?[0,5,6,10,11]:spine.flatMap(key=>key.split('-').map(Number))),
    knownEdges:new Set(sector.training?['0-5','5-6','5-10','10-11']:spine),
    items:items.map(i=>({...i,found:!i.required && [6,11].includes(i.node),collected:false,delivered:false,readings:[],visited:new Set()})),
    beacon:0, approach:null,
    searches:items.slice(0,total).map(i => new HookeJeeves(i.hint,1)),
    cargo:[], destination:0, search:null, path:[], scans:0, spentMove:0,
    moving:null, ended:false, comparison:null, survey:false, question:null, solved:0, errors:0
  };
  renderer.setState(state);
  renderer.resetView();
  renderer.clear();
  $('strategy').value=state.strategy;
  message();
  renderer.resize(); sync();
}
function selectChannel(id) {
  state.approach=null;
  state.channel = id; state.manual=false;
  state.mode = 'sonar'; state.survey = false;
  const item = current();
  state.focus = item.found ? [...coords(item.node),item.depth] : nextFocus(state.searches[id]);
  message();
  sync();
}
function aim(focus) {
  if(state.sector.training)return;
  state.focus = focus; state.manual=true;
  message();
  sync();
}
function measure(item,focus) {
  const [x,y,z]=focus, target=point(item.node);
  const d=Math.hypot(x-target.x,y-target.y,(z-item.depth)*1.3);
  const signal=100/(1+.18*d*d);
  item.readings.push({focus:[...focus],signal});
  return signal;
}
function listen() {
  const item=state.items.find(i=>i.zone && !i.found && !outOfRange(i) && !i.visited.has(state.position));
  if(!item)return;
  item.visited.add(state.position);
  const hj=state.searches[state.items.indexOf(item)],focus=hj.next();
  const signal=measure(item,focus);
  hj.observe(signal);
  item.found=signal===100;
  if(item.found)reveal(focus);
  if(item===current())state.focus=item.found ? focus : nextFocus(hj);
  return 'Тихий замер · канал 0'+item.id[1]+' · '+fmt(signal)+'%';
}
function scan() {
  if (locked() || state.aiming || needsDive()) return;
  if (state.energy+.00001 < 3) return message('На скан не хватает заряда');
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (Audio) { audioContext ||= new Audio(); audioContext.resume(); }
  state.energy -= 3; state.scans++;
  const item = current(), hj = state.searches[state.channel];
  const [x,y] = state.focus;
  const signal = outOfRange(item) ? null : measure(item,state.focus);
  const sign=hj.phase==='explore' && !hj.reverse && match(hj.next(-1),state.focus) ? -1 : hj.sign;
  const proposal = signal!==null && !state.survey && !item.found && match(hj.next(sign),state.focus);
  state.manual=!proposal;
  const before = state.path.length > 1 ? pathCost() : null;
  const wasSurvey = state.survey;
  let note = '';
  if (proposal) hj.observe(signal,sign);
  const fresh=edges.filter(e=>!state.knownEdges.has(e.key) && covered(e,state.focus));
  const added = reveal(state.focus);
  renderer.setPulse({focus:[...state.focus],time:performance.now(),fresh});
  const found = !item.found && signal===100;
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
  const buoy = nodes.slice(1).reduce((near,node) => distance(node,{x,y}) < distance(near,{x,y}) ? node : near);
  advance({noise:state.position || buoy.id}, state.position ? 'Импульс выдал позицию.' : 'Сигнал буя: '+buoy.name+'.');
  if (state.ended) return;
  if (wasSurvey || (before !== null && added && !found)) {
    state.comparison = before;
    buildRoute();
  } else { message(note); sync(); }
  checkEnergy();
}
function preferredGoal() {
  const available = state.items.filter(i => i.found && !i.collected);
  if (state.cargo.length === state.hold) return 0;
  if(sampleMissing() && delivered()===state.total && !state.cargo.length)return available.find(i=>!i.required).node;
  if (available.includes(current())) return current().node;
  return available.find(i => i.required)?.node ?? (state.cargo.length ? 0 : available[0]?.node ?? state.position);
}
function chooseGoal(id) {
  state.approach=null;
  clearRoute(); state.comparison = null;
  state.mode = 'route'; state.survey = false; state.destination = id;
  message();
  sync();
}
function navigate(id) {
  chooseGoal(id);
  if (id !== state.position) buildRoute();
}
function approach(id) {
  navigate(id);
  state.approach=id;
  sync();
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
  state.search = routeSearch(state.position,state.destination,state.cargo.length,false,state.strategy);
}
const weightText = value => Number.isFinite(value)
  ? value.toLocaleString('ru',{maximumFractionDigits:3}) : '∞';

function buildRoute(manual=false) {
  startRoute();
  message();
  const search=state.search;
  // До первой развилки выбор однозначен. На коротком пути проверяем последнее ребро.
  let front=search.frontier();
  while(front.length===1 && (!manual || front[0][0]===search.source)){
    const id=front[0][0];
    if(id===search.target)break;
    const direct=search.neighbours(id).find(e=>e.to===search.target);
    if(direct)return askDistance(direct,manual);
    search.step(id);
    front=search.frontier();
  }
  askVertex(manual);
}
function askVertex(manual) {
  const choices=state.search.frontier().sort(([a],[b])=>a-b);
  if(!choices.length)return finishRoute();
  state.question={choices,manual};
  $('feedback').textContent='';
  sync();
}
function feedback(text) {
  state.errors++;
  $('feedback').textContent=text;
  tone(125);
}
function chooseVertex(id) {
  const {search,question}=state;
  if(!search.isNearest(id))return feedback('Есть вершина с меньшей меткой. Сравни расстояния от старта.');
  state.solved++;
  const neighbours=search.neighbours(id);
  const edge=neighbours.find(e=>Number.isFinite(search.distance.get(e.to))) ?? neighbours[0];
  if(id!==search.target && edge)return askDistance(edge,question.manual);
  search.step(id);
  if(!search.done)return askVertex(question.manual);
  message(point(id).name+' · верно');
  finishRoute();
}
function askDistance(edge,manual) {
  message();
  state.question={edge,manual};
  $('feedback').textContent='';
  $('distance').value='';
  sync();
  if(matchMedia('(pointer:fine)').matches)$('distance').focus();
}
$('distance-form').onsubmit=e=>{
  e.preventDefault();
  const {search,question}=state;
  const {edge,manual}=question;
  const value=$('distance').value.trim().replace(',','.');
  const old=search.distance.get(edge.to);
  const candidate=search.distance.get(edge.from)+edge.cost;
  const expected=Math.min(old,candidate);
  if(!/^\d+(?:\.\d+)?$/.test(value) || Math.abs(Number(value)-expected)>1e-8){
    feedback(old<=candidate+1e-8?'Прежний путь не длиннее. Оставь его метку.':'Проверь сумму: '+weightText(search.distance.get(edge.from))+' + '+weightText(edge.cost)+'.');
    $('distance').select();
    return;
  }
  state.solved++;
  message(point(edge.to).name+': '+weightText(expected)+(old<=candidate+1e-8?' · метка не изменилась':' · верно'));
  search.step(edge.from);
  const practice=state.sector.training && search.source===0 && !Number.isFinite(old);
  if(!search.done && (manual || practice || edge.to===search.target))return askVertex(manual);
  finishRoute();
};
function finishRoute(){
  state.question=null;
  const search=state.search;
  while(!search.done)search.step();
  state.path=search.path();
  if(search.found){
    const cost=pathCost(),old=state.comparison;
    state.routeInfo=old!==null?'Было '+fmt(old)+' · скан 3 · '+(old-cost>3?'экономия '+fmt(old-cost-3):'без экономии'):'Участков до цели: '+(state.path.length-1);
    if(cost>state.energy)message('Не хватает заряда');
  }else{
    state.routeInfo='Нет известного прохода';
    message();
  }
  state.comparison=null;
  sync();
}
function locked() {
  return !!(state.ended || state.moving || loadTimer || state.question);
}
function recalculate() {
  const search=routeSearch(state.position,state.destination,state.cargo.length,false,state.strategy);
  while(!search.done) search.step();
  state.search=search;
  state.path=search.path();
  state.routeInfo=search.found ? 'Участков до цели: '+(state.path.length-1) : 'Нет известного прохода';
}
function advance(action, event) {
  const hunter=state.hunter;
  state.turn++;
  state.event=event;
  const tide=state.sector.tide;
  if(tide && state.turn%tide===0){
    const flow=1+(state.turn/tide)%2;
    for(const edge of edges)edge.current=edge.flow===flow;
    state.event='Течение сменило русло.';
  }
  if(!state.position || !state.cargo.some(id=>id.startsWith('r')))state.beacon=0;
  else if(!state.beacon) state.beacon=state.period;
  else if(--state.beacon===0){
    state.beacon=state.period;
    if(!shelters.has(state.position)){
      action.noise=state.position;
      state.event='Маяк выдал позицию!';
    }else if(action.noise===undefined)state.event='Укрытие заглушило маяк.';
  }
  if(hunter.act(state.position,action)){
    state.hull=Math.max(0,state.hull-40);
    state.event='Удар! Корпус −40%. Два хода на отход.';
    state.hitAt=performance.now();
    tone(52,.55);
  } else if(hunter.lure && action.noise!==undefined) state.event='Приманка заглушила шум.';
  else if(action.evade && hunter.stun===2)state.event='Хищник потерял след. Два хода без атак.';
  if(state.search || state.path.length>1) recalculate();
  if(state.hull<=0 || state.turn>=state.sector.limit){
    sync();
    checkEnergy();
  }
}
function tactical(action,event){
  if(locked()) return;
  message();
  advance(action,event);
  sync();
}
function useBait(id){
  if(!id || id===state.position || !state.known.has(id) || locked())return;
  state.aiming=false;
  state.bait--;
  tone(480,.23);
  tactical({bait:id},'Буй в точке «'+point(id).name+'».');
}
function repair(){
  if(locked() || !state.repairs || state.hull===100)return;
  state.repairs--;
  advance({},'Ремонт');
  if(!state.ended)advance({},'Ремонт');
  if(!state.ended){
    state.hull=Math.min(100,state.hull+40);
    state.event='Ремонт завершён. Корпус: '+state.hull+'%.';
  }
  sync();
}
function sprintPlan(){
  const path=state.path.slice(0,4);
  const contact=path.indexOf(state.hunter.position,1);
  if(contact>0 && !state.hunter.stun)path.length=contact+1;
  const cost=path.slice(1).reduce((sum,id,index)=>sum+edgeCost(edgeBetween(path[index],id))*1.35,0);
  return {path,cost};
}
function sprint(){
  if(locked() || state.aiming || state.mode!=='route')return;
  const {path,cost}=sprintPlan();
  if(path.length<3 || cost>state.energy)return;
  state.energy-=cost;
  state.spentMove+=cost;
  state.moving={to:path.at(-1),path,start:performance.now(),duration:230*(path.length-1)};
  tone(114,.45);
  sync();
}
function move(to) {
  if (locked() || state.aiming || (state.sector.training && (!current().found || !state.path.length))) return;
  const edge = edgeBetween(state.position,to);
  if (!edge || !state.knownEdges.has(edge.key)) return message('Проход не разведан');
  if (edge.blocked) {
    state.hull = Math.max(0,state.hull-15); state.energy -= 2; state.spentMove += 2;
    advance({noise:state.position || to},'Столкновение. Корпус −15%, заряд −2.'); tone(90,.25); sync(); checkEnergy(); return;
  }
  const cost = edgeCost(edge);
  if (state.energy+.00001 < cost) return message('Не хватает заряда');
  state.mode = 'route'; state.survey = false;
  state.energy -= cost; state.spentMove += cost;
  state.moving = {path:[state.position,to],to,start:performance.now(),duration:edge.current?620:390};
  message(edge.current ? 'Встречное течение' : '');
  sync();
}
function arrived() {
  const {to,path}=state.moving;
  state.position = to; state.moving = null;
  const resume=state.approach===to;
  if (state.path.length<2 || to===state.destination) {
    clearRoute(); state.destination=to;
  }
  reveal(coords(to),2.1);
  const receipt=path.length===2 ? listen() : null;
  if(path.length>2) advance({noise:to || path.at(-2),crossed:path.slice(1)},'Форсаж! Двигатель слышно издалека.');
  else advance({},!to?'На судне безопасно.':shelters.has(to)?'В укрытии. Хищник потерял след.':'Тихий ход. Двигатель не слышен.');
  if(resume)selectChannel(state.channel);
  message(receipt || '');
  sync(); checkEnergy();
}
function stopCollect() {
  clearInterval(loadTimer); loadTimer = null; $('loading-fill').style.width = '0%';
}
function beginCollect() {
  const item = at(state.position);
  if (!item || state.cargo.length >= state.hold || locked() || state.aiming) return;
  const start = performance.now();
  loadTimer = setInterval(() => {
    const progress = (performance.now()-start)/1100;
    $('loading-fill').style.width = Math.min(1,progress)*100+'%';
    if (progress < 1) return;
    stopCollect(); item.collected = true; state.cargo.push(item.id); tone(610,.24);
    const goal = state.destination;
    clearRoute(); state.mode = 'route'; state.approach=null;
    state.destination = state.cargo.length === state.hold || goal === state.position ? 0 : goal;
    message();
    advance({noise:state.position},'Шум лебёдки выдал позицию.');
    sync(); checkEnergy();
  },40);
}
function unload() {
  if(locked() || !aboard())return;
  const samples=state.cargo.filter(id=>id.startsWith('s')).length;
  state.energy=Math.min(state.capacity,state.energy+24*samples);
  state.bait+=samples;
  for (const id of state.cargo) state.items.find(i => i.id === id).delivered = true;
  state.cargo = []; clearRoute(); tone(700,.25);
  advance({},samples?'За каждый образец: +24 заряда и приманка.':'Регистраторы доставлены на судно.');
  if (state.ended)return;
  if (complete()) { sync(); return end(true); }
  if (remaining() >= 0) selectChannel(remaining()); else chooseGoal(preferredGoal());
  message();
  sync(); checkEnergy();
}
function checkEnergy() {
  if (state.ended || state.moving) return;
  if (state.hull <= 0) return end(false,'Корпус разрушен.');
  if(state.turn>=state.sector.limit && !complete())return end(false,'Судно ушло. На выгрузку тоже нужен ход.');
  if(aboard())return;
  const minimum=routeEstimate(state.position,0,state.cargo.length,true,'reserve').cost;
  if(state.energy+.00001<minimum)return end(false,'На возврат '+(state.cargo.length?'с грузом':'без груза')+' нужно не меньше '+fmt(minimum)+' ⚡︎. Осталось '+fmt(state.energy)+' ⚡︎.');
  if(state.energy+.00001<3 && state.position===0)return end(false,'Заряда не хватает на новый рейс.');
}
function end(won,why) {
  state.ended = true; stopCollect();
  const sector=state.sector;
  const reward=won?finish(sector,state.turn,state.items.filter(i=>!i.required && i.delivered).length):'';
  const campaignWon=won && sector.number<missions.length && Object.keys(log.best).length===missions.length;
  $('result-title').textContent=won?(campaignWon?'Вся станция обследована':sector.training?'Обучение пройдено':'Груз доставлен'):'Экспедиция провалена';
  $('result-text').textContent=won?reward:why;
  $('advance').hidden=!won;
  $('advance').textContent=sector.number>=missions.length-1?'Открытое море':'Следующая экспедиция';
  $('again').classList.toggle('primary',!won);
  const stats = [
    ['Регистраторы',delivered()+' / '+state.total],['Ходы',state.turn],
    ['Заряд на сканы',state.scans*3],['На движение',fmt(state.spentMove)],
    ['Остаток',fmt(Math.max(0,state.energy))],
    ['Дейкстра: верно',state.solved],['Ошибок в расчёте',state.errors]
  ];
  if(!sector.training)stats.push(['Образцы',state.items.filter(i=>!i.required && i.delivered).length],['Атаки хищника',state.hunter.strikes]);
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
  const canLoad = item && state.cargo.length < state.hold;
  const home = () => navigate(0);
  const continueSearch = () => selectChannel(!current().found ? state.channel : next);
  const go = () => move(path[1]);
  $('directions').hidden=true;
  if (state.question) return;
  if (state.moving) {
    action('next','В пути…');
    $('next').disabled = true; return;
  }
  $('next').disabled = false;
  if (sonar) {
    if(needsDive()){
      if(aboard()) action('unload');
      else if(state.cargo.length===state.hold)action('next','К судну',home);
      else current().zone.slice(0,2).forEach((id,i)=>{
        const cost=routeEstimate(state.position,id,state.cargo.length).cost;
        action(i?'secondary':'next',point(id).name+' · от '+fmt(cost)+' ⚡︎',()=>approach(id));
      });
    } else if (current().found && !state.survey && match(state.focus,[...coords(current().node),current().depth])) {
      if (current().collected) {
        if (state.cargo.length) action('next','К судну',home);
        else if (next >= 0) action('next','Следующий сигнал',continueSearch);
        else action('next','К грузу',() => navigate(preferredGoal()));
      } else if (current().node === state.position && canLoad) action('collect');
      else if (state.cargo.length === state.hold) action('next','К судну',home);
      else action('next','Проложить путь',() => navigate(current().node));
      if (next >= 0 && !current().collected && state.cargo.length<state.hold) action('secondary','Следующий сигнал',continueSearch);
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
    const step=listeningSteps()[0];
    if(step!==undefined)
      action('secondary',(state.hunter.risk(step,state.beacon===1)>=40?'Под ударом':'Тихо')+' → '+point(step).name+' · '+fmt(edgeCost(edgeBetween(state.position,step)))+' ⚡︎',()=>quietProbe(step));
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
    action('next',goal === 0 ? 'Путь к судну' : 'Проложить путь',()=>buildRoute());
    if (state.cargo.length < state.hold && next >= 0) action('secondary',state.cargo.length?'Искать второй груз':'Следующий сигнал',continueSearch);
    else if(state.hold>1 && state.cargo.length===1 && goal===0 && state.items.some(i=>i.required&&i.found&&!i.collected))
      action('secondary','Ко второму грузу',()=>navigate(preferredGoal()));

  } else if (state.cargo.length) {
    action('next','К судну',home);
    if(next>=0 && state.cargo.length<state.hold)action('secondary','Искать второй груз',continueSearch);
  }
  else if (next >= 0) action('next','К сонару',continueSearch);
  else action('next','К грузу',() => navigate(preferredGoal()));
}
function quietProbe(id) {
  clearRoute();
  state.approach=id;
  move(id);
}
function guide() {
  const sonar=state.mode==='sonar',item=current(),hj=state.searches[state.channel];
  const here=at(state.position),load=state.cargo.length,goal=state.destination;
  const ready=state.path.length>1, target=at(goal), label='0'+(state.channel+1);
  const loaded=here && load<state.hold, last=item.readings.at(-1);
  let title='',hint='';
  if(state.question){
    const edge=state.question.edge;
    title=edge?'Пересчитай метку':'Выбери вершину';
    hint=!edge?'Найди наименьшую метку от старта. При равенстве выбери любую из ближайших вершин.':
      Number.isFinite(state.search.distance.get(edge.to))?'Прибавь вес ребра к метке вершины. Оставь меньшее из двух расстояний.':
      'Сложи метку и вес ребра. ∞ означает, что пути пока нет.';
  } else if(state.moving){
    title='К точке «'+point(state.moving.to).name+'»';
  } else if(sonar) {
    if(needsDive()){
      title=aboard()?'Выгрузи груз на судне':load===state.hold?'Трюм полон':'Где ловить сигнал '+label+'?';
      hint=aboard()?'':load===state.hold?'Вернись на судно.':'Выбери вход в зону. На тихом ходу каждая новая точка даёт замер. Квадрат — укрытие.';
    } else if(state.survey) {
      title='Проверить проход';
      hint='Скан откроет участок под прицелом. Если проход закрыт, потеряешь 3 заряда.';
    } else if(item.found && match(state.focus,[...coords(item.node),item.depth])) {
      title=item.delivered?'Уже на судне':item.collected?'Груз в трюме':'Регистратор '+label+' найден';
      if(!item.collected)hint=load===state.hold?'Трюм полон. Сначала выгрузи груз.':here===item?'Удерживай кнопку погрузки или E. Лебёдку услышит хищник.':'Построй путь от ▲ к ◆ и подними груз.';
    } else {
      title='Найди регистратор '+label;
      if(state.manual)hint='Сканируй выбранную точку или вернись к подсказке.';
      else if(!last)hint=state.scans===0?'Нажми «Сканировать». При 100% сигнала появится ◆. Береги заряд на второй рейс.':'Чем ближе прицел к цели, тем сильнее сигнал.';
      else if(hj.phase==='pattern')hint='Сигнал усилился. Повтори смещение или выбери точку на карте.';
      else if(hj.reverse)hint='Сигнал не вырос. Проверь другую сторону.';
      else if(hj.axis===2)hint='Проверь, где сигнал сильнее — выше или ниже.';
      else hint='Выбери + или −. Пунктир показывает, какие проходы откроет скан.';
    }
  } else if(aboard()){
    title='Выгрузи груз на судне';
    hint='Образец даёт 24 заряда и одну приманку при выгрузке.';
  } else if(loaded && (here.required || ready || goal===state.position)){
    title=here.name;
    hint=here.required?'Хищник слышит лебёдку. Приманка отвлечёт его.':'Образец займёт одно место. На судне получишь 24 единицы заряда и приманку.';
  } else if(state.search && !state.search.found){
    title='Проход не найден';
    hint='Проверь участок с вопросом или выбери точку сканирования.';
  } else if(ready) {
    title=goal===0?'Вернись на судно':target?'Забери груз':state.approach!==null?'К сигналу '+label:'Следуй по маршруту';
    hint=state.hunter.risk(state.path[1],state.beacon===1)>=40 ? 'Путь под ударом. Сверни к зелёному кольцу или отвлеки хищника.' :
      state.shortcut?'По пунктиру можно сократить расход с '+fmt(pathCost())+' до '+fmt(state.shortcut.cost)+' ⚡︎.':'Нажми на соседнее кольцо, чтобы свернуть. Красное — под ударом.';
  } else if(load && (goal===0 || goal===state.position)) {
    const more=state.items.some(i=>i.required&&!i.collected);
    title=load===state.hold?'Трюм полон':more?'Осталось одно место':'Вернись на судно';
    hint=load===state.hold?'Вернись на судно и выгрузи груз.':more?'Забрать второй груз или вернуться? Каждый груз добавляет 12% к расходу.':'Доставь груз на судно.';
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
  if(!state.moving && !state.question && state.sector.training){
    if(aboard()){title='4 / 4 · Выгрузи груз';hint='';}
    else if(sonar && !item.found && !state.manual && !state.survey){
      title='1 / 4 · Поймай сигнал';
      hint=!last?'Нажми «Сканировать». При 100% на карте появится ромб.':
        hj.reverse?'Сигнал ослаб. Проверь противоположную сторону.':
        hj.axis===0?'Проверь одно из двух направлений по X. Чем ближе цель, тем сильнее сигнал.':'По X сигнал вырос. Теперь выбери направление по Y.';
    }else if(!item.collected && item.found && here){
      title='3 / 4 · Подними груз';hint='Удерживай кнопку погрузки или клавишу E, пока не заполнится полоска.';
    }else if(!item.collected && item.found && !state.survey){
      title='2 / 4 · Доберись до ромба';
      hint=ready?'«Плыть» — один участок по белой линии.':'Проложи путь по открытым проходам. Вес ребра равен расходу заряда.';
    }else if(load){
      title='4 / 4 · Вернись на судно';hint=ready?'Следуй по белой линии до судна.':'Построй путь к судну. С грузом двигатель тратит больше заряда.';
    }
  }else if(!state.question && sampleMissing() && delivered()===state.total && !load && !state.moving){
    title='Подними образец';hint='Зелёный треугольник отмечает образец. Доставь его на судно.';
  }else if(!state.turn && !state.channel && sonar && !state.manual){
    hint='Начни со скана. При 100% появится ромб. Заряд общий для всех рейсов.';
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
  if(state.moving || aboard() || state.question)return;
  if(!state.turn && sonar && !needsDive() && !state.sector.training){
    reserve.textContent='Красная стрелка — следующий ход хищника в тишине. Встреча отнимает 40% корпуса.';
    return;
  }
  const travelling=ready && (!sonar || state.survey);
  const from=travelling?goal:state.position;
  const pickup=load<state.hold && at(from) && (travelling || !sonar);
  const back=routeEstimate(from,0,load+(pickup?1:0)).cost;
  const out=travelling?pathCost():0;
  if(!Number.isFinite(back) || (!back && !out))return;
  const balance=state.energy-out-back;
  if(back)row(pickup?'Назад с грузом':'До судна',back, balance<-.00001);
  if(travelling || balance<12)row(balance<-.00001?'Не хватит':'После возврата',Math.abs(balance),balance<-.00001);
}

function helm(){
  const hunter=state.hunter, hidden=shelters.has(state.position);
  $('beacon').hidden=!state.beacon;
  $('beacon').textContent=state.beacon!==1?'Маяк груза · до сигнала: '+state.beacon:
    hunter.lure?'Приманка заглушит маяк на этом ходу.':hidden?'Маяк сработает сейчас. В укрытии его не слышно.':
    'Маяк сработает сейчас. Уйди в квадрат'+(state.bait?' или брось приманку.':'.');
  $('beacon').classList.toggle('alert',state.beacon===1 && !hunter.lure && !hidden);
  const danger=!hunter.stun && state.position!==0 && (hunter.next===state.position || hunter.position===state.position);
  const heard=state.position && !hunter.stun && !hunter.lure && hunter.adjacent(state.position);
  $('turn').textContent=String(state.turn).padStart(2,'0')+(state.sector.limit?' / '+state.sector.limit:'');
  $('contact').textContent=state.aiming?'Куда бросить приманку?':
    hunter.stun?'Передышка · '+hunter.stun:
    hunter.lure?'Приманка активна · '+hunter.lure.turns:
    heard || (danger && !hidden)?'Хищник рядом!':hunter.echo?'Хищник идёт на звук':'Хищник патрулирует';
  $('event').textContent=state.aiming?'Нажми на подсвеченную точку или отмени бросок.':
    state.mode==='sonar' && needsDive() && !state.position ? 'С судна доступен только канал 01.' :
    heard && state.mode==='sonar' && !needsDive() && (!current().found || state.survey) ?
    (hidden?'Перед сканом нажми «Затаиться» — два хода без атак.':'Скан вызовет атаку! Отвлеки хищника или уходи.'):
    heard && at(state.position)?'Хищник рядом. Отвлеки его до погрузки.':state.event;
  $('contact').classList.toggle('alert',!state.aiming && (heard || danger || !!hunter.echo || !!hunter.stun));
  $('bait').querySelector('span').textContent=state.aiming?'Отмена':'Приманка ×'+state.bait;
  $('bait').setAttribute('aria-pressed',state.aiming);
  $('bait').disabled=locked() || !state.bait;
  $('repair').querySelector('span').textContent='Ремонт ×'+state.repairs;
  $('repair').disabled=locked() || state.aiming || !state.repairs || state.hull===100;
  $('wait').disabled=locked() || state.aiming;
  $('wait').querySelector('span').textContent=hidden?'Затаиться':'Ждать ход';
  $('wait').classList.toggle('evade',!!(heard && hidden));
  const boost=sprintPlan();
  const canSprint=state.mode==='route' && boost.path.length>2;
  $('sprint').disabled=locked() || state.aiming || !canSprint || boost.cost>state.energy;
  $('sprint').querySelector('span').textContent='Форсаж'+(canSprint?' · '+fmt(boost.cost)+' ⚡︎':'');
  document.querySelector('aside').inert=state.aiming;
  document.querySelector('.workspace').classList.toggle('aiming',state.aiming);
}
function showCalculation(){
  const {question,search,strategy}=state;
  $('calculation').hidden=!question;
  if(!question)return;
  const {edge,choices}=question;
  $('metric').textContent='Дейкстра · '+point(search.source).name+' → '+point(search.target).name;
  $('frontier').hidden=!!edge;
  $('distance-form').hidden=!edge;
  if(!edge){
    $('frontier').replaceChildren(...choices.map(([id,cost])=>{
      const button=document.createElement('button');
      const value=document.createElement('b');
      value.textContent=weightText(cost);
      button.append(point(id).name,value);
      button.onclick=()=>chooseVertex(id);
      return button;
    }));
    return;
  }
  const from=point(edge.from).name,to=point(edge.to).name;
  $('via').textContent='Метка: '+from;
  $('via-cost').textContent=weightText(search.distance.get(edge.from));
  const passage=edgeBetween(edge.from,edge.to);
  const risk=strategy==='safe' && edge.cost>edgeCost(passage);
  $('edge-name').textContent=from+' → '+to+(strategy==='fast'?'':risk?' (риск)':passage.current?' (течение)':'');
  $('edge-cost').textContent=weightText(edge.cost);
  $('old-name').textContent='Было: '+to;
  $('old-cost').textContent=weightText(search.distance.get(edge.to));
  $('distance-label').textContent='Новая метка: '+to;
}
function sync() {
  const sonar = state.mode === 'sonar', busy = locked();
  const item = current(), hj = state.searches[state.channel], readings = item.readings;
  const last = readings.at(-1), previous = readings.at(-2);
  const count=delivered();
  const {tide,training}=state.sector;
  $('objective').textContent=training?'Доставь регистратор':'Регистраторы';
  $('tide').textContent=tide?'Смена течения через '+(tide-state.turn%tide):'';
  document.querySelector('aside').classList.toggle('calculating',!!state.question);
  $('pause-game').disabled=busy && !state.question;
  $('score').textContent=count+' / '+state.total;
  $('sample-goal').textContent=state.sector.sample?(sampleMissing()?'△ Доставь образец':'✓ Образец доставлен'):'';
  document.querySelector('.workspace').classList.toggle('routing',!sonar);
  $('energy').textContent = fmt(Math.max(0,state.energy));
  $('battery').style.width = Math.max(0,state.energy*100/state.capacity)+'%';
  $('energy').classList.toggle('low',state.energy<40);
  $('hull').textContent = state.hull+'%'; $('hull').classList.toggle('low',state.hull<35);

  $('cargo-count').textContent = state.cargo.length+' / '+state.hold;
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
    btn.hidden=i>=state.total;
    if(btn.hidden)continue;
    btn.setAttribute('aria-pressed',i===state.channel);
    btn.dataset.found = obj.found; btn.dataset.loaded = obj.collected;
    btn.textContent = '0'+(i+1)+(obj.collected?' ✓':obj.found?' ◆':'');
    btn.title = obj.name+(obj.delivered?' на судне':obj.collected?' в трюме':obj.found?' найден':'');
  }
  $('reading').hidden = !last || needsDive();
  for(const field of ['.depth-line','.scale','.target'])document.querySelector(field).hidden=needsDive();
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
    $('strategy').disabled=busy;
    const search = state.search, ready = state.path.length>1, running = search && !search.done;
    $('route-step').disabled = busy || state.destination===state.position;
    showCalculation();
    $('route-step').hidden = state.destination===state.position || busy || aboard();
    document.querySelector('.path-data').hidden=running || !search;
    $('cost-label').textContent = 'Расход до цели';
    $('cost').textContent = ready ? fmt(pathCost())+' ⚡︎' : '—';
    $('route-status').textContent = ready || search ? state.routeInfo : state.destination===state.position ? point(state.position).name : 'Из точки «'+point(state.position).name+'»';

    state.shortcut=(!busy && (ready || (search?.done&&!search.found))) ? shortcut() : null;
    $('survey').hidden = !ready || busy || !state.shortcut;
  }
  controls(); guide(); helm(); renderer.updateMapNodes(); renderer.draw(performance.now());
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
$('strategy').onchange=e=>{
  state.strategy=e.target.value;
  if(state.search?.done)recalculate();
  message(); sync();
};
$('wait').onclick=()=>tactical({evade:true},shelters.has(state.position)?'Двигатель выключен. След потерян.':'Двигатель выключен на один ход.');
$('bait').onclick=()=>{state.aiming=!state.aiming;sync();};
$('sprint').onclick=sprint;
$('repair').onclick=repair;
$('route-step').onclick=()=>buildRoute(true);
$('cancel-route').onclick=()=>chooseGoal(state.destination);
$('survey').onclick=()=>{
  state.focus=state.shortcut.focus;
  state.survey=true;
  scan();
};
$('collect').onpointerdown=e=>{e.preventDefault();$('collect').setPointerCapture(e.pointerId);beginCollect();};
$('collect').onpointerup=$('collect').onpointercancel=stopCollect;
$('unload').onclick=unload;
function pause(){
  if((locked() && !state.question) || document.querySelector('dialog[open]'))return;
  $('pause').showModal();
}
$('pause-game').onclick=pause;
$('retry').onclick=$('again').onclick=()=>{
  $('result').close();
  reset(state.sector.number,state.sector.seed,state.module);
};
$('help').onclick=()=>$('intro').showModal();
$('result').oncancel=e=>e.preventDefault();
canvas.onclick=e=>{
  if(locked() || state.aiming)return;
  if(state.mode==='route'){
    if(state.shortcut && state.path.length>1){
      const p=renderer.project(...state.shortcut.focus);
      if(Math.hypot(p.x-e.offsetX,p.y-e.offsetY)<18)return explorePassage();
    }
    return message('Выбери точку маршрута');
  }
  let nearest, distance = renderer.dimensions.sx*.34;
  for(let x=0;x<=20;x++)for(let y=0;y<=16;y++){
    const p=renderer.project(x,y), d=Math.hypot(p.x-e.offsetX,p.y-e.offsetY);
    if(d<distance){nearest=[x,y,state.focus[2]];distance=d;}
  }
  if(nearest)aim(nearest);
  else message('Вне карты');
};
document.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]'))return;
  if(e.key==='Escape' && !state.aiming){e.preventDefault();pause();return;}
  if(state.aiming){
    if(e.key==='Escape'){state.aiming=false;sync();}
    return;
  }
  if(state.question || e.target.tagName==='SELECT')return;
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
bindPort(reset);
reset();
showPort();
animateOcean();
new ResizeObserver(() => renderer.resize()).observe(canvas.parentElement);
renderer.start(arrived);
