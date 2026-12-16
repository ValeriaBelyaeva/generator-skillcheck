// Camera rows are the screen right, screen down and viewer directions.
// The relief grid is rotated 25° in the terrain coordinate system.
const a = 25 * Math.PI / 180;
const X = [Math.cos(a), Math.sin(a), 0], Y = [-Math.sin(a), Math.cos(a), 0], Z = [0,0,1];
const minus = v => v.map(n => -n);
const views = {
  X: [minus(Y), minus(Z), X],
  Y: [X, minus(Z), Y],
  Z: [X, Y, Z]
};
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];

export function createCamera(chart, invalidate) {
  const pointer = new Map();
  const buttons = chart.querySelectorAll('[data-axis]');
  let zoom, dx, dy, start, dragged, axis;
  const camera = { reset, basis: [X,Y,Z] };

  function update() {
    Object.assign(camera, {dx,dy,zoom});
    for (const button of buttons) button.setAttribute('aria-pressed',button.dataset.axis===axis);
    document.getElementById('zoom-value').textContent = Math.round(zoom*100)+'%';
    invalidate();
  }
  function orient(rows, name) {
    [camera.right,camera.down,camera.front] = rows;
    axis = name;
    update();
  }
  function reset() {
    zoom=1; dx=dy=0;
    const c=Math.cos(.52), s=Math.sin(.52);
    orient([[1,0,0],[0,s,-c],[0,c,s]]);
  }
  function align(name) {
    orient(views[name],name);
  }
  for(const button of buttons) button.onclick=()=>align(button.dataset.axis);

  document.addEventListener('keydown',e=>{
    if(e.ctrlKey || e.metaKey || e.altKey || e.repeat || document.querySelector('dialog[open]'))return;
    if(e.target.matches('input,textarea,select,[contenteditable]'))return;
    const name=e.code.slice(3);
    if(e.code.startsWith('Key') && Object.hasOwn(views,name))align(name);
  });

  // Rotate in the plane of the drag and the view normal. No Euler poles,
  // pitch limits or sign switches when the model turns upside down.
  function rotate(x,y) {
    const length=Math.hypot(x,y);
    if(!length)return;
    const u=x/length, v=y/length, angle=length*.007;
    const c=Math.cos(angle), s=Math.sin(angle);
    const {right,down,front}=camera;
    const delta=front.map((n,i)=>(c-1)*(u*right[i]+v*down[i])+s*n);
    orient([
      right.map((n,i)=>n+u*delta[i]),
      down.map((n,i)=>n+v*delta[i]),
      front.map((n,i)=>c*n-s*(u*right[i]+v*down[i]))
    ]);
  }
  camera.axisPosition = vector => [dot(camera.right,vector),dot(camera.down,vector)];
  function pan(x,y) {
    dx += x; dy += y;
    update();
  }
  function scale(factor, x=0, y=0) {
    const next = Math.max(.45, Math.min(3.5, zoom*factor));
    dx = x + (dx-x)*next/zoom;
    dy = y + (dy-y)*next/zoom;
    zoom = next;
    update();
  }
  const controls = e => e.target.closest('.view-controls,.axes');
  chart.addEventListener('wheel', e => {
    if (controls(e)) return;
    e.preventDefault();
    if(pointer.size)return;
    const box = chart.getBoundingClientRect();
    scale(Math.exp(-e.deltaY*(e.deltaMode ? .04 : .0015)),
      e.clientX-box.left-box.width/2, e.clientY-box.top-box.height*.52);
  }, {passive:false});

  chart.addEventListener('pointerdown', e => {
    if (controls(e) || e.button>1 || pointer.size>=2) return;
    if (e.button===1) e.preventDefault();
    if (!pointer.size) {
      start = e;
      dragged = false;
    } else dragged = true;
    pointer.set(e.pointerId,e);
    // Keep a simple click on its original marker until a drag starts.
    e.target.setPointerCapture(e.pointerId);
  });
  chart.addEventListener('pointermove', e => {
    const prev = pointer.get(e.pointerId);
    if (!prev) return;
    if (!dragged && Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)<4) return;
    dragged = true;
    chart.classList.add('orbiting');
    if (!chart.hasPointerCapture(e.pointerId)) chart.setPointerCapture(e.pointerId);
    const x=e.clientX-prev.clientX, y=e.clientY-prev.clientY;
    pointer.set(e.pointerId,e);
    if (pointer.size===2) {
      const other = [...pointer.values()].find(p=>p!==e);
      const distance = p => Math.max(1,Math.hypot(other.clientX-p.clientX,other.clientY-p.clientY));
      const box = chart.getBoundingClientRect();
      scale(distance(e)/distance(prev),(prev.clientX+other.clientX-box.width)/2-box.left,
        (prev.clientY+other.clientY)/2-box.top-box.height*.52);
      pan(x/2,y/2);
    } else if (start.shiftKey) pan(x,y);
    else rotate(x,y);
  });
  function release(e) {
    if (e.type==='lostpointercapture' && e.target!==chart && chart.hasPointerCapture(e.pointerId)) return;
    pointer.delete(e.pointerId);
    if (!pointer.size) chart.classList.remove('orbiting');
  }
  for (const event of ['pointerup','pointercancel','lostpointercapture']) chart.addEventListener(event,release);
  chart.addEventListener('click', e => {
    if (dragged && e.detail && !controls(e)) e.stopPropagation();
  },true);
  document.getElementById('zoom-in').onclick = () => scale(1.2);
  document.getElementById('zoom-out').onclick = () => scale(1/1.2);
  document.getElementById('view-reset').onclick = reset;
  reset();
  return camera;
}
