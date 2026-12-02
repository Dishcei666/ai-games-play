(function (root, factory) {
  'use strict';
  const api = factory(root, typeof module === 'object' && module.exports ? require('./engine.js') : root.ZumaEngine);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ZumaRenderer = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root, E) {
  'use strict';
  const WIDTH = 960, HEIGHT = 640, RADIUS = 16;
  const PALETTE = Object.freeze({
    red: Object.freeze({light:'#f58a76',base:'#bc343f',dark:'#591d2a',mark:'#fff1cf'}),
    blue: Object.freeze({light:'#b6e5fb',base:'#347db3',dark:'#173d70',mark:'#e8f3de'}),
    gold: Object.freeze({light:'#fff0a8',base:'#d6b345',dark:'#7d6021',mark:'#fff9dc'}),
    green: Object.freeze({light:'#cef0b5',base:'#559967',dark:'#214f42',mark:'#eff4cf'})
  });
  const cache = new WeakMap();
  const clamp = (n,a,b) => Math.max(a,Math.min(b,n));
  const finite = Number.isFinite;
  function roundRect(c,x,y,w,h,r) {
    c.beginPath();c.moveTo(x+r,y);c.lineTo(x+w-r,y);c.quadraticCurveTo(x+w,y,x+w,y+r);
    c.lineTo(x+w,y+h-r);c.quadraticCurveTo(x+w,y+h,x+w-r,y+h);c.lineTo(x+r,y+h);
    c.quadraticCurveTo(x,y+h,x,y+h-r);c.lineTo(x,y+r);c.quadraticCurveTo(x,y,x+r,y);c.closePath();
  }
  function ellipse(c,x,y,rx,ry,angle=0) { c.beginPath();c.ellipse(x,y,rx,ry,angle,0,Math.PI*2); }
  function circle(c,x,y,r) {c.beginPath();c.arc(x,y,r,0,Math.PI*2);}
  function line(c,points) {c.beginPath();points.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));}
  function random(seed) {let n=seed>>>0;return()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};}

  function leaf(c,x,y,size,angle,tone=0) {
    c.save();c.translate(x,y);c.rotate(angle);
    const g=c.createLinearGradient(-size*.32,0,size*.3,-size);
    g.addColorStop(0,tone?'#284a28':'#1e422b');g.addColorStop(.42,tone?'#76924a':'#557d3e');g.addColorStop(.7,tone?'#a0ac59':'#849c4e');g.addColorStop(1,'#284d2b');
    c.fillStyle=g;c.shadowColor='#172b1b66';c.shadowBlur=4;c.shadowOffsetY=3;
    c.beginPath();c.moveTo(0,5);c.bezierCurveTo(-size*.38,-size*.23,-size*.3,-size*.83,0,-size);
    c.bezierCurveTo(size*.34,-size*.62,size*.38,-size*.15,0,5);c.fill();
    c.shadowColor='transparent';c.strokeStyle='#b2bb6b55';c.lineWidth=.9;c.beginPath();c.moveTo(0,3);c.quadraticCurveTo(-3,-size*.55,0,-size*.93);c.stroke();
    c.strokeStyle='#153b2b55';c.lineWidth=.65;
    for(let i=1;i<5;i++){const yy=-size*i/6;c.beginPath();c.moveTo(-1,yy+4);c.lineTo(-size*.19,yy-7);c.moveTo(0,yy+4);c.lineTo(size*.2,yy-7);c.stroke();}
    c.restore();
  }
  function foliage(c) {
    const rnd=random(25764);
    for(const [x,y,rotation] of [[18,25,-.4],[941,8,.9],[9,625,-1.2],[954,626,2.4]]) {
      c.save();c.translate(x,y);c.rotate(rotation);
      for(let i=0;i<8;i++)leaf(c,(rnd()-.5)*32,(rnd()-.5)*36,38+rnd()*50,(rnd()-.5)*3.7,i%2);
      c.restore();
    }
    for(let i=0;i<11;i++){
      const side=i%2===0;leaf(c,side?9:950,76+i*46,25+rnd()*24,side?Math.PI*.37:-Math.PI*.37,i%3===0);
    }
    for(const [x,y,rotation]of [[24,91,-.5],[936,527,2.8]]){
      c.save();c.translate(x,y);c.rotate(rotation);c.strokeStyle='#61743c';c.lineWidth=3;c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(18,-31,3,-74);c.stroke();
      for(let i=0;i<6;i++){leaf(c,8,-i*11,18-i*.7,-.9);leaf(c,9,-i*11,18-i*.7,.9);}c.restore();
    }
  }
  function carvedCorner(c,x,y,rotation) {
    c.save();c.translate(x,y);c.rotate(rotation);c.shadowColor='#26331777';c.shadowBlur=4;c.shadowOffsetY=3;
    const stone=c.createLinearGradient(-23,-28,25,24);stone.addColorStop(0,'#d9d19c');stone.addColorStop(.5,'#b4ad77');stone.addColorStop(1,'#787c4f');
    roundRect(c,-24,-29,48,58,4);c.fillStyle=stone;c.fill();c.shadowColor='transparent';c.strokeStyle='#eeebbf88';c.lineWidth=2;c.stroke();
    c.strokeStyle='#76784c';c.lineWidth=4;c.lineJoin='miter';c.beginPath();c.moveTo(-12,-15);c.lineTo(13,-15);c.lineTo(13,12);c.lineTo(-10,12);c.lineTo(-10,-5);c.lineTo(4,-5);c.lineTo(4,3);c.stroke();
    c.strokeStyle='#f1ebbb55';c.lineWidth=1;c.translate(-1,-1);c.stroke();c.restore();
  }
  function floor(c,level) {
    c.fillStyle='#58653a';c.fillRect(0,0,WIDTH,HEIGHT);
    const base=c.createRadialGradient(410,265,40,480,320,650);base.addColorStop(0,'#e1d397');base.addColorStop(.65,'#cfc28c');base.addColorStop(1,'#969c64');
    c.fillStyle=base;c.fillRect(17,11,926,620);
    const rnd=random(724+level.id*5);
    const rows=[[-11,83,[28,200,353,539,755,958]], [83,203,[-35,147,333,575,796,994]], [203,337,[-9,222,430,683,952]], [337,473,[-49,162,355,602,813,979]], [473,656,[17,211,435,624,889,1010]]];
    for(const [y,bottom,xs]of rows)for(let j=0;j<xs.length-1;j++){
      const x=xs[j]+2,w=xs[j+1]-x-3,h=bottom-y-5;
      c.save();c.shadowColor='#4f593d9c';c.shadowBlur=3;c.shadowOffsetY=2;
      const edge=5+rnd()*4;
      c.beginPath();c.moveTo(x+edge,y+3);c.lineTo(x+w*.43,y+1+rnd()*3);c.lineTo(x+w-edge,y+3);
      c.quadraticCurveTo(x+w,y+4,x+w-1,y+edge);c.lineTo(x+w-3+rnd()*3,y+h*.57);c.lineTo(x+w-1,y+h-edge);
      c.quadraticCurveTo(x+w-1,y+h,x+w-edge,y+h);c.lineTo(x+w*.39,y+h-2+rnd()*3);c.lineTo(x+edge,y+h);
      c.quadraticCurveTo(x,y+h-1,x+1,y+h-edge);c.lineTo(x+2,y+h*.45);c.lineTo(x,y+edge);c.quadraticCurveTo(x,y+3,x+edge,y+3);c.closePath();
      const tile=c.createLinearGradient(x,y,x+w,bottom);
      tile.addColorStop(0,'#e5d59c');tile.addColorStop(.26,j%2?'#dcc88c':'#d2bd7b');tile.addColorStop(1,'#c4b079');c.fillStyle=tile;c.fill();
      c.shadowColor='transparent';c.strokeStyle='#e7dca986';c.lineWidth=2;c.stroke();c.restore();
      c.strokeStyle='#8f8b5655';c.lineWidth=1;
      for(let k=0;k<3;k++){const px=x+12+rnd()*Math.max(1,w-24),py=y+12+rnd()*Math.max(1,h-24);c.beginPath();c.moveTo(px,py);c.lineTo(px+9+rnd()*17,py-3+rnd()*7);c.stroke();}
      if(j%3===1){const xx=x+w*.74,yy=y+h*.57;c.beginPath();c.moveTo(xx-15,yy+15);c.lineTo(xx,yy+2);c.lineTo(xx+8,yy);c.lineTo(xx+19,yy-15);c.lineTo(xx+29,yy-20);c.stroke();}
    }
    c.strokeStyle='#817e4b88';c.lineWidth=1.15;c.beginPath();c.moveTo(402,438);c.lineTo(417,422);c.lineTo(425,402);c.lineTo(443,395);c.lineTo(463,371);c.lineTo(482,363);c.stroke();
    c.strokeStyle='#f5e4aa77';c.translate(1,1);c.stroke();c.translate(-1,-1);
    const shade=c.createRadialGradient(480,310,160,480,310,590);shade.addColorStop(0,'#2c361900');shade.addColorStop(.72,'#2c361900');shade.addColorStop(1,'#26331999');c.fillStyle=shade;c.fillRect(0,0,WIDTH,HEIGHT);
    carvedCorner(c,33,149,-.37);carvedCorner(c,921,70,.49);carvedCorner(c,918,579,.4);
    foliage(c);
  }
  function pathStroke(c,level) {line(c,level.path);}
  function track(c,level) {
    c.save();c.lineJoin='round';c.lineCap='round';pathStroke(c,level);c.strokeStyle='#464d32';c.lineWidth=43;c.shadowColor='#34442d99';c.shadowBlur=5;c.shadowOffsetY=3;c.stroke();
    c.shadowColor='transparent';c.lineWidth=40;c.strokeStyle='#c8c28e';c.stroke();c.lineWidth=36;c.strokeStyle='#565943';c.stroke();
    c.lineWidth=32;c.strokeStyle='#837d5d';c.stroke();c.lineWidth=29;c.strokeStyle='#8a8361';c.stroke();
    c.lineWidth=1.2;c.strokeStyle='#d0c48b44';c.stroke();
    for(let s=48;s<level.length-30;s+=76){const p=E.pointAt(level,s),angle=Math.atan2(p.ty,p.tx);c.save();c.translate(p.x,p.y);c.rotate(angle);c.strokeStyle='#51594388';c.lineWidth=.8;c.beginPath();c.moveTo(-1,-17);c.lineTo(1,-10);c.lineTo(0,-3);c.lineTo(2,3);c.lineTo(-1,12);c.lineTo(0,17);c.stroke();c.restore();}
    c.restore();
  }
  function hole(c,p,r,exit,danger,time) {
    c.save();c.translate(p.x,p.y);
    if(danger){c.shadowColor='#dc573d';c.shadowBlur=12+Math.sin(time*5)*4;}
    const rim=c.createLinearGradient(-r,-r,r,r);rim.addColorStop(0,'#eee4b5');rim.addColorStop(.3,'#a7a574');rim.addColorStop(.65,'#797f56');rim.addColorStop(1,'#d6cf98');
    circle(c,0,0,r+4);c.fillStyle=rim;c.fill();c.shadowColor='transparent';c.strokeStyle='#4f6148';c.lineWidth=1.4;c.stroke();
    if(exit)for(let i=0;i<16;i++){c.save();c.rotate(i*Math.PI/8);c.fillStyle=i%2?'#636d4f':'#d4d1a0';c.fillRect(-3,-r-1,6,4);c.restore();}
    const inside=c.createRadialGradient(-4,-5,1,0,0,r);inside.addColorStop(0,'#071d17');inside.addColorStop(.6,'#0e271c');inside.addColorStop(.8,'#304432');inside.addColorStop(1,'#747f51');
    circle(c,0,0,r-3);c.fillStyle=inside;c.fill();
    c.strokeStyle='#66866a44';c.lineWidth=2;circle(c,0,0,r-8);c.stroke();circle(c,1,1,r-13);c.stroke();
    if(exit){c.strokeStyle='#031a15';c.lineWidth=2;circle(c,0,1,r-16);c.stroke();}
    c.restore();
  }
  function staticScene(c,level) {floor(c,level);track(c,level);}
  function background(c,level) {
    let item=cache.get(c);
    if(item&&item.level===level.id){c.drawImage(item.canvas,0,0,WIDTH,HEIGHT);return;}
    let canvas;
    try {
      if(typeof root.OffscreenCanvas==='function')canvas=new root.OffscreenCanvas(WIDTH*2,HEIGHT*2);
      else if(root.document&&root.document.createElement){canvas=root.document.createElement('canvas');canvas.width=WIDTH*2;canvas.height=HEIGHT*2;}
      if(canvas){const cc=canvas.getContext('2d');cc.scale(2,2);staticScene(cc,level);cache.set(c,{level:level.id,canvas});c.drawImage(canvas,0,0,WIDTH,HEIGHT);return;}
    } catch (_) { /* Native Node canvases can draw directly without a DOM. */ }
    staticScene(c,level);
  }
  function spiral(c,x,y,r,angle) {
    c.beginPath();for(let i=0;i<=23;i++){const a=angle+i*.28,rr=r*(1-i/27);const xx=x+Math.cos(a)*rr,yy=y+Math.sin(a)*rr;if(i)c.lineTo(xx,yy);else c.moveTo(xx,yy);}c.stroke();
  }
  function markings(c,color,r) {
    c.strokeStyle=PALETTE[color].mark;c.globalAlpha=.78;c.lineWidth=1.05;c.lineCap='round';
    if(color==='blue')for(let i=0;i<3;i++){const a=i*Math.PI*2/3;spiral(c,Math.cos(a)*r*.38,Math.sin(a)*r*.38,r*.28,a);}
    else if(color==='gold'){
      c.beginPath();for(let i=0;i<12;i++){const a=i*Math.PI/6-Math.PI/2,rr=i%2?r*.39:r*.77;const x=Math.cos(a)*rr,y=Math.sin(a)*rr;i?c.lineTo(x,y):c.moveTo(x,y);}c.closePath();c.stroke();circle(c,0,0,r*.25);c.stroke();
    }else if(color==='red'){
      for(let i=0;i<3;i++){c.save();c.rotate(i*Math.PI*2/3);c.beginPath();c.moveTo(0,2);c.bezierCurveTo(-r*.5,-r*.15,-r*.29,-r*.6,0,-r*.73);c.bezierCurveTo(r*.29,-r*.45,r*.4,-r*.12,0,2);c.moveTo(0,2);c.lineTo(0,-r*.53);c.stroke();c.restore();}
    }else{
      c.beginPath();for(let i=0;i<8;i++){const a=i*Math.PI/4,rr=i%2?r*.27:r*.73;const x=Math.cos(a)*rr,y=Math.sin(a)*rr;i?c.lineTo(x,y):c.moveTo(x,y);}c.closePath();c.stroke();circle(c,0,0,r*.16);c.stroke();
    }
  }
  function marble(c,x,y,color,r=RADIUS,rotation=0,shadow=true) {
    const p=PALETTE[color]||PALETTE.blue;c.save();c.translate(x,y);
    if(shadow){c.fillStyle='#26342666';ellipse(c,2,4,r*.95,r*.8);c.fill();}
    const g=c.createRadialGradient(-r*.36,-r*.42,r*.08,r*.17,r*.21,r*1.15);g.addColorStop(0,p.light);g.addColorStop(.23,p.base);g.addColorStop(.67,p.base);g.addColorStop(1,p.dark);
    circle(c,0,0,r);c.fillStyle=g;c.fill();c.strokeStyle=p.dark;c.lineWidth=.9;c.stroke();
    c.save();c.rotate(rotation);markings(c,PALETTE[color]?color:'blue',r);c.restore();
    c.globalAlpha=.68;c.fillStyle='#fffdeb';ellipse(c,-r*.34,-r*.44,r*.25,r*.14,-.5);c.fill();
    c.globalAlpha=.24;c.strokeStyle='#fff4c9';c.lineWidth=1;c.beginPath();c.arc(0,0,r*.88,Math.PI*.95,Math.PI*1.58);c.stroke();c.restore();
  }
  function frog(c,level,current,next,angle) {
    c.save();c.translate(level.shooter.x,level.shooter.y);c.rotate(angle+Math.PI/2);
    c.fillStyle='#203b2866';ellipse(c,3,8,48,47);c.fill();
    const jade=c.createRadialGradient(-12,-16,3,1,7,55);jade.addColorStop(0,'#99bc78');jade.addColorStop(.3,'#4f906c');jade.addColorStop(.7,'#286a55');jade.addColorStop(1,'#183e37');
    c.fillStyle=jade;c.strokeStyle='#194b3e';c.lineWidth=1.5;
    for(const sign of [-1,1]){
      ellipse(c,sign*31,13,15,26,sign*.5);c.fill();c.stroke();
      for(let j=0;j<3;j++){ellipse(c,sign*(32+j*3),-7+j*9,7,9,sign*.4);c.fill();c.stroke();}
      ellipse(c,sign*25,30,20,10,sign*-.2);c.fill();c.stroke();
    }
    ellipse(c,0,3,34,39);c.fill();c.stroke();
    c.strokeStyle='#d0d2a0';c.lineWidth=4;c.beginPath();c.moveTo(-25,18);c.bezierCurveTo(-35,4,-30,-16,-13,-18);c.bezierCurveTo(-9,-36,10,-36,15,-18);c.bezierCurveTo(32,-17,35,3,25,19);c.stroke();
    c.strokeStyle='#204d3c';c.lineWidth=1.5;c.translate(1,1);c.stroke();c.translate(-1,-1);
    c.strokeStyle='#e6dba6';c.lineWidth=2;
    for(const sign of [-1,1]){c.save();c.scale(sign,1);spiral(c,20,9,8,.6);spiral(c,16,-9,5,-1);c.restore();}
    c.fillStyle='#81ae79';ellipse(c,-19,-22,13,16,-.25);c.fill();ellipse(c,19,-22,13,16,.25);c.fill();
    for(const sign of [-1,1]){
      c.fillStyle='#e3deab';ellipse(c,sign*20,-24,8,10,sign*.25);c.fill();c.fillStyle='#173a30';ellipse(c,sign*20,-27,4.1,6.8,sign*.15);c.fill();c.fillStyle='#faf4cb';circle(c,sign*21-1,-30,1.6);c.fill();
    }
    c.strokeStyle='#204c3d';c.lineWidth=2;c.beginPath();c.moveTo(-13,-34);c.quadraticCurveTo(0,-43,13,-34);c.stroke();
    c.fillStyle='#c9ca95';circle(c,-8,30,3);c.fill();circle(c,8,30,3);c.fill();
    marble(c,0,22,next,10,0,false);marble(c,0,-44,current,16,0,true);
    c.restore();
  }
  function aim(c,state,level,angle,reducedMotion) {
    const dx=Math.cos(angle),dy=Math.sin(angle),o=level.shooter;
    let distance=1100;
    for(const ball of state.chain){const p=E.getBallPosition(state,ball);if(!p)continue;const x=p.x-o.x,y=p.y-o.y,along=x*dx+y*dy,off=x*x+y*y-along*along,hitRadius=(finite(p.radius)?p.radius:E.BALL_RADIUS)+E.SHOT_RADIUS;
      if(along>50&&off<hitRadius*hitRadius){const hit=along-Math.sqrt(Math.max(0,hitRadius*hitRadius-off));if(hit>48)distance=Math.min(distance,hit);}}
    distance=Math.min(distance,Math.abs(dx)>1e-8?(dx>0?WIDTH-20-o.x:o.x-20)/Math.abs(dx):1100,Math.abs(dy)>1e-8?(dy>0?HEIGHT-20-o.y:o.y-20)/Math.abs(dy):1100);
    if(distance<55)return;
    c.save();c.strokeStyle='#faf0c17a';c.lineWidth=1.3;c.setLineDash([4,8]);c.lineDashOffset=reducedMotion?0:-state.time*8;c.beginPath();c.moveTo(o.x+dx*59,o.y+dy*59);c.lineTo(o.x+dx*distance,o.y+dy*distance);c.stroke();c.setLineDash([]);
    const x=o.x+dx*distance,y=o.y+dy*distance;c.strokeStyle='#fff5cfaa';c.lineWidth=1;circle(c,x,y,5);c.stroke();c.restore();
  }
  function drawEffects(c,effects,reducedMotion,textLayer) {
    for(const e of (Array.isArray(effects)?effects:[]).slice(-400)){
      if(!e||![e.x,e.y,e.life,e.maxLife].every(finite)||e.maxLife<=0||e.life<=0)continue;
      if((e.type==='text')!==textLayer||reducedMotion&&!['text','ring'].includes(e.type))continue;
      const alpha=clamp(e.life/e.maxLife,0,1),progress=1-alpha,palette=PALETTE[e.color]||PALETTE.gold;
      const x=reducedMotion&&finite(e.originX)?e.originX:e.x,y=reducedMotion&&finite(e.originY)?e.originY:e.y;
      c.save();c.globalAlpha=reducedMotion?1:alpha;
      if(e.type==='text'){
        const yy=reducedMotion&&!finite(e.originY)?y-(finite(e.vy)?e.vy:0)*(e.maxLife-e.life):y;
        const size=(finite(e.size)?clamp(e.size,10,45):24)*(reducedMotion?1:1+Math.sin(progress*Math.PI)*.07);
        c.font='bold '+size+'px "Microsoft YaHei",sans-serif';c.textAlign='center';c.textBaseline='middle';c.lineWidth=4;c.strokeStyle='#30442be6';c.strokeText(String(e.text||'').slice(0,60),x,yy);c.fillStyle=e.combo?'#fff0a7':'#fff9da';c.fillText(String(e.text||'').slice(0,60),x,yy);
      }else if(e.type==='ring'){
        c.strokeStyle=palette.light;c.lineWidth=reducedMotion?1.6:3*alpha+.5;
        circle(c,x,y,(finite(e.size)?clamp(e.size,1,80):16)+(reducedMotion?3:progress*24));c.stroke();
      }else if(e.type==='flash'){
        const radius=(finite(e.size)?clamp(e.size,1,22):15)*(1+progress*.25),glow=c.createRadialGradient(x,y,0,x,y,radius);
        glow.addColorStop(0,'#fff9df');glow.addColorStop(.3,palette.light+'d9');glow.addColorStop(1,palette.light+'00');
        c.globalAlpha=alpha*.8;c.fillStyle=glow;circle(c,x,y,radius);c.fill();
        c.strokeStyle='#fff6d1';c.lineWidth=1.4;c.beginPath();c.moveTo(x-radius*.55,y);c.lineTo(x+radius*.55,y);c.moveTo(x,y-radius*.55);c.lineTo(x,y+radius*.55);c.stroke();
      }else if(e.type==='shard'){
        const size=finite(e.size)?clamp(e.size,1,9):5,angle=finite(e.angle)?e.angle:0;
        c.translate(x,y);c.rotate(angle);c.fillStyle=palette.base;c.strokeStyle=palette.light;c.lineWidth=.9;
        c.beginPath();c.moveTo(-size*.85,-size*.7);c.lineTo(size*.8,-size*.35);c.lineTo(size*.35,size*.9);c.lineTo(-size*.45,size*.45);c.closePath();c.fill();c.stroke();
      }else {c.fillStyle=palette.light;circle(c,x,y,(finite(e.size)?clamp(e.size,.5,10):2.5)*Math.max(.15,alpha));c.fill();}
      c.restore();
    }
  }
  function createEffects(events) {
    const effects=[];
    for(const [index,event]of (Array.isArray(events)?events.slice(-24):[]).entries()){
      if(!event||!['shot','insert','pop','join','won','lost'].includes(event.type))continue;
      const x=finite(event.x)?event.x:480,y=finite(event.y)?event.y:320,color=PALETTE[event.color]?event.color:event.type==='lost'?'red':'gold';
      const eventCount=finite(event.count)?clamp(Math.round(event.count),0,100):4,combo=finite(event.combo)?clamp(Math.floor(event.combo),1,1000):1;
      const pop=event.type==='pop',rnd=random((Math.floor(x*143+y*29)+index*619+eventCount)>>>0);
      if(pop){
        const positions=Array.isArray(event.positions)?event.positions.filter(p=>p&&finite(p.x)&&finite(p.y)):[];
        const origins=positions.length>16?Array.from({length:16},(_,i)=>positions[Math.round(i*(positions.length-1)/15)]):positions.length?positions:[{x,y,color}];
        for(const origin of origins){
          const tone=PALETTE[origin.color]?origin.color:color,life=.48+Math.min(combo-1,3)*.04;
          effects.push({type:'ring',x:origin.x,y:origin.y,originX:origin.x,originY:origin.y,color:tone,size:13,life,maxLife:life});
          effects.push({type:'flash',x:origin.x,y:origin.y,color:tone,size:15,life:.14,maxLife:.14});
          for(let i=0;i<7;i++){
            const a=rnd()*Math.PI*2,speed=70+rnd()*145,duration=.44+rnd()*.38;
            effects.push({type:i<3?'shard':'spark',x:origin.x,y:origin.y,vx:Math.cos(a)*speed,vy:Math.sin(a)*speed-18,color:tone,size:i<3?3+rnd()*3:1.5+rnd()*2,angle:rnd()*Math.PI*2,spin:(rnd()-.5)*10,life:duration,maxLife:duration});
          }
        }
        const score=finite(event.score)?Math.max(0,Math.round(event.score)):Math.max(1,eventCount)*10*combo;
        effects.push({type:'text',x,y:y-24,originX:x,originY:y-24,vx:0,vy:-32,color:'gold',size:combo>1?24:23,life:1,maxLife:1,text:'+'+score});
        if(combo>1)effects.push({type:'text',x,y:y-59,originX:x,originY:y-59,vx:0,vy:-26,color:'gold',combo:true,size:31,life:1.25,maxLife:1.25,text:'×'+combo+' 连锁'});
      }else{
        const major=event.type==='won',count=major?24:event.type==='lost'?16:4,life=major?.65:.24;
        effects.push({type:'ring',x,y,originX:x,originY:y,color,size:major?20:10,life,maxLife:life});
        for(let i=0;i<count;i++){const a=rnd()*Math.PI*2,v=35+rnd()*(major?130:55),duration=.25+rnd()*.35;effects.push({type:'spark',x,y,vx:Math.cos(a)*v,vy:Math.sin(a)*v,color,size:1.5+rnd()*2,life:duration,maxLife:duration});}
      }
    }
    return effects.slice(-400);
  }
  function updateEffects(effects,dt) {
    if(!Array.isArray(effects))return[];const delta=finite(dt)?clamp(dt,0,.1):0;
    return effects.filter(e=>e&&[e.x,e.y,e.life,e.maxLife].every(finite)&&e.life>delta&&e.maxLife>0).slice(-400).map(e=>{
      const vx=finite(e.vx)?clamp(e.vx,-1500,1500):0,vy=finite(e.vy)?clamp(e.vy,-1500,1500):0,angle=finite(e.angle)?e.angle:0,spin=finite(e.spin)?clamp(e.spin,-20,20):0;
      return{...e,life:e.life-delta,x:e.x+vx*delta,y:e.y+vy*delta,vx,vy:vy+(['spark','shard'].includes(e.type)?140*delta:0),angle:angle+spin*delta,spin};
    });
  }
  function draw(c,state,options={}) {
    if(!c||!state||!E)return false;
    const level=E.getLevel(state.level);if(!level||!Array.isArray(level.path)||!Array.isArray(state.chain)||!Array.isArray(state.shots))return false;
    const angle=finite(options.angle)?options.angle:-Math.PI/2,time=finite(state.time)?state.time:0;
    c.save();c.beginPath();c.rect(0,0,WIDTH,HEIGHT);c.clip();background(c,level);
    const head=state.chain.length?E.getBallPosition(state,state.chain[state.chain.length-1]):null,danger=!!head&&head.s>level.length-220;
    hole(c,E.pointAt(level,0),18,false,false,time);hole(c,E.pointAt(level,level.length),30,true,danger,options.reducedMotion?0:time);
    if(options.aimGuide!==false&&state.status==='playing')aim(c,state,level,angle,options.reducedMotion);
    // Bursts stay under surviving marbles, so lighting cannot recolor their faces.
    drawEffects(c,options.effects,options.reducedMotion,false);
    for(const ball of state.chain){const p=E.getBallPosition(state,ball);if(p)marble(c,p.x,p.y,ball.color,finite(p.radius)?p.radius:RADIUS,options.reducedMotion?0:p.s/32);}
    for(const shot of state.shots){if(![shot.x,shot.y].every(finite))continue;const length=Math.hypot(shot.vx||0,shot.vy||0)||1;
      c.save();c.strokeStyle=(PALETTE[shot.color]||PALETTE.blue).light+'66';c.lineWidth=6;c.lineCap='round';c.beginPath();c.moveTo(shot.x-(shot.vx||0)/length*24,shot.y-(shot.vy||0)/length*24);c.lineTo(shot.x,shot.y);c.stroke();c.restore();marble(c,shot.x,shot.y,shot.color,13,time*3);}
    frog(c,level,state.current,state.next,angle);drawEffects(c,options.effects,options.reducedMotion,true);
    c.restore();return true;
  }
  return Object.freeze({WIDTH,HEIGHT,PALETTE,draw,createEffects,updateEffects});
});
