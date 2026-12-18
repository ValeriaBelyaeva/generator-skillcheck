'use strict';

// The survey grid is rotated 25° in terrain coordinates.
const gridAngle = 25 * Math.PI / 180;
const X = [Math.cos(gridAngle), Math.sin(gridAngle), 0];
const Y = [-Math.sin(gridAngle), Math.cos(gridAngle), 0];
const Z = [0,0,1];
const quarter = Math.PI / 2;
const sensitivity = .4 * Math.PI / 180;
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];

function createCamera(chart, invalidate) {
  const pointers = new Map();
  const buttons = chart.querySelectorAll('[data-axis]');
  const readout = document.getElementById('zoom-value');
  const camera = {
    reset, basis: [X,Y,Z],
    axisPosition: vector => [dot(camera.right,vector),dot(camera.down,vector)],
    pixelsPerUnit: (width,height) => Math.min(width*.294,height*.314)*zoom
  };
  let yaw, pitch, zoom, pivot, axis, opposite;
  let start, mode, dragged, direction;

  // Turntable: yaw about world Z, pitch about the horizontal screen axis.
  // Rebuild the basis analytically so sequential drags cannot accumulate roll.
  function update() {
    const x=Math.cos(yaw), y=Math.sin(yaw);
    const c=Math.cos(pitch), s=Math.sin(pitch);
    camera.right=[x,y,0];
    camera.down=[-y*s,x*s,-c];
    camera.front=[-y*c,x*c,s];
    camera.pivot=pivot;
    for(const button of buttons) button.setAttribute('aria-pressed',button.dataset.axis===axis);
    readout.textContent=Math.round(zoom*100)+'%';
    invalidate();
  }
  function reset() {
    yaw=0; pitch=.52; zoom=1; pivot=[0,0,0]; axis=null;
    update();
  }
  function align(name, reverse=false) {
    axis=name;
    opposite=reverse;
    yaw=gridAngle-(name==='X'?quarter:0);
    pitch=name==='Z'?quarter:0;
    if(reverse) {
      if(name==='Z') pitch=-quarter;
      else yaw+=Math.PI;
    }
    update();
  }
  for(const button of buttons) button.onclick=()=>{
    const name=button.dataset.axis;
    align(name,axis===name && !opposite);
  };
  document.addEventListener('keydown',e=>{
    if(e.metaKey || e.altKey || e.repeat || document.querySelector('dialog[open]'))return;
    if(e.target.matches('input,textarea,select,[contenteditable]'))return;
    const name={KeyX:'X',KeyY:'Y',KeyZ:'Z',Numpad1:'Y',Numpad3:'X',Numpad7:'Z'}[e.code];
    if(!name || (e.ctrlKey && e.code.startsWith('Key')))return;
    e.preventDefault();
    align(name,e.ctrlKey);
  });

  // Moving the view changes the 3D point around which subsequent orbits turn.
  function pan(x,y) {
    const scale=camera.pixelsPerUnit(chart.clientWidth,chart.clientHeight);
    pivot=pivot.map((n,i)=>n-(x*camera.right[i]+y*camera.down[i])/scale);
    update();
  }
  function scale(factor, x=0, y=0) {
    const next=Math.max(.45,Math.min(3.5,zoom*factor));
    const offset=1-next/zoom;
    zoom=next;
    if(x || y) pan(x*offset,y*offset);
    else update();
  }
  chart.addEventListener('wheel',e=>{
    if(e.target.closest('.view-controls'))return;
    e.preventDefault();
    if(!pointers.size)scale(Math.exp(-e.deltaY*(e.deltaMode ? .04 : .0018)));
  },{passive:false});

  chart.addEventListener('pointerdown',e=>{
    if(!pointers.size)dragged=false;
    if(e.target.closest('.view-controls') || pointers.size>=2)return;
    const touch=e.pointerType==='touch';
    const gizmo=e.target.closest('.axes');
    if(e.button>1)return;
    if(e.button===1)e.preventDefault();
    if(!pointers.size){
      start=e;
      const select=e.button===0 && !touch && !gizmo && !e.altKey;
      mode=select?'select':e.shiftKey?'pan':e.ctrlKey?'zoom':'orbit';
      // Keep the horizontal direction fixed throughout a drag, even across a pole.
      direction=Math.cos(pitch)<-1e-8?-1:1;
    } else dragged=true;
    pointers.set(e.pointerId,e);
    e.target.setPointerCapture(e.pointerId);
  });
  chart.addEventListener('pointermove',e=>{
    const prev=pointers.get(e.pointerId);
    if(!prev)return;
    if(!dragged && Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)<3)return;
    dragged=true;
    if(mode==='select')return;
    chart.classList.add('orbiting');
    if(!chart.hasPointerCapture(e.pointerId))chart.setPointerCapture(e.pointerId);
    const x=e.clientX-prev.clientX, y=e.clientY-prev.clientY;
    pointers.set(e.pointerId,e);
    if(pointers.size===2){
      const other=[...pointers.values()].find(p=>p!==e);
      const distance=p=>Math.max(1,Math.hypot(other.clientX-p.clientX,other.clientY-p.clientY));
      const box=chart.getBoundingClientRect();
      scale(distance(e)/distance(prev),(prev.clientX+other.clientX-box.width)/2-box.left,
        (prev.clientY+other.clientY)/2-box.top-box.height*.52);
      pan(x/2,y/2);
    } else if(mode==='pan')pan(x,y);
    else if(mode==='zoom')scale(Math.exp(-y*.01));
    else {
      yaw+=direction*x*sensitivity;
      pitch+=y*sensitivity;
      axis=null;
      update();
    }
  });
  function release(e) {
    if(e.type==='lostpointercapture' && e.target!==chart && chart.hasPointerCapture(e.pointerId))return;
    pointers.delete(e.pointerId);
    if(!pointers.size)chart.classList.remove('orbiting');
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture']) chart.addEventListener(event,release);
  chart.addEventListener('click',e=>{
    if(dragged && e.detail)e.stopPropagation();
  },true);
  document.getElementById('zoom-in').onclick=()=>scale(1.2);
  document.getElementById('zoom-out').onclick=()=>scale(1/1.2);
  document.getElementById('view-reset').onclick=reset;
  reset();
  return camera;
}
