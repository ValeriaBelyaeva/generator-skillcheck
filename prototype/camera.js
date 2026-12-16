// Orthographic orbit around the centre of the scan. Angles are in radians.
export function createCamera(chart, invalidate) {
  const pointer = new Map();
  let yaw, pitch, zoom, dx, dy, start, dragged;
  const camera = { reset };
  function update() {
    Object.assign(camera, {
      dx, dy, zoom, cos: Math.cos(yaw), sin: Math.sin(yaw),
      elevation: Math.sin(pitch), vertical: Math.cos(pitch)
    });
    document.getElementById('zoom-value').textContent = Math.round(zoom*100)+'%';
    invalidate();
  }
  function reset() {
    yaw = 0; pitch = .52; zoom = 1; dx = dy = 0;
    update();
  }
  function rotate(x,y) {
    yaw += x * .008;
    pitch += y * .008;
    update();
  }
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
  const controls = e => e.target.closest('.view-controls');
  chart.addEventListener('wheel', e => {
    if (controls(e)) return;
    e.preventDefault();
    const box = chart.getBoundingClientRect();
    scale(Math.exp(-e.deltaY*(e.deltaMode ? .04 : .0015)),
      e.clientX-box.left-box.width/2, e.clientY-box.top-box.height*.56);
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
        (prev.clientY+other.clientY)/2-box.top-box.height*.56);
      pan(x/2,y/2);
    } else if (e.shiftKey) pan(x,y);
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
