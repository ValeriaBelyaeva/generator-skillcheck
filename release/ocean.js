'use strict';

function animateOcean(){
  const canvas=document.getElementById('ocean');
  const ctx=canvas.getContext('2d');
  const port=document.getElementById('port');
  let last=0;
  const rect=(x,y,w,h,color)=>{
    ctx.fillStyle=color;
    ctx.fillRect(Math.floor(x),Math.floor(y),w,h);
  };
  function line(x,y,a,b,color){
    ctx.strokeStyle=color;
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(a,b);ctx.stroke();
  }
  function submarine(x,y){
    ctx.save();ctx.translate(x,Math.round(y));
    const beam=ctx.createLinearGradient(46,0,180,30);
    beam.addColorStop(0,'#83ffa948');beam.addColorStop(1,'#43fd8100');
    ctx.fillStyle=beam;
    ctx.beginPath();ctx.moveTo(47,1);ctx.lineTo(193,7);ctx.lineTo(163,76);ctx.closePath();ctx.fill();
    const bright='#b1ffb9',green='#50f77c',mid='#22a954',shadow='#0c512b',black='#021608';
    rect(-52,-16,7,30,mid);rect(-57,-13,4,24,green);
    rect(-60,-9,3,16,mid);rect(-53,-4,28,8,shadow);
    rect(-35,-11,72,23,mid);rect(-39,-7,81,15,green);
    rect(-28,-15,56,30,green);rect(-18,-18,35,3,bright);
    rect(-29,-13,55,2,bright);rect(-38,-5,84,11,green);
    rect(-38,1,83,6,mid);rect(-33,7,70,4,shadow);rect(-26,11,55,3,shadow);
    rect(-11,-25,19,10,green);rect(-8,-28,13,3,bright);rect(-6,-34,3,7,green);rect(-6,-35,9,3,green);
    rect(-10,-23,14,4,shadow);rect(-2,-23,5,4,mid);
    rect(17,-11,16,20,black);rect(14,-7,22,12,black);
    rect(18,-7,14,10,shadow);rect(19,-8,10,3,bright);rect(17,-5,4,5,green);
    for(let i=0;i<4;i++){rect(-27+i*8,-6,5,7,black);rect(-26+i*8,-5,3,3,bright);}
    rect(43,-2,6,5,bright);rect(-24,14,9,3,mid);rect(14,14,9,3,mid);
    rect(-27,17,53,2,green);rect(-5,9,9,5,black);
    ctx.restore();
  }
  function draw(now){
    requestAnimationFrame(draw);
    if(!port.open || now-last<55)return;
    last=now;
    const w=400,h=Math.round(w*canvas.clientHeight/canvas.clientWidth);
    if(canvas.width!==w || canvas.height!==h){canvas.width=w;canvas.height=h;}
    ctx.fillStyle='#010d07';ctx.fillRect(0,0,w,h);
    const t=now/1000;
    const x=155+Math.sin(t*.51)*5,y=h*.49+Math.sin(t*1.35)*3;
    const glow=ctx.createRadialGradient(x,y,5,x,y,216);
    glow.addColorStop(0,'#075129');glow.addColorStop(1,'#010d07');
    ctx.fillStyle=glow;ctx.fillRect(0,0,w,h);
    for(let i=0;i<104;i++){
      const px=(i*127-t*(3+i%6))%430,py=(i*61.41)%h;
      rect(px<0?px+430:px,py,1,1,i%4?'#298349':'#72f798');
    }
    for(let i=0;i<3;i++){
      const r=65+(t*22+i*52)%156;
      ctx.strokeStyle='rgba(77,255,124,'+(.34*(1-(r-65)/156))+')';
      ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.stroke();
    }
    for(let i=0;i<14;i++){
      const d=(t*17+i*9)%115;
      rect(x-59-d,y-1-d*.22+Math.sin(i*2+d*.1)*4,i%3?1:2,1,'#5cc57f');
    }
    submarine(x,y);
    for(let j=0;j<=22;j++){
      const ridge=(a,k)=>{
        const u=(a-210)/200;
        return h*(.76+k*.015-.22*u*u)+Math.cos(a*.039+k*.21)*9+Math.sin(a*.075+k*.31)*5+3*Math.sin(a*.15-k*.14);
      };
      ctx.beginPath();ctx.moveTo(-2,h);
      for(let a=-2;a<=408;a+=8)ctx.lineTo(a,ridge(a,j));
      ctx.lineTo(408,h);ctx.fillStyle='#010b05';ctx.fill();
      ctx.strokeStyle=j<12?'#188744':'#10502b';ctx.stroke();
      for(let a=-2;a<408;a+=8)line(a,ridge(a,j),a+(a-200)*.016,ridge(a+(a-200)*.016,j+1),'#1a713b');
    }
    for(let a=10;a<w;a+=10)rect(a,h-9,1,a%50?3:6,'#459958');
  }
  requestAnimationFrame(draw);
}
