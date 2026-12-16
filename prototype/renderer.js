import { createCamera } from './camera.js?dive=9';

export function createMapRenderer({ canvas, nodes, edges, point, coords, at, match, fmt, covered, choosing, probeName, edgeBetween, isRouteBusy, selectChannel, aim, chooseGoal, probe }) {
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
  markers.clear();
  layer.replaceChildren(...[...state.known].map(id=>{
    const node=point(id);
    const button=document.createElement('button');
    button.className='node'; markers.set(button,()=>pos(id)); place(button,markers.get(button));
    button.title=at(id)?.name || node.name;
    button.setAttribute('aria-label','Выбрать: '+button.title);
    button.disabled=!!(state.moving || isRouteBusy());
    button.onclick=()=>state.mode==='sonar' ? aim([...coords(id),state.focus[2]]) : chooseGoal(id);
    return button;
  }));
  if(state.mode!=='sonar'||state.survey)return;
  function marker(position,name,onclick){
    const button=document.createElement('button');
    button.className='node marker';markers.set(button,position); place(button,position);
    button.setAttribute('aria-label',name);button.onclick=onclick;layer.append(button);
  }
  state.items.slice(0,3).forEach((item,index)=>{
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
  const z=.078*ridge+.095*rock(.98,-.28,.27,.39)+.062*rock(-.9,.37,.22,.21)
    -.055*rock(.48,.43,.32,.28)+.029*rock(-.34,-.03,.43,.4)
    +.010*Math.sin(6*u-3*v)*Math.cos(5*v)+.006*Math.sin(10*v+u)*Math.cos(9*u);
  return {x,y,z,r,a,ridge};
}
  function projectSurface(q) {
  const {width,height,sx}=dimensions;
  const {right,down,dx,dy}=camera;
  const z=q.z*2.35;
  return {
    x:width/2+dx+2*sx*(q.x*right[0]+q.y*right[1]+z*right[2]),
    y:height*.52+dy+2*sx*(q.x*down[0]+q.y*down[1]+z*down[2])
  };
}
  function updateView() {
    const {width,height}=dimensions;
    dimensions.sx=Math.min(width*.147,height*.157)*camera.zoom;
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
  background.width=canvas.width; background.height=canvas.height;
  const c=background.getContext('2d'), {height:h,dpr}=dimensions;
  c.scale(dpr,dpr);
  const radius=Math.min(w,h)*.43;
  const cx=w/2,cy=h*.52;
  const water=c.createRadialGradient(cx,cy,0,cx,cy,radius*1.65);
  water.addColorStop(0,'#0a3841');
  water.addColorStop(.6,'#07232e');
  water.addColorStop(1,'#06131e');
  c.fillStyle=water; c.fillRect(0,0,w,h);
  c.save();
  c.translate(cx,cy);
  c.strokeStyle='#52d1cf20';
  c.lineWidth=1;
  for(const size of [.34,.67,1]){
    c.beginPath();c.arc(0,0,radius*size,0,Math.PI*2);c.stroke();
  }
  for(let i=0;i<120;i++){
    c.rotate(Math.PI/60);
    c.strokeStyle=i%5?'#60cecc29':'#60cecc60';
    c.beginPath();c.moveTo(radius+3,0);c.lineTo(radius+(i%5?6:11),0);c.stroke();
  }
  c.restore();
  for(let i=1;i<2300;i++){
    const x=noise(i,1)*w,y=noise(i,3)*h;
    const k=noise(i,2),size=k>.98?1.8:1;
    c.fillStyle='rgba(141,223,246,'+(.03+k**7*.43)+')';c.fillRect(x,y,size,size);
  }
  return {lines,dots,background};
}
  function seabed() {
    mesh ??= buildMesh();
    const {width:w,height:h,dpr}=dimensions;
    terrain ??= document.createElement('canvas');
    if(terrain.width!==canvas.width)terrain.width=canvas.width;
    if(terrain.height!==canvas.height)terrain.height=canvas.height;
    const c=terrain.getContext('2d');
    c.setTransform(dpr,0,0,dpr,0,0);
    c.drawImage(mesh.background,0,0,w,h);
    mesh.lines.forEach((lines,i)=>{
      c.strokeStyle='rgba(72,239,213,'+Math.min(1,i/13)+')';
      c.lineWidth=(w<540 ? .8 : 1.1)+i/20;
      c.beginPath();
      for(const [a,b] of lines){
        const p=projectSurface(a),q=projectSurface(b);
        c.moveTo(p.x,p.y); c.lineTo(q.x,q.y);
      }
      c.stroke();
    });
    c.fillStyle='#71ffeb80';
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
  ctx.font=(dimensions.width<540?12:14)+'px monospace';
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
  const w=ctx.measureText(text).width+16,x=Math.max(w/2+3,Math.min(dimensions.width-w/2-3,p.x)),y=p.y+offset;
  ctx.fillStyle='#04151de8';ctx.beginPath();ctx.roundRect(x-w/2,y-11,w,22,6);ctx.fill();
  ctx.fillStyle=color;ctx.fillText(text,x,y);
}
  function vehicle(now) {
  const p=pos(state.position), m=state.moving;
  if(m){
    const t=Math.max(0,Math.min(1,(now-m.start)/m.duration)),k=t*t*(3-2*t),b=pos(m.to);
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
  ctx.fillStyle='#ffffff';ctx.shadowColor='#fff5bd88';ctx.shadowBlur=6;ctx.fill();
  ctx.restore();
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
  ctx.drawImage(terrain,0,0,w,h);
  const gold='#ffd17a',green='#adffff';
  for(const e of edges) if(state.knownEdges.has(e.key)){
    const a=pos(e.a),b=pos(e.b);
    line(a,b,'#000000bc',sonar?3:5);
    line(a,b,e.blocked?'#ed7969':e.current?'#80deff':sonar?'#d5fff3d4':'#d3fffb',sonar?1.2:1.8,e.blocked?[3,5]:sonar?[5,4]:[]);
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
      ctx.setLineDash([3,5]);ring(p,small?15:23,'#ffda94aa','#0009');ctx.setLineDash([]);
      label(p,'0'+(index+1),'#ffda94',0);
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
      ring(f,size,'#ffc763','#100d0480',1.3);
      for(const d of [-1,1]){
        line({x:f.x+d*size*.65,y:f.y},{x:f.x+d*size*1.5,y:f.y},gold,1.4);
        line({x:f.x,y:f.y+d*size*.65},{x:f.x,y:f.y+d*size*1.5},gold,1.4);
      }
      ring(f,2,null,gold);
      if(!item.readings.length || state.survey)label(f,state.survey?'Разведка':'Прицел 0'+(state.channel+1),gold,small?-25:-32);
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
      ring({x:0,y:0},age*sx*1.75,'rgba(118,255,238,'+(1-age)+')','rgba(74,245,220,'+(.085*(1-age))+')',1.5,sy/sx);
      ctx.restore();
      ctx.globalAlpha=1-age;
      for(const edge of pulse.fresh)line(pos(edge.a),pos(edge.b),edge.blocked?'#ff826d':green,3);
      ctx.globalAlpha=1;
    }
  }
  vehicle(now);

}

  function frame(now, arrived) {
    if (state.moving && now-state.moving.start>=state.moving.duration) arrived();
    if (viewChanged || now-lastDraw>33) { draw(now); lastDraw=now; }
    requestAnimationFrame(next => frame(next, arrived));
  }

  return { resetView:camera.reset, setState, setPulse, clear, resize, draw, updateMapNodes, probePosition, project, get dimensions() { return dimensions; }, start: arrived => requestAnimationFrame(now => frame(now, arrived)) };
}
