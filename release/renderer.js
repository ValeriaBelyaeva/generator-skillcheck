import { shelters } from './hunt.js?route=3';
import { createCamera } from './camera.js';

export function createMapRenderer({ canvas, nodes, edges, point, coords, at, match, fmt, covered, choosing, probeName, edgeBetween, locked, selectChannel, aim, navigate, probe, needsDive, useBait, move, exits, listeningSteps, quietProbe, approach, chooseVertex }) {
  const $ = id => document.getElementById(id);
  const ctx = canvas.getContext('2d');
  let state;
  let dimensions;
  let pulse = null;
  let terrain = null;
  let mesh, viewChanged;
  const camera = createCamera(canvas.parentElement, () => {
    viewChanged = true;
  });
  const markers = new Map();
  let steps=[],entries=[];
  function place(button,position) {
    const p = position();
    button.style.left = p.x+'px';
    button.style.top = p.y+'px';
  }
  let lastDraw = 0;
  const current = () => state.items[state.channel];

  function setState(next) { state = next; }
  function setPulse(next) { pulse = next; }
  function clear() { mesh = null; terrain = null; pulse = null; }

  function updateMapNodes() {
  const layer=$('map-nodes');
  steps=locked() || state.aiming || (state.sector.training && !state.path.length) ? [] : state.mode==='route' ? exits() : listeningSteps();
  entries=state.mode==='sonar' && needsDive() && !state.aiming && state.cargo.length<state.hold && !locked() ? current().zone.slice(0,2) : [];
  markers.clear();
  layer.replaceChildren(...[...state.known].map(id=>{
    const node=point(id);
    const button=document.createElement('button');
    button.className='node'; markers.set(button,()=>pos(id)); place(button,markers.get(button));
    button.title=state.aiming?'Приманка: '+node.name:entries.includes(id)?'К сигналу: '+node.name:
      steps.includes(id)?(state.mode==='route'?'Плыть: ':'Тихий замер: ')+node.name:at(id)?.name || node.name;
    button.setAttribute('aria-label','Выбрать: '+button.title);
    button.disabled=locked() || (state.aiming && (!id || id===state.position)) || (state.sector.training && !steps.includes(id));
    if(state.question?.choices?.some(([candidate])=>candidate===id)){
      button.disabled=false;
      button.onclick=()=>chooseVertex(id);
      return button;
    }
    button.onclick=()=>state.aiming ? useBait(id) : entries.includes(id) ? approach(id) :
      steps.includes(id) ? (state.mode==='route'?move(id):quietProbe(id)) :
      state.mode==='sonar' ? aim([...coords(id),state.focus[2]]) : navigate(id);
    return button;
  }));
  if(state.mode!=='sonar'||state.survey||state.aiming||needsDive())return;
  function marker(position,name,onclick){
    const button=document.createElement('button');
    button.className='node marker';markers.set(button,position); place(button,position);
    button.setAttribute('aria-label',name);button.onclick=onclick;layer.append(button);
  }
  state.items.filter(i=>i.required).forEach((item,index)=>{
    if(!item.found && index!==state.channel)marker(()=>project(...item.hint),'Искать '+item.name.toLowerCase(),()=>selectChannel(index));
  });
  if(choosing()){
    const hj=state.searches[state.channel];
    for(const sign of [-1,1])marker(()=>probePosition(sign),'Проба '+probeName(hj,sign),()=>probe(sign));
  }
}
  function probePosition(sign){
  const focus=state.searches[state.channel].next(sign),p=project(...focus);
  p.y+=(focus[2]-4)*(dimensions.width<540?9:15);
  return p;
}
  function relief(u,v) {
  const [c,s]=camera.basis[0];
  const x=c*u-s*v, y=s*u+c*v;
  const r=Math.hypot(x,y), a=Math.atan2(y,x);
  const lip=1.16+.065*Math.sin(3*a+.6)+.06*Math.cos(5*a);
  const ridge=Math.exp(-(((r-lip)/.19)**2))*Math.max(0,.35-.75*y);
  const rock=(cx,cy,w,d)=>Math.exp(-(((x-cx)/w)**2+((y-cy)/d)**2));
  const shift=state.sector.number*.72;
  const z=.028*Math.sin(shift)*Math.sin(4*u+shift)*Math.cos(3*v-shift)+.078*ridge+.095*rock(.98,-.28,.27,.39)+.062*rock(-.9,.37,.22,.21)
    -.055*rock(.48,.43,.32,.28)+.029*rock(-.34,-.03,.43,.4)
    +.010*Math.sin(6*u-3*v)*Math.cos(5*v)+.006*Math.sin(10*v+u)*Math.cos(9*u);
  return {x,y,z,r,a,ridge};
}
  function projectSurface(q) {
  const {width,height,sx}=dimensions;
  const {right,down,pivot}=camera;
  const x=q.x-pivot[0], y=q.y-pivot[1], z=q.z*2.35-pivot[2];
  return {
    x:width/2+2*sx*(x*right[0]+y*right[1]+z*right[2]),
    y:height*.52+2*sx*(x*down[0]+y*down[1]+z*down[2])
  };
}
  function updateView() {
    const {width,height}=dimensions;
    dimensions.sx=camera.pixelsPerUnit(width,height)/2;
    dimensions.sy=dimensions.sx*Math.abs(camera.front[2]);
    updateAxes();
    for(const [button,position] of markers) place(button,position);
    viewChanged=false;
  }
  function project(x,y) {return projectSurface(relief((x-10)/8,(y-8)/6));}
  function pos(id) { return project(...coords(id)); }
  function resize() {
  const {width,height} = canvas.getBoundingClientRect();
  const dpr = Math.min(2,window.devicePixelRatio || 1);
  canvas.width = Math.round(width*dpr); canvas.height = Math.round(height*dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  dimensions = {width,height,dpr};
  mesh=null; terrain=null; markers.clear(); updateView(); updateMapNodes(); draw(performance.now());
}
  // Cache world-space vertices and group lines by intensity for interactive rotation.
  function buildMesh() {
  const w=dimensions.width;
  const lines=Array.from({length:16},()=>[]);
  const dots=[];
  const noise=(i,j)=>{const v=Math.sin(i*12.9898+j*78.233)*43758.5453;return v-Math.floor(v);};
  const known=[...state.known].map(id=>[(point(id).x-10)/8,(point(id).y-8)/6]);
  const step=w<540?1/10:1/14;
  const stroke=(a,b,t)=>{
    lines[Math.min(15,Math.round(t*15))].push([a,b]);
  };
  const vertex=(u,v)=>{
    const q=relief(u,v);
    const boundary=1.50+.045*Math.sin(q.a*4)+.065*Math.cos(q.a*3+.4)+.03*Math.sin(q.a*9);
    const outer=boundary-q.r;
    const k=noise(u,v);
    if(outer<-.032*k)return null;

    let echo=0;
    for(const [x,y] of known)echo=Math.max(echo,1-Math.hypot(u-x,v-y)/.47);
    const slope=Math.abs(relief(u+.035,v).z-q.z)+Math.abs(relief(u,v+.035).z-q.z);
    const t=(.17+.39*q.ridge+.15*echo+8.8*slope+.13*k)*Math.min(1,Math.max(.08,outer*7+k*.28));
    return {...q,t};
  };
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
        const p={x:q.x*(1+f*.08),y:q.y-.05*f,z:q.z+z};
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
      if(left)stroke(left,p,(left.t+p.t)/2);
      if(back)stroke(back,p,(back.t+p.t)/2);
      if(noise(i,j)>.7)dots.push(p);
      if(p.t>.38 || !back || !left)for(let k=0;k<4;k++){
        dots.push({x:p.x+(noise(j,k+i)-.5)*.065,y:p.y+(noise(i,j+k)-.5)*.065,
          z:p.z+(noise(k+i,j)-.5)*.02});
      }
    }
    prev=row;
  }
  const background=document.createElement('canvas');
  // Render the wireframe at a fixed pixel density, independently of the HUD.
  background.width=Math.round(w); background.height=Math.round(dimensions.height);
  const c=background.getContext('2d'), h=dimensions.height;
  c.fillStyle='#000'; c.fillRect(0,0,w,h);
  c.fillStyle='#49ff7366';
  for(let i=1;i<470;i++){
    const x=Math.floor(noise(i,1)*w),y=Math.floor(noise(i,3)*h);
    c.fillRect(x,y,1,1);
  }
  return {lines,dots,background};
}
  function seabed() {
    mesh ??= buildMesh();
    const {width:w,height:h}=dimensions;
    terrain ??= document.createElement('canvas');
    const pixel=w<540?1:1.45;
    const width=Math.round(w/pixel),height=Math.round(h/pixel);
    if(terrain.width!==width)terrain.width=width;
    if(terrain.height!==height)terrain.height=height;
    const c=terrain.getContext('2d');
    c.setTransform(width/w,0,0,height/h,0,0);
    c.drawImage(mesh.background,0,0,w,h);
    mesh.lines.forEach((lines,i)=>{
      c.strokeStyle='rgba(56,255,100,'+Math.min(1,i/13)+')';
      c.lineWidth=(w<540 ? .8 : 1.1)+i/20;
      c.beginPath();
      for(const [a,b] of lines){
        const p=projectSurface(a),q=projectSurface(b);
        c.moveTo(p.x,p.y); c.lineTo(q.x,q.y);
      }
      c.stroke();
    });
    c.fillStyle='#69ff8280';
    for(const dot of mesh.dots){
      const p=projectSurface(dot);
      c.fillRect(p.x,p.y,1.4,1.4);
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
  ctx.font=/^0[123]$/.test(text) ? '10px "Press Start 2P", monospace' :
    'bold '+(dimensions.width<540?13:15)+'px Play, monospace';
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
  const w=ctx.measureText(text).width+16,x=Math.max(w/2+3,Math.min(dimensions.width-w/2-3,p.x)),y=p.y+offset;
  ctx.fillStyle='#000';ctx.fillRect(x-w/2,y-10,w,20);
  ctx.fillStyle=color;ctx.fillText(text,x,y);
}
  function vehicle(now) {
  let p=pos(state.position), target=state.path[1];
  const m=state.moving;
  if(m){
    const progress=Math.max(0,Math.min(.99999,(now-m.start)/m.duration))*(m.path.length-1);
    const index=Math.floor(progress),t=progress-index,k=t*t*(3-2*t);
    target=m.path[index+1]; p=pos(m.path[index]);
    const b=pos(target);
    p.x+=(b.x-p.x)*k;p.y+=(b.y-p.y)*k;
  }
  ctx.save();ctx.translate(p.x,p.y);
  if(target!==undefined){
    const from=pos(state.position),to=pos(target);
    ctx.rotate(Math.atan2(to.y-from.y,to.x-from.x)+Math.PI/2);
  }
  if(dimensions.width<540)ctx.scale(.74,.74);
  ctx.beginPath();ctx.moveTo(0,-16);ctx.lineTo(14,11);ctx.lineTo(0,6);ctx.lineTo(-14,11);ctx.closePath();
  ctx.strokeStyle='#050603';ctx.lineWidth=3;ctx.stroke();
  ctx.fillStyle='#efffef';ctx.shadowColor='#67ff87aa';ctx.shadowBlur=6;ctx.fill();
  ctx.restore();
}
  function drawHunter(now) {
  const hunter=state.hunter, small=dimensions.width<540;
  const dest=pos(hunter.position), next=pos(hunter.next);
  const prev=pos(hunter.previous ?? hunter.position);
  const t=Math.max(0,Math.min(1,(now-hunter.movedAt)/340 || 0));
  const p={x:prev.x+(dest.x-prev.x)*t,y:prev.y+(dest.y-prev.y)*t};
  const color=hunter.stun?'#a0a6b0':'#ff685c';
  if(hunter.lure){
    const buoy=pos(hunter.lure.id);
    ring(buoy,10+now%1300/50,'#83deff',null,1.5);
    label(buoy,'Буй '+hunter.lure.turns,'#83deff',-25);
  }
  if(hunter.next!==hunter.position){
    line(dest,next,'#ff746f',2,[5,5]);
    const angle=Math.atan2(next.y-dest.y,next.x-dest.x);
    ctx.save();ctx.translate(next.x,next.y);ctx.rotate(angle);
    for(const dir of [-1,1])line({x:-10,y:0},{x:-18,y:dir*5},color,2);
    ctx.restore();
    ring(next,10,color,'#ff463421',1.3);
  }
  ctx.save();
  ctx.translate(p.x,p.y);
  ctx.rotate(Math.atan2(next.y-p.y,next.x-p.x));
  const scale=small?.62:1;
  ctx.scale(scale,scale);
  const glow=ctx.createRadialGradient(0,0,1,0,0,65);
  glow.addColorStop(0,'#ff3e305e');glow.addColorStop(1,'#ff3e3000');
  ring({x:0,y:0},65,null,glow);
  const wave=Math.sin(now/320);
  ctx.strokeStyle=color;ctx.lineWidth=1.6;
  ctx.shadowColor=color;ctx.shadowBlur=7;
  ctx.beginPath();ctx.moveTo(-8,0);ctx.bezierCurveTo(-24,12*wave,-26,-13*wave,-46,-6*wave);ctx.stroke();
  for(const side of [-1,1]){
    ctx.save();ctx.scale(1,side);
    ctx.beginPath();ctx.moveTo(17,0);ctx.quadraticCurveTo(14,9,-14+wave*4,24+wave*4);
    ctx.quadraticCurveTo(-7,12,-14,0);
    ctx.fillStyle=hunter.stun?'#323b45':'#5f1516';ctx.fill();ctx.stroke();
    for(let i=0;i<4;i++)line({x:8-i*4,y:2},{x:4-i*4,y:6+i*2},color,1);
    ctx.restore();
  }
  ring({x:10,y:0},3,null,'#fff0c0');
  ctx.restore();
  if(!small || !state.turn && !entries.length)label(p,hunter.stun?'Затих':'Хищник',color,small?-22:-34);
  if(now-state.hitAt<550){
    ctx.strokeStyle='rgba(255,66,33,'+(.8-(now-state.hitAt)/700)+')';
    ctx.lineWidth=14;ctx.strokeRect(0,0,dimensions.width,dimensions.height);
  }
}
  const axisButtons = [...document.querySelectorAll('.axes button')];
  function updateAxes() {
    const points = camera.basis.map(camera.axisPosition);
    // Keep all three targets usable even in an exact side view.
    for(let i=0;i<points.length;i++){
      const p=points[i];
      for(const q of points.slice(i+1)){
        const dx=p[0]-q[0], dy=p[1]-q[1], distance=Math.hypot(dx,dy);
        if(distance>=.98)continue;
        // Separate overlapping handles perpendicular to their shared direction.
        const angle=Math.atan2(p[1]+q[1],p[0]+q[0])+Math.PI/2;
        const sign=dx*Math.cos(angle)+dy*Math.sin(angle)<0 ? -1 : 1;
        const offset=sign*Math.sqrt(.98**2-distance**2)/2;
        const x=offset*Math.cos(angle), y=offset*Math.sin(angle);
        p[0]+=x; p[1]+=y; q[0]-=x; q[1]-=y;
      }
    }
    axisButtons.forEach((button,i)=>{
      const [x,y]=points[i];
      button.style.left=(50+x*34)+'%';
      button.style.top=(50+y*34)+'%';
      const line=$('axis-'+button.dataset.axis);
      line.setAttribute('x2',50+x*34);
      line.setAttribute('y2',50+y*34);
    });
  }
  function draw(now) {
  const redraw=viewChanged;
  if(redraw)updateView();
  const {width:w,height:h,sx,sy}=dimensions;
  const sonar=state.mode==='sonar', small=w<540;
  if(redraw || !terrain)seabed();
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(terrain,0,0,w,h);
  const bright='#e5ffe5',green='#8fff9d';
  for(const e of edges) if(state.knownEdges.has(e.key)){
    const a=pos(e.a),b=pos(e.b);
    line(a,b,'#000000bc',sonar?3:5);
    line(a,b,e.blocked?'#c3ffc0':e.current?'#8effa2':sonar?'#c9ffd5dc':'#90ff9a',sonar?1.2:1.8,e.blocked?[3,5]:sonar?[5,4]:[]);
    if(e.blocked){
      const x=(a.x+b.x)/2,y=(a.y+b.y)/2;
      for(const k of [-1,1])line({x:x-5,y:y-5*k},{x:x+5,y:y+5*k},'#efffef',2.5);
    }else if(e.current)for(let i=0;i<3;i++){
      const t=(now/1900+i/3)%1;
      ring({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t},2.4,null,'#dfffdf');
    }
  }
  if(state.question){
    const edge=state.question.edge;
    for(const id of state.search.settled)ring(pos(id),13,'#a3e59699','#a6eb8e33');
    for(const [id,cost] of state.question.choices ?? []){
      ring(pos(id),11,bright,'#ceffcf33');
      label(pos(id),cost.toLocaleString('ru',{maximumFractionDigits:3}),bright,-21);
    }
    if(edge){
      line(pos(edge.from),pos(edge.to),'#6befe5',4);
      for(const id of [edge.from,edge.to])ring(pos(id),15,'#6befe5','#6befe522',2);
    }
  }
  ctx.shadowBlur=10;ctx.shadowColor='#85ff95';
  for(let i=1;i<state.path.length;i++)line(pos(state.path[i-1]),pos(state.path[i]),bright,3.5);
  ctx.shadowBlur=0;
  for(const id of state.known) {
    const p=pos(id),item=at(id);
    if(shelters.has(id)){
      ctx.save();ctx.translate(p.x,p.y);
      ctx.strokeStyle='#6befe5';ctx.lineWidth=2;
      ctx.strokeRect(-10,-10,20,20);
      ctx.restore();
    }
    if(id!==state.position || state.moving)ring(p,id===0?8:sonar?3.5:5,green,'#030703',1.4);
    if(item) {
      ctx.save();ctx.translate(p.x,p.y);ctx.fillStyle=item.required?bright:'#4aff75';ctx.shadowColor=ctx.fillStyle;ctx.shadowBlur=12;
      ctx.beginPath();ctx.moveTo(0,-10);ctx.lineTo(9,item.required?0:7);if(item.required)ctx.lineTo(0,10);ctx.lineTo(-9,item.required?0:7);ctx.closePath();ctx.fill();ctx.restore();
      if(item.required)label(p,small?'Р'+item.id[1]:item.name,bright,24);
    }
    if(!sonar && id===state.destination && id!==state.position)ring(p,15+2*Math.sin(now/350),bright,null,2);
  }
  label(pos(0),state.position===0&&!state.moving?'Вы · судно':'Судно',green,small?-21:-26);
  if(!sonar && state.shortcut){
    const path=state.shortcut.path;
    for(let i=1;i<path.length;i++){
      const e=edgeBetween(path[i-1],path[i]);
      if(!state.knownEdges.has(e.key))line(pos(path[i-1]),pos(path[i]),'#dcffdc',2,[4,5]);
    }
    const p=project(...state.shortcut.focus);
    label(p,'?',bright,0);
  }
  for(const id of entries){
    ring(pos(id),15+2*Math.sin(now/280),bright,'#57ff7722',2);
    const other=entries.find(n=>n!==id);
    label(pos(id),point(id).name,bright,pos(id).y<pos(other).y ? -23 : 23);
  }
  if(sonar && !state.survey && !needsDive()){
    state.items.filter(i=>i.required).forEach((item,index)=>{
      if(item.found || state.channel===index)return;
      const p=project(...item.hint);
      ctx.setLineDash([3,5]);ring(p,small?15:23,'#baffc4aa','#0009');ctx.setLineDash([]);
      label(p,'0'+(index+1),'#baffc4',0);
    });
  }
  if(sonar && !needsDive() && (state.survey || !current().found || !match(state.focus,[...coords(current().node),current().depth]))){
    const item=current(),[x,y,z]=state.focus,p=project(x,y);
    if(!item.found){
      for(const reading of item.readings.slice(-8)){
        const rp=project(...reading.focus);
        ring(rp,2+reading.signal*.035,'#020502',reading.signal>65?'#dfffe1':'#6dff8277');
      }
    }
    if(choosing()){
      const hj=state.searches[state.channel];
      if(hj.axis!==2)for(const e of edges){
        if(state.knownEdges.has(e.key))continue;
        const minus=covered(e,hj.next(-1)),plus=covered(e,hj.next(1));
        if(!minus&&!plus)continue;
        const a=pos(e.a),b=pos(e.b);
        const color=minus&&plus?bright:minus?'#43ff72':'#e0ffe0';
        line(a,b,'#000',4);
        line(a,b,color,1.8,[4,4]);
        label({x:(a.x+b.x)/2,y:(a.y+b.y)/2},minus&&plus?'±':minus?'−':'+',color,0);
      }
      for(const sign of [-1,1]){
        const v=probePosition(sign);
        const r=small?8:11,color=sign<0?'#43ff72':'#e0ffe0';
        ring(v,r,color,'#000000',1.5);
        line({x:v.x-r*.52,y:v.y},{x:v.x+r*.52,y:v.y},color,1.8);
        if(sign>0)line({x:v.x,y:v.y-r*.52},{x:v.x,y:v.y+r*.52},color,1.8);
      }
    } else {
      const f={x:p.x,y:p.y+(z-4)*(small?9:15)};
      if(z!==4)line(p,f,bright,1.4,[3,3]);
      const size=small?10:14;
      ring(f,size,'#e0ffe0','#00000080',1.3);
      for(const d of [-1,1]){
        line({x:f.x+d*size*.65,y:f.y},{x:f.x+d*size*1.5,y:f.y},bright,1.4);
        line({x:f.x,y:f.y+d*size*.65},{x:f.x,y:f.y+d*size*1.5},bright,1.4);
      }
      ring(f,2,null,bright);
      if(!item.readings.length || state.survey)label(f,state.survey?'Разведка':'Прицел 0'+(state.channel+1),bright,small?-25:-32);
    }
  }
  if(pulse){
    const age=Math.max(0,(now-pulse.time)/1050);
    if(age>=1)pulse=null;
    else {
      const centre=project(...pulse.focus);
      ctx.save();
      ctx.translate(centre.x,centre.y);
      ctx.rotate(Math.atan2(camera.down[2],camera.right[2])+Math.PI/2);
      ring({x:0,y:0},age*sx*1.75,'rgba(145,255,161,'+(1-age)+')','rgba(75,255,120,'+(.085*(1-age))+')',1.5,sy/sx);
      ctx.restore();
      ctx.globalAlpha=1-age;
      for(const edge of pulse.fresh)line(pos(edge.a),pos(edge.b),edge.blocked?'#d5ffd9':green,3);
      ctx.globalAlpha=1;
    }
  }
  for(const id of steps){
    const danger=state.hunter.risk(id,state.beacon===1)>=40;
    ring(pos(id),small?9:14,danger?'#ff746f':'#57ff77',danger?'#ff463433':'#57ff771c',2);
  }
  if(!state.hunter.asleep && !state.question)drawHunter(now);
  vehicle(now);

}

  function frame(now, arrived) {
    if ($('port').open) return requestAnimationFrame(next=>frame(next,arrived));
    if (state.moving && now-state.moving.start>=state.moving.duration) arrived();
    if (viewChanged || now-lastDraw>33) { draw(now); lastDraw=now; }
    requestAnimationFrame(next => frame(next, arrived));
  }

  return { resetView:camera.reset, setState, setPulse, clear, resize, draw, updateMapNodes, probePosition, project, get dimensions() { return dimensions; }, start: arrived => requestAnimationFrame(now => frame(now, arrived)) };
}
