(function () {
  'use strict';
  const E = window.Game2048Engine, $ = id => document.getElementById(id);
  const KEY = 'ai-collection.2048.game.v1', STATS_KEY = 'ai-collection.2048.stats.v1';
  const HISTORY_LIMIT = 200, MODES = ['free','daily'], SIZES = [4,5,6];
  const localDate = () => { const d = new Date(); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'); };
  const makeId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,10);
  const validNumber = n => Number.isSafeInteger(n) && n >= 0;
  const validTime = n => Number.isFinite(n) && n >= 0 && n < 1e12;
  const validTile = n => n === 0 || Number.isSafeInteger(n) && n >= 2 && n <= 2**52 && 2 ** Math.round(Math.log2(n)) === n;
  const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && (() => { const [y,m,d]=value.split('-').map(Number),date=new Date(y,m-1,d);return date.getFullYear()===y&&date.getMonth()===m-1&&date.getDate()===d; })();
  const freshMeta = () => ({id:makeId(),elapsed:0,started:false,paused:false,assisted:false,winAcknowledged:false,peak:0});
  let config = {mode:'free',size:4,date:null}, preferences = {freeSize:4};
  let game = E.createGame({size:4}), meta = freshMeta(), history = [];
  let stats = {version:1,best:{},records:[]};
  let message = '滑动棋盘，合并相同数字。', tool = null, swapFirst = null, pending = null, pointer = null;
  let menuOpen = false, saveAvailable = true, lastTick = performance.now(), clockActive = false, ticks = 0;
  const cells = [], dialogOwners = new Map();
  const visualTiles = new Map();
  let tilePlane = null, tileSequence = 0, motionTimer = null, motionFinish = null;
  const modeLabel = c => c.mode === 'daily' ? '每日挑战' : '自由模式';
  const bucketKey = c => c.mode === 'daily' ? 'daily-' + c.date : 'free-' + c.size;
  const scopeLabel = c => c.mode === 'daily' ? c.date + ' · 每日挑战' : '自由模式 · ' + c.size + ' × ' + c.size;
  const timeText = ms => { const sec=Math.floor(ms/1000);return Math.floor(sec/60).toString().padStart(2,'0')+':'+(sec%60).toString().padStart(2,'0'); };
  const hasDialog = () => !!document.querySelector('dialog[open]');
  const available = () => !meta.paused && !menuOpen && !document.hidden && !hasDialog();
  const running = () => meta.started && game.status === 'playing' && available();
  function settleClock() { const now=performance.now();if(clockActive)meta.elapsed+=Math.max(0,now-lastTick);lastTick=now;clockActive=running(); }
  function syncClock() { lastTick=performance.now();clockActive=running(); }
  function save() {
    try { localStorage.setItem(KEY,JSON.stringify({version:1,config,preferences,game,meta,history}));localStorage.setItem(STATS_KEY,JSON.stringify(stats));saveAvailable=true; }
    catch (_) { saveAvailable=false; }
    $('saveStatus').textContent=saveAvailable?'进度自动保存，仅存当前浏览器。':'浏览器未允许保存，本局仍可继续。';
  }
  function validConfig(c) { return c && MODES.includes(c.mode) && SIZES.includes(c.size) && (c.mode==='daily'?c.size===4&&validDate(c.date):c.date===null); }
  function validMeta(m,g) { return m&&typeof m.id==='string'&&m.id.length>0&&m.id.length<=100&&validTime(m.elapsed)&&typeof m.started==='boolean'&&m.started===(g.moves>0)&&typeof m.paused==='boolean'&&typeof m.assisted==='boolean'&&typeof m.winAcknowledged==='boolean'&&(!m.winAcknowledged||g.won)&&validTile(m.peak)&&m.peak>=E.maxTile(g)&&(!m.paused||m.started&&g.status==='playing')&&(m.started||m.elapsed===0); }
  function sameGame(a,b) { return ['version','size','score','moves','seed','rngState','status','won'].every(key=>a[key]===b[key])&&a.board.every((value,index)=>value===b.board[index]); }
  function validTransition(before,after) {
    if(after.moves===before.moves+1)return ['up','down','left','right'].some(direction=>{const next=E.move(before,direction);return next!==before&&sameGame(next,after);});
    if(after.moves!==before.moves)return false;
    const changed=before.board.flatMap((value,index)=>value!==after.board[index]?[index]:[]);
    if(!changed.length)return false;
    if(changed.length===2&&sameGame(E.swap(before,changed[0],changed[1]),after))return true;
    return sameGame(E.clearValue(before,before.board[changed[0]]),after);
  }
  function restore() {
    try {
      const raw=localStorage.getItem(STATS_KEY);
      if(raw) {
        if(raw.length>300000)throw Error('large');const s=JSON.parse(raw);
        if(!s||s.version!==1||!s.best||Array.isArray(s.best)||!Array.isArray(s.records)||s.records.length>10||Object.keys(s.best).length>1000)throw Error('stats');
        for(const [key,b] of Object.entries(s.best))if(!(/^free-[456]$/.test(key)||key.startsWith('daily-')&&validDate(key.slice(6)))||!b||!validNumber(b.score)||!validTile(b.tile))throw Error('bucket');
        for(const r of s.records)if(!r||typeof r.id!=='string'||r.id.length>100||!validConfig(r.config)||!validNumber(r.score)||!validTile(r.tile)||!validNumber(r.moves)||!validTime(r.elapsed)||typeof r.assisted!=='boolean'||!['won','lost','abandoned'].includes(r.outcome))throw Error('record');
        stats=s;
      }
    } catch (_) { stats={version:1,best:{},records:[]};message='本机记录无法读取，已重置；仍可继续游玩。'; }
    try {
      const raw=localStorage.getItem(KEY);if(!raw)return;
      if(raw.length>3000000)throw Error('large');const s=JSON.parse(raw);
      if(!s||s.version!==1||!validConfig(s.config)||!E.validateState(s.game)||s.game.size!==s.config.size||!validMeta(s.meta,s.game)||!s.preferences||!SIZES.includes(s.preferences.freeSize)||!Array.isArray(s.history)||s.history.length>HISTORY_LIMIT)throw Error('save');
      if(s.config.mode==='daily'&&(s.history.length||s.meta.assisted||s.game.seed!==E.createGame({size:4,seed:'2048-daily-v1:'+s.config.date}).seed))throw Error('daily');
      let previousMoves=-1,previousElapsed=-1,previousGame=null;
      for(const snap of s.history) {
        if(!snap||!E.validateState(snap.game)||snap.game.size!==s.game.size||snap.game.seed!==s.game.seed||E.maxTile(snap.game)>s.meta.peak||snap.game.moves>s.game.moves||snap.game.moves<previousMoves||!validTime(snap.elapsed)||snap.elapsed>s.meta.elapsed||snap.elapsed<previousElapsed||typeof snap.started!=='boolean'||snap.started!==(snap.game.moves>0)||!snap.started&&snap.elapsed!==0||typeof snap.winAcknowledged!=='boolean'||snap.winAcknowledged&&!snap.game.won)throw Error('history');
        if(previousGame&&!validTransition(previousGame,snap.game))throw Error('history branch');previousMoves=snap.game.moves;previousElapsed=snap.elapsed;previousGame=snap.game;
      }
      if(previousGame&&!validTransition(previousGame,s.game))throw Error('history tail');config=s.config;preferences=s.preferences;game=s.game;meta=s.meta;history=s.history;
      if(game.status==='lost')meta.paused=false;
      message=config.mode==='daily'&&config.date!==localDate()?'已恢复 '+config.date+' 的旧日期挑战，可继续；新游戏会进入今日挑战。':'已恢复上次进度，继续合并吧。';
    } catch (_) {
      config={mode:'free',size:4,date:null};preferences={freeSize:4};game=E.createGame({size:4});meta=freshMeta();history=[];
      message='存档不兼容或完整性检查未通过，已开启新游戏。';
    }
  }
  function updateBest() {
    meta.peak=Math.max(meta.peak,E.maxTile(game));
    const key=bucketKey(config),old=stats.best[key]||{score:0,tile:0};stats.best[key]={score:Math.max(old.score,game.score),tile:Math.max(old.tile,meta.peak)};
    const daily=Object.keys(stats.best).filter(k=>k.startsWith('daily-')).sort();while(daily.length>366)delete stats.best[daily.shift()];
  }
  function recordGame(outcome) {
    if(!meta.started&&!meta.assisted)return;
    stats.records=stats.records.filter(r=>r.id!==meta.id);
    stats.records.unshift({id:meta.id,config:{...config},score:game.score,tile:meta.peak,moves:game.moves,elapsed:meta.elapsed,assisted:meta.assisted,outcome});stats.records=stats.records.slice(0,10);
  }
  function renderTime() { $('elapsedValue').textContent=timeText(meta.elapsed); }
  function renderRecords() {
    const best=stats.best[bucketKey(config)]||{score:0,tile:0};$('bestValue').textContent=String(best.score);$('bestTileValue').textContent=String(best.tile);
    $('bestLabel').textContent=config.mode==='daily'?(config.date===localDate()?'今日最高分':config.date+' 最高分'):'自由最高分 · '+config.size+'×'+config.size;
    $('recordScope').textContent=scopeLabel(config);$('recordNote').textContent=config.mode==='daily'?'以本机日期区分每日记录，无在线排行榜。':'自由模式最高分包含道具局，与每日挑战分开记录。';
    const host=$('recordsList');host.textContent='';
    if(!stats.records.length){const empty=document.createElement('p');empty.className='empty-record';empty.textContent='完成一局后，记录会留在这里。';host.appendChild(empty);}
    for(const r of stats.records){const row=document.createElement('div');row.className='record-entry';const label=document.createElement('span');label.textContent=scopeLabel(r.config);const score=document.createElement('b');score.textContent=String(r.score);const detail=document.createElement('small');detail.textContent=(r.outcome==='won'?'达成2048':r.outcome==='lost'?'本局结束':'已换新局')+' · 最大 '+r.tile+' · '+r.moves+' 步 · '+timeText(r.elapsed)+(r.assisted?' · 道具辅助':'');row.append(label,score,detail);host.appendChild(row);}
  }
  const tileClasses=value=>'merge-cell'+(value?' filled value-'+value:'')+(value>2048?' large-value':'')+(String(value).length===4?' digits-4':'')+(String(value).length>=5?' long-value':'');
  const tileText=value=>value?(String(value).length>6?'2^'+Math.log2(value):String(value)):'';
  const tileTransform=index=>'translate(calc('+(index%game.size)+' * (100% + var(--board-gap))),calc('+Math.floor(index/game.size)+' * (100% + var(--board-gap))))';
  function finishMotion() {
    if(motionTimer!==null){window.clearTimeout(motionTimer);motionTimer=null;}
    const finish=motionFinish;motionFinish=null;if(finish)finish();
  }
  function removeVisual(node) { if(node.parentElement)node.parentElement.removeChild(node); }
  function paintVisual(node,value,pulse='') { node.className=tileClasses(value)+' motion-tile'+(pulse?' '+pulse:'');node.textContent=tileText(value);node.dataset.value=String(value); }
  function newVisual(value,index,pulse='') {
    const node=document.createElement('span');node.dataset.tileId=String(++tileSequence);node.setAttribute('aria-hidden','true');paintVisual(node,value,pulse);node.style.transform=tileTransform(index);tilePlane.appendChild(node);return node;
  }
  function syncVisuals() {
    finishMotion();
    for(const [index,node] of visualTiles)if(!game.board[index]||Number(node.dataset.value)!==game.board[index]){removeVisual(node);visualTiles.delete(index);}
    game.board.forEach((value,index)=>{if(!value)return;const node=visualTiles.get(index)||newVisual(value,index);visualTiles.set(index,node);paintVisual(node,value);if(tool)node.className+=' tool-target';if(swapFirst===index)node.className+=' tool-selected';node.style.transform=tileTransform(index);});
  }
  function animateVisuals(details) {
    finishMotion();
    const reduced=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(reduced||typeof window.setTimeout!=='function'){syncVisuals();return;}
    const before=new Map(visualTiles),retiring=[];visualTiles.clear();
    for(const motion of details.movements){
      const node=before.get(motion.from)||newVisual(motion.value,motion.from);paintVisual(node,motion.value);
      // 同一个节点先保留旧坐标，再沿轨迹移动；规则立即落定，动画不延迟存档或下一次输入。
      void node.offsetWidth;node.style.transform=tileTransform(motion.to);
      if(visualTiles.has(motion.to))retiring.push(node);else visualTiles.set(motion.to,node);
    }
    motionFinish=()=>{
      retiring.forEach(removeVisual);
      for(const merge of details.merges){const node=visualTiles.get(merge.to);if(node)paintVisual(node,merge.value,'merge-pop');}
      if(details.spawn){const {index,value}=details.spawn;visualTiles.set(index,newVisual(value,index,'spawn-pop'));}
    };
    motionTimer=window.setTimeout(()=>{motionTimer=null;const finish=motionFinish;motionFinish=null;if(finish)finish();},155);
  }
  function render(animate=false,details=null) {
    const board=$('mergeBoard');
    if(cells.length!==game.board.length){finishMotion();board.textContent='';cells.length=0;visualTiles.clear();for(let index=0;index<game.board.length;index++){const cell=document.createElement('button');cell.type='button';cell.dataset.index=String(index);cell.setAttribute('role','gridcell');cell.addEventListener('click',()=>selectTile(index));cells.push(cell);board.appendChild(cell);}tilePlane=document.createElement('div');tilePlane.className='motion-plane';tilePlane.setAttribute('aria-hidden','true');board.appendChild(tilePlane);}
    board.style.setProperty('--size',game.size);board.setAttribute('data-board-size',game.size);board.setAttribute('data-motion-tiles','true');board.setAttribute('aria-rowcount',game.size);board.setAttribute('aria-colcount',game.size);board.setAttribute('aria-label',game.size+'行'+game.size+'列2048棋盘');board.setAttribute('aria-hidden',String(meta.paused));
    game.board.forEach((value,index)=>{const cell=cells[index];cell.className=tileClasses(value);cell.setAttribute('aria-rowindex',Math.floor(index/game.size)+1);cell.setAttribute('aria-colindex',index%game.size+1);cell.setAttribute('aria-label',(Math.floor(index/game.size)+1)+'行'+(index%game.size+1)+'列，'+(value?value:'空格'));cell.textContent=tileText(value);cell.disabled=meta.paused;cell.tabIndex=tool&&value?0:-1;if(tool&&value)cell.className+=' tool-target';if(swapFirst===index)cell.className+=' tool-selected';});
    if(animate&&details)animateVisuals(details);else syncVisuals();
    $('scoreValue').textContent=String(game.score);$('movesValue').textContent=game.moves+' 步';$('maxTileValue').textContent='本局最大方块 '+meta.peak;$('boardSpec').textContent=scopeLabel(config);$('modeBadge').textContent=modeLabel(config);renderTime();
    $('pauseCover').hidden=!meta.paused;$('pauseButton').disabled=!meta.started||game.status==='lost';$('pauseButton').textContent=meta.paused?'▷ 继续':'Ⅱ 暂停';$('pauseButton').setAttribute('aria-pressed',String(meta.paused));$('assistedBadge').hidden=!meta.assisted;
    const blocked=!available(),daily=config.mode==='daily';$('undoButton').disabled=daily||!history.length||blocked;$('swapButton').disabled=daily||blocked||game.board.filter(Boolean).length<2;$('clearButton').disabled=daily||blocked||!game.board.some(Boolean);
    $('swapButton').setAttribute('aria-pressed',String(tool==='swap'));$('clearButton').setAttribute('aria-pressed',String(tool==='clear'));
    $('toolNotice').hidden=!tool;$('toolDescription').textContent=tool==='clear'?'点选一个数字，清除棋盘上所有同值方块。':swapFirst===null?'点选两枚数值不同的数字块进行换位。':'再选一枚数值不同的数字块。';
    for(const b of document.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===config.mode));
    for(const b of document.querySelectorAll('[data-size]')){b.setAttribute('aria-pressed',String(Number(b.dataset.size)===game.size));b.disabled=daily;}
    for(const b of document.querySelectorAll('[data-direction]'))b.disabled=blocked||game.status==='lost'||!!tool;
    $('modeDescription').textContent=daily?config.date+' · 本机日期挑战，固定开局，无撤销与道具。':'自由尝试，道具不限次数，撤销保留最近 200 次有效操作。';
    $('sizeDescription').textContent=daily?'每日挑战固定 4 × 4；切回自由模式可更换盘面。':'选择其他盘面后，确认即可开始新局。';
    $('gameMessage').textContent=message;renderRecords();
  }
  function openDialog(id) { settleClock();pointer=null;dialogOwners.set(id,meta.id);$(id).showModal();syncClock();render(); }
  function closeDialog(id) { $(id).close();syncClock();render(); }
  function snapshot() { return {game,elapsed:meta.elapsed,started:meta.started,winAcknowledged:meta.winAcknowledged}; }
  function pushSnapshot() { history.push(snapshot());if(history.length>HISTORY_LIMIT)history.shift(); }
  function conclude() {
    if(game.won&&!meta.winAcknowledged){recordGame('won');$('winDescription').textContent=game.score+' 分 · '+game.moves+' 步。可以继续合并，挑战更大的数字。';openDialog('winDialog');}
    else if(game.status==='lost'){recordGame(game.won?'won':'lost');$('resultScore').textContent=String(game.score);$('resultTile').textContent=String(meta.peak);$('resultMoves').textContent=String(game.moves);$('resultDescription').textContent=config.mode==='daily'?'没有可用的方向了。本日挑战已记录，可以重开同日布局再试一次。':'没有可用的方向了。查看棋盘后仍可撤销、换位或清数，寻找转机。';openDialog('resultDialog');}
  }
  function move(direction) {
    if(!available()||tool||game.status==='lost')return;settleClock();const details=E.moveWithDetails(game,direction),next=details.state;
    if(next===game){message='这个方向暂时不能移动，试试其他方向。';syncClock();render();$('mergeBoard').focus();return;}
    const gain=next.score-game.score;if(config.mode==='free')pushSnapshot();game=next;meta.started=true;pointer=null;message=gain?'合并成功，增加 '+gain+' 分。':'方块已移动，继续寻找相邻的相同数字。';$('scoreGain').textContent=gain?'+'+gain:'';updateBest();syncClock();render(true,details);conclude();save();if(!hasDialog())$('mergeBoard').focus();
  }
  function setTool(value) { if(!available()||config.mode!=='free')return;tool=tool===value?null:value;swapFirst=null;pointer=null;message=tool?'点选棋盘上的数字，Esc 可取消道具。':'已取消道具。';render();if(tool){const index=game.board.findIndex(Boolean);if(index>=0)cells[index].focus();}else $('mergeBoard').focus(); }
  function selectTile(index) {
    if(!available()||config.mode!=='free'||!tool||!game.board[index])return;settleClock();let next;
    if(tool==='swap') { if(swapFirst===null){swapFirst=index;render();cells[index].focus();return;}next=E.swap(game,swapFirst,index);if(next===game){message='请选择另一枚数值不同的数字块。';render();return;} }
    else next=E.clearValue(game,game.board[index]);
    if(next===game)return;pushSnapshot();game=next;meta.assisted=true;tool=null;swapFirst=null;message='道具已使用：分数、方向步数与随机进度保持不变。';updateBest();stats.records=stats.records.filter(r=>r.id!==meta.id);syncClock();render(true);save();
  }
  function undo() {
    if(!available()||config.mode!=='free'||!history.length)return;settleClock();const snap=history.pop();game=snap.game;meta.elapsed=snap.elapsed;meta.started=snap.started;meta.winAcknowledged=snap.winAcknowledged;tool=null;swapFirst=null;pointer=null;stats.records=stats.records.filter(r=>r.id!==meta.id);message='已撤销，棋盘、分数、用时和随机进度均已恢复。';syncClock();render();save();$('mergeBoard').focus();
  }
  function setPaused(paused) { if(!meta.started||game.status==='lost')return;settleClock();meta.paused=paused;tool=null;swapFirst=null;pointer=null;message=paused?'已暂停，计时不会增加。':'继续合并吧。';syncClock();render();save();if(paused)$('resumeButton').focus();else $('mergeBoard').focus(); }
  function requestStart(next,force=false) {
    if(!validConfig(next))return;if(!force&&next.mode===config.mode&&next.size===config.size&&next.date===config.date)return;
    if($('confirmDialog').open)return;
    pending=next;
    $('confirmDescription').textContent='当前进度会被替换。下一局：'+scopeLabel(next)+(next.mode==='daily'?'；重开相同日期会使用相同开局。':'。')+'本机最高分和记录会保留。';openDialog('confirmDialog');$('cancelConfirmButton').focus();
  }
  function startGame(next) {
    settleClock();if(meta.started||meta.assisted)recordGame(game.won?'won':game.status==='lost'?'lost':'abandoned');
    for(const d of document.querySelectorAll('dialog')){dialogOwners.delete(d.getAttribute('id'));if(d.open)d.close();}config={...next,date:next.mode==='daily'?localDate():null};if(config.mode==='free')preferences.freeSize=config.size;
    game=E.createGame({size:config.size,seed:config.mode==='daily'?'2048-daily-v1:'+config.date:undefined});meta=freshMeta();history=[];pending=null;tool=null;swapFirst=null;pointer=null;message='新游戏已准备好，合并相同数字吧。';$('scoreGain').textContent='';updateBest();syncClock();render();save();$('mergeBoard').focus();
  }
  const newConfig = () => config.mode==='daily'?{mode:'daily',size:4,date:localDate()}:{mode:'free',size:config.size,date:null};
  function pointerDown(event) {
    if(!available()||tool||game.status==='lost'||event.isPrimary===false||event.button!==undefined&&event.button!==0)return;
    pointer={id:event.pointerId,x:event.clientX,y:event.clientY};if($('mergeBoard').setPointerCapture)try{$('mergeBoard').setPointerCapture(event.pointerId);}catch(_){}
  }
  function pointerUp(event) {
    if(!pointer||event.pointerId!==pointer.id)return;const p=pointer;pointer=null;const dx=event.clientX-p.x,dy=event.clientY-p.y;if(Math.max(Math.abs(dx),Math.abs(dy))<26)return;event.preventDefault();move(Math.abs(dx)>Math.abs(dy)?dx>0?'right':'left':dy>0?'down':'up');
  }
  restore();updateBest();syncClock();render();conclude();save();
  $('newGameButton').addEventListener('click',()=>requestStart(newConfig(),true));
  for(const id of ['winNewButton','resultNewButton'])$(id).addEventListener('click',()=>startGame(newConfig()));
  $('confirmNewButton').addEventListener('click',()=>{if(pending&&$('confirmDialog').open)startGame(pending);});
  $('continueButton').addEventListener('click',()=>{meta.winAcknowledged=true;closeDialog('winDialog');save();if(!hasDialog())$('mergeBoard').focus();});
  for(const b of document.querySelectorAll('[data-mode]'))b.addEventListener('click',()=>requestStart(b.dataset.mode==='daily'?{mode:'daily',size:4,date:localDate()}:{mode:'free',size:preferences.freeSize,date:null}));
  for(const b of document.querySelectorAll('[data-size]'))b.addEventListener('click',()=>{if(config.mode==='free')requestStart({mode:'free',size:Number(b.dataset.size),date:null});});
  for(const b of document.querySelectorAll('[data-direction]'))b.addEventListener('click',()=>move(b.dataset.direction));
  $('undoButton').addEventListener('click',undo);$('swapButton').addEventListener('click',()=>setTool('swap'));$('clearButton').addEventListener('click',()=>setTool('clear'));$('cancelToolButton').addEventListener('click',()=>{tool=null;swapFirst=null;message='已取消道具。';render();});
  $('pauseButton').addEventListener('click',()=>setPaused(!meta.paused));$('resumeButton').addEventListener('click',()=>setPaused(false));$('rulesButton').addEventListener('click',()=>openDialog('rulesDialog'));
  for(const b of document.querySelectorAll('[data-close]'))b.addEventListener('click',()=>closeDialog(b.dataset.close));
  for(const d of document.querySelectorAll('dialog'))d.addEventListener('close',()=>{
    const id=d.getAttribute('id');
    // Native close events may arrive after a replacement game has already started.
    if(d.open||dialogOwners.get(id)!==meta.id)return;
    dialogOwners.delete(id);
    if(id==='confirmDialog')pending=null;
    if(id==='winDialog'&&game.won)meta.winAcknowledged=true;
    syncClock();render();if(id==='winDialog'&&game.status==='lost')conclude();save();
  });
  $('mergeBoard').addEventListener('pointerdown',pointerDown);$('mergeBoard').addEventListener('pointerup',pointerUp);$('mergeBoard').addEventListener('pointermove',event=>{if(pointer&&event.pointerId===pointer.id)event.preventDefault();});$('mergeBoard').addEventListener('contextmenu',event=>event.preventDefault());
  document.addEventListener('pointerup',pointerUp);document.addEventListener('pointercancel',()=>{pointer=null;});
  document.addEventListener('keydown',event=>{
    const target=event.target,control=target&&target.closest&&target.closest('input,textarea,select,[contenteditable="true"]');if(control||hasDialog()||menuOpen||document.hidden)return;if(target&&target.closest&&target.closest('a,button,summary')&&!target.closest('.merge-cell'))return;
    const key=event.key.toLowerCase();if(event.altKey)return;
    if(event.ctrlKey||event.metaKey){if(key==='z'&&!event.shiftKey){event.preventDefault();undo();}return;}
    if(key==='escape'){if(tool){event.preventDefault();tool=null;swapFirst=null;message='已取消道具。';render();}return;}
    if(meta.paused)return;
    const direction={arrowup:'up',w:'up',k:'up',arrowdown:'down',s:'down',j:'down',arrowleft:'left',a:'left',h:'left',arrowright:'right',d:'right',l:'right'}[key];
    if(direction){event.preventDefault();move(direction);}else if(key==='z'){event.preventDefault();undo();}else if(key==='r'&&!event.repeat){event.preventDefault();requestStart(newConfig(),true);}
  });
  document.addEventListener('collection-menu-change',event=>{settleClock();menuOpen=!!(event.detail&&event.detail.open);pointer=null;syncClock();render();});
  document.addEventListener('visibilitychange',()=>{settleClock();pointer=null;finishMotion();syncClock();renderTime();save();});
  window.addEventListener('pagehide',()=>{settleClock();clockActive=false;pointer=null;finishMotion();save();});window.addEventListener('pageshow',()=>{finishMotion();syncClock();});
  setInterval(()=>{settleClock();renderTime();if(++ticks%10===0)save();},250);
})();
