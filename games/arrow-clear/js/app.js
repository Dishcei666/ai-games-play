(function(){
  'use strict';
  const E=window.ArrowEngine,L=window.ArrowLevels,$=id=>document.getElementById(id),NS='http://www.w3.org/2000/svg';
  const KEY='ai-collection.arrow-clear.game.v1',STATS='ai-collection.arrow-clear.stats.v1',PREFS='ai-collection.arrow-clear.settings.v1';
  const point=([x,y])=>[18+x*24,18+y*24],pathD=points=>points.map((p,i)=>(i?'L':'M')+p.join(' ')).join(' ');
  const time=ms=>{const s=Math.floor(ms/1000);return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');};
  const freshMeta=()=>({id:Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,9),elapsedMs:0,paused:false,assisted:false,hints:0});
  let game=E.createGame(),meta=freshMeta(),stats={version:1,records:{},counted:[]},settings={grid:true,ray:true,animation:true};
  let menuOpen=false,away=false,clockRunning=false,lastTick=performance.now(),hintId=null,pending=null,message='点击第一条箭头开始。本关允许两次失误。',notice='',saveFailed=false,reportedResult=false,frame=null;
  const motions=[],effects=new Set();
  const available=()=>!meta.paused&&!menuOpen&&!away&&!document.hidden&&!document.querySelector('dialog[open]');
  const randomSeed=()=>1000+Math.floor(Math.random()*2147482648);
  const isChallenge=()=>E.specOf(game.level).challenge===true;
  const scope=()=>game.mode+':'+(isChallenge()?'challenge':game.level>=1000?'random':game.level);
  function restore(){
    try{const raw=localStorage.getItem(PREFS);if(raw){const p=JSON.parse(raw);if(!p||!['grid','ray','animation'].every(k=>typeof p[k]==='boolean'))throw Error('bad');settings={grid:p.grid,ray:p.ray,animation:p.animation};}}catch(_){notice='显示设置无法读取，已恢复默认。';}
    try{const raw=localStorage.getItem(STATS);if(raw){if(raw.length>100000)throw Error('large');const s=JSON.parse(raw);if(s.version!==1||!s.records||typeof s.records!=='object'||Array.isArray(s.records)||!Array.isArray(s.counted)||s.counted.length>100)throw Error('bad');for(const [key,r]of Object.entries(s.records)){if(!/^(relaxed|timed):([1-9]|1[0-2]|random|challenge)$/.test(key)||!r||!['wins','bestScore'].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0&&r[k]<1e9)||!(r.fastestMs===null||Number.isSafeInteger(r.fastestMs)&&r.fastestMs>=0&&r.fastestMs<=31536000000))throw Error('bad');}if(!s.counted.every(id=>typeof id==='string'&&id.length<100))throw Error('bad');stats=s;}}catch(_){notice+=' 本机纪录无法读取，已重置纪录。';}
    try{const raw=localStorage.getItem(KEY);if(raw){const restored=E.deserializeState(raw);game=restored.game;meta=restored.meta;if(game.status==='playing')meta.paused=true;message=game.status==='playing'?'已恢复上次进度，点击继续解谜。':game.status==='ready'?'本关已准备好，点击箭头开始。':'已恢复上一局结束的棋盘。';}}catch(_){message='存档损坏或版本不兼容，已安全准备新关卡；正常纪录保留。';}
  }
  function save(){try{localStorage.setItem(KEY,E.serializeState(game,{...meta,elapsedMs:Math.floor(meta.elapsedMs)}));localStorage.setItem(STATS,JSON.stringify(stats));localStorage.setItem(PREFS,JSON.stringify(settings));saveFailed=false;}catch(_){saveFailed=true;}$('saveStatus').textContent=[notice,saveFailed?'浏览器暂未允许保存，本局仍可继续。':'进度、通关与纪录只保存在当前浏览器。'].filter(Boolean).join(' ');}
  function clearMotion(){if(frame!==null)cancelAnimationFrame(frame);frame=null;motions.splice(0);for(const node of $('arrowsLayer').querySelectorAll('.in-motion'))node.classList.remove('in-motion');$('motionLayer').replaceChildren();for(const animation of effects)animation.cancel();effects.clear();}
  function reduced(){return !settings.animation||window.matchMedia('(prefers-reduced-motion: reduce)').matches;}
  function settle(){const now=performance.now();if(clockRunning&&game.status==='playing'){meta.elapsedMs+=Math.max(0,now-lastTick);if(game.mode==='timed'&&meta.elapsedMs>=E.specOf(game.level).seconds*1000){meta.elapsedMs=E.specOf(game.level).seconds*1000;game=E.timeout(game);meta.paused=false;clearMotion();}}lastTick=now;}
  function sync(){clockRunning=game.status==='playing'&&available();lastTick=performance.now();}
  function arrowTip(p,d){const [x,y]=p,[dx,dy]=d;return pathD([[x-dx*6-dy*5,y-dy*6+dx*5],[x,y],[x-dx*6+dy*5,y-dy*6-dx*5]]);}
  function svg(tag,attributes){const node=document.createElementNS(NS,tag);for(const [key,value]of Object.entries(attributes))node.setAttribute(key,value);return node;}
  function showRay(id){
    const layer=$('exitPreview');layer.replaceChildren();if(!settings.ray||id===null||!available()||!['ready','playing'].includes(game.status))return;
    const data=E.level(game.level).paths[id],exit=E.exitCells(game,id);if(!data||!exit.length)return;
    layer.append(svg('path',{class:'exit-ray',d:pathD([point(data.cells.at(-1)),...exit.map(point)])}));
  }
  function renderBoard(){
    const data=E.level(game.level),{cols,rows}=data.spec,layer=$('arrowsLayer');
    $('arrowBoard').setAttribute('viewBox',`0 0 ${cols*24+12} ${rows*24+12}`);$('boardShell').style.setProperty('--board-ratio',(cols*24+12)/(rows*24+12));$('gridPaper').hidden=!settings.grid;$('gridPaper').style.display=settings.grid?'':'none';layer.replaceChildren();showRay(null);
    for(const arrow of data.paths){if(game.removed.includes(arrow.id))continue;const points=arrow.cells.map(point),group=svg('g',{class:'arrow'+(hintId===arrow.id?' hint':'')+(motions.some(m=>m.blocked&&m.id===arrow.id)?' in-motion':''),'data-arrow':arrow.id,role:'button',tabindex:available()&&['ready','playing'].includes(game.status)?'0':'-1','aria-label':`箭头${arrow.id+1}，${['向上','向右','向下','向左'][[[0,-1],[1,0],[0,1],[-1,0]].findIndex(d=>d[0]===arrow.direction[0]&&d[1]===arrow.direction[1])]}，含${points.length}格${hintId===arrow.id?'，提示可移出':''}`});
      group.append(svg('path',{class:'arrow-line',d:pathD(points)}),svg('path',{class:'arrow-tip',d:arrowTip(points.at(-1),arrow.direction)}),svg('circle',{class:'arrow-tail',cx:points[0][0],cy:points[0][1],r:1.8}),svg('path',{class:'arrow-hit',d:pathD(points)}));layer.append(group);
    }
    $('pauseCover').hidden=!meta.paused;$('arrowBoard').setAttribute('aria-hidden',String(meta.paused));
  }
  function renderTime(){const remaining=Math.max(0,E.specOf(game.level).seconds*1000-meta.elapsedMs);$('timeValue').textContent=time(game.mode==='timed'?remaining:meta.elapsedMs);$('timeValue').classList.toggle('urgent',game.mode==='timed'&&remaining<=15000&&game.status==='playing');$('timeValue').setAttribute('aria-label',(game.mode==='timed'?'剩余 ':'已用 ')+time(game.mode==='timed'?remaining:meta.elapsedMs));}
  function render(){
    renderBoard();renderTime();
    const {spec,paths}=E.level(game.level),challenge=spec.challenge===true;
    $('levelCaption').textContent=spec.random?`${spec.name} · #${spec.seed.toString(36).toUpperCase()}`:`第 ${game.level} 关 · ${spec.name}`;
    $('progressValue').textContent=`已移出 ${game.removed.length} / ${paths.length}`;
    $('heartsValue').innerHTML=Array.from({length:3},(_,i)=>i<game.hearts?'♥':'<span class="empty">♡</span>').join(' ');$('heartsValue').setAttribute('aria-label','剩余 '+game.hearts+' 颗心');$('scoreValue').textContent=game.score;$('comboValue').textContent='×'+game.combo;$('gameMessage').textContent=message;$('assistedNote').hidden=!meta.assisted;
    $('levelSelect').value=challenge?'0':String(game.level);
    $('newGameButton').textContent=spec.random?'换一张随机盘':'重开本关';
    $('levelDescription').textContent=`${spec.cols} × ${spec.rows} · ${paths.length} 条折线箭头。`+(game.level<=3?'第三关通关后自动进入烧脑挑战。':'');
    $('modeBadge').textContent=challenge?'烧脑挑战':game.mode==='timed'?'限时挑战':'从容游玩';
    $('modeDescription').textContent=challenge?'5 分钟 · 三颗心 · 可用悬停射线 · 无提示与撤销。':game.mode==='timed'?`三颗心，${spec.seconds} 秒内清空。`:'三颗心，不限时间。先想清楚，再点箭头。';
    $('modeChoices').hidden=challenge;
    for(const button of document.querySelectorAll('[data-mode]')){
      button.disabled=challenge;
      button.setAttribute('aria-pressed',String(button.dataset.mode===game.mode));
    }
    $('pauseButton').disabled=game.status!=='playing';$('pauseButton').textContent=meta.paused?'▷ 继续':'Ⅱ 暂停';$('pauseButton').setAttribute('aria-pressed',String(meta.paused));
    $('hintButton').disabled=challenge||!available()||!['ready','playing'].includes(game.status);
    $('undoButton').disabled=challenge||!available()||!game.actions.length||game.status==='won'||game.endReason==='timeout';
    for(const [name,id]of [['grid','gridSetting'],['ray','raySetting'],['animation','animationSetting']])$(id).checked=settings[name];
    const record=stats.records[scope()];$('bestTimeValue').textContent=record?.fastestMs==null?'—':time(record.fastestMs);$('bestScoreValue').textContent=record?record.bestScore.toLocaleString('zh-CN'):'—';$('recordSummary').textContent=game.level>=1000?'随机盘记录合并保存；盘面不同，最快时间仅供个人参考。':record?`本关${game.mode==='timed'?'限时':'从容'}通关 ${record.wins} 次。提示与撤销不计独立最快，最高分保留辅助局。`:'本关尚无通关纪录。完成后保存最高分与独立最快。';
  }
  function recordWin(){if(game.status!=='won'||stats.counted.includes(meta.id))return;const record=stats.records[scope()]||{wins:0,bestScore:0,fastestMs:null};record.wins++;record.bestScore=Math.max(record.bestScore,game.score);if(!meta.assisted)record.fastestMs=record.fastestMs===null?Math.floor(meta.elapsedMs):Math.min(record.fastestMs,Math.floor(meta.elapsedMs));stats.records[scope()]=record;stats.counted=[...stats.counted,meta.id].slice(-100);}
  function result(){
    if(!['won','lost'].includes(game.status)||reportedResult||!available()||motions.length)return;reportedResult=true;recordWin();clearMotion();
    if(game.status==='won'&&game.level===3){
      start(0,'timed','教学完成！点击第一支箭头开始 5 分钟烧脑挑战。');
      return;
    }
    if(game.endReason==='timeout')message='倒计时已用完，可以查看棋盘或重开本关。';
    $('resultTitle').textContent=game.status==='won'?'线结解开了':game.endReason==='timeout'?'这一关时间到了':'三颗心用完了';$('resultDescription').textContent=game.status==='won'?(game.level>=3?'全部箭头已移出，下一张是全新的烧脑盘。':'全部箭头已移出，继续下一关练习。'):'可以查看棋盘，或重开同一关寻找新的消除顺序。';$('resultScore').textContent=game.score;$('resultTime').textContent=time(meta.elapsedMs);$('resultMoves').textContent=game.actions.length;$('nextLevelButton').hidden=game.status!=='won';$('nextLevelButton').textContent=game.level>=3?'再来一张随机盘':'下一关';
    $('resultDialog').showModal();sync();render();save();
  }
  function routeSample(points,at){let distance=0;for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i],length=Math.abs(b[0]-a[0])+Math.abs(b[1]-a[1]);if(at<=distance+length)return[a[0]+(b[0]-a[0])*Math.max(0,(at-distance)/length),a[1]+(b[1]-a[1])*Math.max(0,(at-distance)/length)];distance+=length;}return points.at(-1);}
  function animateClear(arrow,blocked=false){
    if(reduced()||!available())return;const points=arrow.cells.map(point),bodyLength=(points.length-1)*24,[dx,dy]=arrow.direction,head=points.at(-1),travel=(Math.max(E.specOf(game.level).cols,E.specOf(game.level).rows)+4)*24;
    points.push([head[0]+dx*travel,head[1]+dy*travel]);const node=svg('g',{class:'clearing-arrow'+(blocked?' collision-arrow':'')}),line=svg('path',{class:'arrow-line'}),tip=svg('path',{class:'arrow-tip'});node.append(line,tip);$('motionLayer').append(node);motions.push({node,line,tip,points,bodyLength,direction:arrow.direction,start:performance.now(),duration:blocked?520:Math.min(950,400+bodyLength*.3),blocked,id:arrow.id,travel:blocked?collisionDistance(arrow):travel+bodyLength});
    function draw(now){frame=null;for(let i=motions.length-1;i>=0;i--){const motion=motions[i],fraction=Math.min(1,(now-motion.start)/motion.duration),at=motion.travel*(motion.blocked?Math.sin(Math.PI*fraction):fraction*fraction*(3-2*fraction));if(fraction>=1){motion.node.remove();motions.splice(i,1);if(motion.blocked)$('arrowsLayer').querySelector(`[data-arrow="${motion.id}"]`)?.classList.remove('in-motion');continue;}const end=at+motion.bodyLength,visible=[routeSample(motion.points,at)];let walked=0;for(let j=1;j<motion.points.length;j++){walked+=Math.abs(motion.points[j][0]-motion.points[j-1][0])+Math.abs(motion.points[j][1]-motion.points[j-1][1]);if(walked>at&&walked<end)visible.push(motion.points[j]);}visible.push(routeSample(motion.points,end));motion.line.setAttribute('d',pathD(visible));motion.tip.setAttribute('d',arrowTip(visible.at(-1),motion.direction));}if(motions.length)frame=requestAnimationFrame(draw);}
    if(frame===null)frame=requestAnimationFrame(draw);
  }
  function collisionDistance(arrow){const occupied=new Set(E.level(game.level).paths.filter(p=>p.id!==arrow.id&&!game.removed.includes(p.id)).flatMap(p=>p.cells.map(c=>c.join(','))));const hit=E.exitCells(game,arrow.id).findIndex(c=>occupied.has(c.join(',')));return Math.max(4,(hit+1)*24-8);}
  function activate(id){
    if(!available()||motions.some(m=>m.blocked&&m.id===id))return;settle();if(!['ready','playing'].includes(game.status)){render();result();return;}const arrow=E.level(game.level).paths[id],out=E.act(game,id);if(!out)return;
    game=out.game;hintId=null;message=out.event.type==='clear'?`已移出第 ${id+1} 条箭头，连消 ${game.combo}。`:`前方还有其他箭头，撞回了。剩余 ${game.hearts} 颗心。`;$('pathMessage').textContent=out.event.type==='clear'?'出口空出来了，可以继续点击其他箭头。':'先把出口前的线段移走，再尝试这条箭头。';sync();render();
    if(out.event.type==='clear')animateClear(arrow);else{const node=$('arrowsLayer').querySelector(`[data-arrow="${id}"]`);node?.classList.add('blocked');if(!reduced()){node?.classList.add('in-motion');animateClear(arrow,true);}}
    $('comboFeedback').textContent=out.event.type==='clear'?(game.combo>=3?'连消 ×'+game.combo:'顺利移出'):'前方受阻 −1 ♥';
    if(!reduced()&&$('comboFeedback').animate)$('comboFeedback').animate([{opacity:0,transform:'translateY(8px)'},{opacity:1,offset:.2},{opacity:0,transform:'translateY(-12px)'}],{duration:900});
    save();result();
  }
  function hint(){if(isChallenge()||!available())return;settle();if(!['ready','playing'].includes(game.status)){render();result();return;}const legal=E.legalMoves(game);if(!legal.length){message='暂未找到可移出的箭头，请重开本关。';render();return;}game=E.start(game);hintId=legal[0];meta.assisted=true;meta.hints++;message=`蓝色虚线箭头 ${hintId+1} 可以移出，仍需你点击确认。`;sync();render();save();$('arrowsLayer').querySelector(`[data-arrow="${hintId}"]`)?.focus();}
  function undo(){if(isChallenge()||!available())return;settle();const next=E.undo(game);if(next===game){render();result();return;}clearMotion();game=next;meta.assisted=true;meta.paused=false;hintId=null;reportedResult=false;message='已撤销上一操作，时间保留；本局标记为辅助。';sync();render();save();}
  function setPaused(value){if(game.status!=='playing')return;settle();if(game.status!=='playing'){render();result();return;}clearMotion();meta.paused=value;message=value?'已暂停，箭头与用时保持。':'继续观察出口吧。';sync();render();save();if(value)$('resumeButton').focus();}
  function start(levelId,mode,welcome='本关已准备好，点击第一条箭头开始。'){
    settle();clearMotion();
    if(levelId===0){levelId=E.selectChallenge(randomSeed(),game.level);mode='timed';}
    game=E.createGame({level:levelId,mode});
    for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
    meta=freshMeta();hintId=null;pending=null;reportedResult=false;message=welcome;
    $('comboFeedback').textContent='';$('pathMessage').textContent='先观察出口，再决定消除顺序。';
    sync();render();save();
  }
  function requestStart(levelId=game.level,mode=game.mode){
    if(document.querySelector('dialog[open]')){render();return;}
    try{if(levelId!==0)E.specOf(levelId);}catch(_){return;}
    settle();clearMotion();
    pending={levelId,mode};$('confirmDialog').showModal();sync();render();
  }
  function closeDialog(id){$(id).close();if(id==='confirmDialog')pending=null;sync();render();result();}
  restore();
  reportedResult=['won','lost'].includes(game.status)&&!(game.level===3&&game.status==='won');
  const legacyOption=game.level>3&&!isChallenge()?[{id:game.level,name:game.level>=1000?'旧随机盘 · 续玩':E.specOf(game.level).name}]:[];
  for(const spec of [...L.levels.slice(0,3),{id:0,name:'烧脑挑战 · 无限随机'},...legacyOption]){const option=document.createElement('option');option.value=String(spec.id);option.textContent=spec.id===0?spec.name:`${String(spec.id).padStart(2,'0')} · ${spec.name}`;$('levelSelect').append(option);}sync();render();save();
  $('arrowsLayer').addEventListener('click',event=>{const node=event.target.closest('[data-arrow]');if(node)activate(Number(node.dataset.arrow));});
  $('arrowsLayer').addEventListener('keydown',event=>{const node=event.target.closest('[data-arrow]');if(node&&(event.key==='Enter'||event.key===' ')){event.preventDefault();activate(Number(node.dataset.arrow));}});
  $('arrowsLayer').addEventListener('pointerover',event=>{const node=event.target.closest('[data-arrow]');if(node)showRay(Number(node.dataset.arrow));});$('arrowsLayer').addEventListener('pointerleave',()=>showRay(null));$('arrowsLayer').addEventListener('focusin',event=>{const node=event.target.closest('[data-arrow]');if(node)showRay(Number(node.dataset.arrow));});$('arrowsLayer').addEventListener('focusout',()=>showRay(null));
  $('newGameButton').addEventListener('click',()=>requestStart(game.level>=1000?0:game.level));$('pauseButton').addEventListener('click',()=>setPaused(!meta.paused));$('resumeButton').addEventListener('click',()=>setPaused(false));$('hintButton').addEventListener('click',hint);$('undoButton').addEventListener('click',undo);
  $('levelSelect').addEventListener('change',()=>{const id=Number($('levelSelect').value);if(id!==(isChallenge()?0:game.level))requestStart(id);});for(const button of document.querySelectorAll('[data-mode]'))button.addEventListener('click',()=>{if(!isChallenge()&&button.dataset.mode!==game.mode)requestStart(game.level,button.dataset.mode);});
  $('confirmButton').addEventListener('click',()=>{if($('confirmDialog').open&&pending)start(pending.levelId,pending.mode);});$('retryButton').addEventListener('click',()=>start(game.level,game.mode));$('nextLevelButton').addEventListener('click',()=>{if(game.status==='won')start(game.level>=3?0:game.level+1,game.mode);});
  $('rulesButton').addEventListener('click',()=>{settle();clearMotion();$('rulesDialog').showModal();sync();render();save();});for(const button of document.querySelectorAll('[data-close]'))button.addEventListener('click',()=>closeDialog(button.dataset.close));for(const dialog of document.querySelectorAll('dialog'))dialog.addEventListener('close',()=>{if(dialog.open)return;if(dialog.id==='confirmDialog')pending=null;sync();render();});
  for(const [name,id]of [['grid','gridSetting'],['ray','raySetting'],['animation','animationSetting']])$(id).addEventListener('change',()=>{settings[name]=$(id).checked;clearMotion();render();save();});
  document.addEventListener('keydown',event=>{if(event.altKey||event.ctrlKey||event.metaKey||event.repeat||menuOpen||away||document.hidden||document.querySelector('dialog[open]')||event.target.closest('input,select,textarea,button,a,summary,[contenteditable="true"]'))return;const key=event.key.toLowerCase();if(meta.paused&&key!=='p')return;const action={h:hint,u:undo,p:()=>setPaused(!meta.paused),r:()=>requestStart(game.level>=1000?0:game.level)}[key];if(action){event.preventDefault();action();}});
  document.addEventListener('collection-menu-change',event=>{settle();clearMotion();menuOpen=!!event.detail?.open;sync();render();save();});document.addEventListener('visibilitychange',()=>{settle();clearMotion();sync();render();save();});window.addEventListener('pagehide',()=>{settle();away=true;clearMotion();sync();save();});window.addEventListener('pageshow',()=>{away=false;sync();render();});
  let ticks=0;setInterval(()=>{const before=game.status;settle();renderTime();if(before!==game.status){sync();render();save();}result();if(++ticks%10===0)save();},100);
})();
