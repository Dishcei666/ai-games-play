(function () {
  'use strict';
  const E = window.SlidingPuzzleEngine, $ = id => document.getElementById(id);
  const KEY = 'ai-collection.sliding-puzzle.game.v1', STATS_KEY = 'ai-collection.sliding-puzzle.stats.v1';
  const MODES = ['free','daily'], SIZES = [3,4,5,6];
  const DIFFICULTIES = ['easy','standard','challenge'], difficultyNames = {easy:'入门',standard:'标准',challenge:'挑战'};
  const difficultyOf = c => c.difficulty === undefined ? 'challenge' : c.difficulty;
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const localDate = () => { const d = new Date(); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'); };
  const makeId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,10);
  const validNumber = n => Number.isSafeInteger(n) && n >= 0;
  const validTime = n => Number.isFinite(n) && n >= 0 && n < 1e12;
  const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && (() => { const [y,m,d]=value.split('-').map(Number),date=new Date(y,m-1,d);return date.getFullYear()===y&&date.getMonth()===m-1&&date.getDate()===d; })();
  const freshMeta = () => ({id:makeId(),elapsed:0,started:false,paused:false,assisted:false});
  const freshStats = () => ({version:2,best:{},legacyBest:{},records:[]});
  let config = {mode:'free',size:4,date:null,difficulty:'standard'}, preferences = {freeSize:4,freeDifficulty:'standard'};
  let game = E.createGame({size:4,difficulty:'standard'}), meta = freshMeta(), stats = freshStats();
  let statsWarning = '';
  let message = '移动任意方块开始计时。', pending = null, pointer = null, hintValue = 0;
  let menuOpen = false, saveAvailable = true, lastTick = performance.now(), clockActive = false, ticks = 0;
  let generation = 0, solverKind = null, solverBusy = false, solverTimer = null, demoSteps = null, demoIndex = 0, suppressClickUntil = 0;
  let solverWorker = null, workerWatchdog = null;
  const tiles = new Map(), dialogOwners = new Map();
  const modeLabel = c => c.mode === 'daily' ? '每日挑战' : '自由模式';
  const bucketKey = c => c.mode === 'daily' ? 'daily-' + c.date : 'free-' + c.size + (difficultyOf(c)==='challenge'?'':'-'+difficultyOf(c));
  const scopeLabel = c => c.mode === 'daily' ? c.date + ' · 每日挑战' : '自由模式 · ' + c.size + ' × ' + c.size + ' · '+difficultyNames[difficultyOf(c)];
  const timeText = ms => { const sec=Math.floor(ms/1000);return Math.floor(sec/60).toString().padStart(2,'0')+':'+(sec%60).toString().padStart(2,'0'); };
  const hasDialog = () => !!document.querySelector('dialog[open]');
  const available = () => !meta.paused && !menuOpen && !document.hidden && !hasDialog();
  const running = () => meta.started && game.status === 'playing' && available() && !solverBusy;
  function settleClock() { const now=performance.now();if(clockActive)meta.elapsed+=Math.max(0,now-lastTick);lastTick=now;clockActive=running(); }
  function syncClock() { lastTick=performance.now();clockActive=running(); }
  function cancelSolver() {
    if(solverKind)message='已停止提示计算或演示，可自行继续复原。';
    generation++;if(solverTimer!==null)clearTimeout(solverTimer);
    if(solverWorker){solverWorker.terminate();solverWorker=null;}if(workerWatchdog!==null)clearTimeout(workerWatchdog);workerWatchdog=null;
    solverTimer=null;solverKind=null;solverBusy=false;demoSteps=null;demoIndex=0;
  }
  function save() {
    try { localStorage.setItem(KEY,JSON.stringify({version:1,config,preferences,game,meta}));localStorage.setItem(STATS_KEY,JSON.stringify(stats));saveAvailable=true; }
    catch (_) { saveAvailable=false; }
    $('saveStatus').textContent=saveAvailable?'进度自动保存，仅存当前浏览器。':'浏览器未允许保存，本局仍可继续。';
  }
  function validConfig(c) { return object(c) && MODES.includes(c.mode) && SIZES.includes(c.size) && (c.difficulty===undefined||DIFFICULTIES.includes(c.difficulty)) && (c.mode==='daily'?c.size===4&&validDate(c.date)&&(c.difficulty===undefined||c.difficulty==='challenge'):c.date===null); }
  function validMeta(m,g) { return object(m)&&typeof m.id==='string'&&m.id.length>0&&m.id.length<=100&&validTime(m.elapsed)&&typeof m.started==='boolean'&&m.started===(g.moves>0)&&typeof m.paused==='boolean'&&typeof m.assisted==='boolean'&&(!m.paused||m.started&&g.status==='playing')&&(m.started||m.elapsed===0); }
  const validBucket = key => /^free-[3456](?:-(?:easy|standard))?$/.test(key)||key.startsWith('daily-')&&validDate(key.slice(6));
  function validBests(best) { return object(best)&&Object.keys(best).length<=1000&&Object.entries(best).every(([key,b])=>validBucket(key)&&object(b)&&validNumber(b.moves)&&validTime(b.elapsed)); }
  function addBest(target,key,moves,elapsed) { const old=target[key];target[key]={moves:old?Math.min(old.moves,moves):moves,elapsed:old?Math.min(old.elapsed,elapsed):elapsed}; }
  function restore() {
    try {
      const raw=localStorage.getItem(STATS_KEY);
      if(raw) {
        if(raw.length>300000)throw Error('large');const s=JSON.parse(raw);
        if(!object(s)||![1,2].includes(s.version)||!validBests(s.best)||!Array.isArray(s.records)||s.records.length>10)throw Error('stats');
        for(const r of s.records)if(!object(r)||typeof r.id!=='string'||!r.id||r.id.length>100||!validConfig(r.config)||!validNumber(r.moves)||!validTime(r.elapsed)||typeof r.assisted!=='boolean'||!['solved','abandoned'].includes(r.outcome))throw Error('record');
        if(s.version===2) { if(!validBests(s.legacyBest))throw Error('legacy');stats=s; }
        else {
          stats=freshStats();stats.records=s.records;stats.legacyBest=s.best;
          // 旧 best 混入过辅助局；仅从明确标记独立完成的最近记录重建新纪录。
          for(const r of s.records)if(r.outcome==='solved'&&!r.assisted)addBest(stats.best,bucketKey(r.config),r.moves,r.elapsed);
        }
      }
    } catch (_) { stats=freshStats();statsWarning='本机成绩记录无法读取，已重置；当前棋盘进度仍会单独恢复。';message=statsWarning; }
    try {
      const raw=localStorage.getItem(KEY);if(!raw)return;
      if(raw.length>3000000)throw Error('large');const s=JSON.parse(raw);
      if(!object(s)||s.version!==1||!validConfig(s.config)||!E.validateState(s.game)||s.game.size!==s.config.size)throw Error('save');
      if(!E.validateInitial(s.game)||difficultyOf(s.game)!==difficultyOf(s.config))throw Error('initial');
      if(!object(s.preferences)||!SIZES.includes(s.preferences.freeSize)||(s.preferences.freeDifficulty!==undefined&&!DIFFICULTIES.includes(s.preferences.freeDifficulty)))throw Error('preferences');
      if(!validMeta(s.meta,s.game))throw Error('meta');
      config=s.config;preferences={...s.preferences,freeDifficulty:s.preferences.freeDifficulty||'challenge'};game=s.game;meta=s.meta;
      if(config.mode==='daily') { const daily=E.createGame({size:4,seed:'sliding-daily-v1:'+config.date});if(game.seed!==daily.seed||game.initial.some((v,i)=>v!==daily.initial[i]))throw Error('daily seed'); }
      message=config.mode==='daily'&&config.date!==localDate()?'已恢复 '+config.date+' 的旧日期挑战，可继续；新一局会进入今日挑战。':'已恢复上次进度，继续复原吧。';
    } catch (_) {
      config={mode:'free',size:4,date:null,difficulty:'standard'};preferences={freeSize:4,freeDifficulty:'standard'};game=E.createGame({size:4,difficulty:'standard'});meta=freshMeta();
      message='存档不兼容或完整性检查未通过，已开启新一局。';
    }
  }
  function recordGame(outcome) {
    if(!meta.started&&!meta.assisted)return;
    // 已完成的一局不能在换局时被改写为放弃。
    if(game.status==='solved')outcome='solved';
    stats.records=stats.records.filter(r=>r.id!==meta.id);
    stats.records.unshift({id:meta.id,config:{...config},moves:game.moves,elapsed:meta.elapsed,assisted:meta.assisted,outcome});stats.records=stats.records.slice(0,10);
  }
  function updateBest() {
    if(game.status!=='solved'||meta.assisted)return;
    addBest(stats.best,bucketKey(config),game.moves,meta.elapsed);
    const active=bucketKey(config),daily=Object.keys(stats.best).filter(k=>k.startsWith('daily-')).sort();while(daily.length>366){const at=daily.findIndex(key=>key!==active);delete stats.best[daily.splice(at,1)[0]];}
  }
  function renderTime() { $('elapsedValue').textContent=timeText(meta.elapsed); }
  function renderRecords() {
    const best=stats.best[bucketKey(config)],legacy=stats.legacyBest[bucketKey(config)];
    $('bestValue').textContent=best?String(best.moves):'—';$('bestMovesValue').textContent=best?String(best.moves):'—';
    $('fastestValue').textContent=best?timeText(best.elapsed):'—';$('fastestDetail').textContent=best?timeText(best.elapsed):'—';
    $('bestLabel').textContent=config.mode==='daily'?(config.date===localDate()?'今日独立最少步数':config.date+' 最少步数'):'独立最少步数 · '+config.size+'×'+config.size;
    $('recordScope').textContent=scopeLabel(config);$('recordNote').textContent=statsWarning+'独立完成分别记录最少步数与最快用时；辅助局只留最近记录。'+(config.mode==='daily'?' 按本机日期区分，无在线排行榜。':' 按尺寸和难度分别保存，旧版纪录归入挑战。');
    const host=$('recordsList');host.textContent='';
    if(legacy){const note=document.createElement('p');note.className='empty-record';note.textContent='旧版历史：'+legacy.moves+' 步 / '+timeText(legacy.elapsed)+'（未区分辅助，不计独立纪录）。';host.appendChild(note);}
    if(!stats.records.length){const empty=document.createElement('p');empty.className='empty-record';empty.textContent='完成一局后，记录会留在这里。';host.appendChild(empty);}
    for(const r of stats.records){const row=document.createElement('div');row.className='record-entry';const label=document.createElement('span');label.textContent=scopeLabel(r.config);const moves=document.createElement('b');moves.textContent=r.moves+' 步';const detail=document.createElement('small');detail.textContent=(r.outcome==='solved'?'复原完成':'已换新局')+' · '+timeText(r.elapsed)+(r.assisted?' · 使用辅助':' · 独立');row.append(label,moves,detail);host.appendChild(row);}
  }
  function tilePosition(index) { const size=game.size;return {row:Math.floor(index/size),col:index%size}; }
  function placeTile(tile,value,index) {
    const {row,col}=tilePosition(index);tile.style.transform='translate('+(col*100)+'%,'+(row*100)+'%)';tile.setAttribute('aria-label','数字 '+value+'，'+(row+1)+'行'+(col+1)+'列');tile.setAttribute('aria-rowindex',row+1);tile.setAttribute('aria-colindex',col+1);
    const blank=tilePosition(game.board.indexOf(0)),canSlide=game.status!=='solved'&&!meta.paused&&(row===blank.row||col===blank.col);
    tile.classList.toggle('can-slide',canSlide);tile.firstElementChild?.setAttribute('data-slide-arrow',row===blank.row?(col<blank.col?'→':'←'):(row<blank.row?'↓':'↑'));
    tile.classList.toggle('in-place',value===index+1);tile.classList.toggle('hint-tile',hintValue===value);tile.classList.toggle('solved-tile',game.status==='solved');
  }
  function renderBoard() {
    const board=$('puzzleBoard');board.textContent='';tiles.clear();
    board.style.setProperty('--size',game.size);board.setAttribute('data-board-size',game.size);board.setAttribute('aria-rowcount',game.size);board.setAttribute('aria-colcount',game.size);
    const slotCount=game.size*game.size;
    for(let index=0;index<slotCount;index++){const slot=document.createElement('div');slot.className='puzzle-slot';const {row,col}=tilePosition(index);slot.style.transform='translate('+(col*100)+'%,'+(row*100)+'%)';board.appendChild(slot);}
    game.board.forEach((value,index)=>{if(!value)return;const tile=document.createElement('button');tile.type='button';tile.className='puzzle-tile';tile.dataset.value=String(value);tile.setAttribute('role','gridcell');const label=document.createElement('span');label.textContent=String(value);tile.appendChild(label);placeTile(tile,value,index);
      tile.addEventListener('click',event=>{if(event.detail!==0&&performance.now()<suppressClickUntil){event.preventDefault();return;}slide(game.board.indexOf(value));});tiles.set(value,tile);board.appendChild(tile);
    });
  }
  function render() {
    const board=$('puzzleBoard'),tileCount=game.board.filter(Boolean).length;
    if(tiles.size!==tileCount)renderBoard();
    else for(const [value,tile] of tiles)placeTile(tile,value,game.board.indexOf(value));
    board.classList.toggle('solved-board',game.status==='solved');
    const blank=tilePosition(game.board.indexOf(0)),blankText='空格在'+(blank.row+1)+'行'+(blank.col+1)+'列';
    $('blankSpec').textContent=blankText;board.setAttribute('aria-label',game.size+'行'+game.size+'列华容道棋盘，'+blankText);
    $('movesValue').textContent=String(game.moves);$('stepsValue').textContent=game.moves+' 步';$('boardSpec').textContent=scopeLabel(config);$('modeBadge').textContent=modeLabel(config);renderTime();
    $('pauseCover').hidden=!meta.paused;$('pauseButton').disabled=!meta.started||game.status==='solved';$('pauseButton').textContent=meta.paused?'▷ 继续':'Ⅱ 暂停';$('pauseButton').setAttribute('aria-pressed',String(meta.paused));$('assistedBadge').hidden=!meta.assisted;
    const blocked=!available(),daily=config.mode==='daily';
    $('hintButton').disabled=blocked||game.status==='solved'||!!solverKind;$('resetButton').disabled=blocked||!meta.started;
    $('demoButton').disabled=blocked||daily||game.status==='solved';$('demoButton').textContent=solverKind==='demo'?'停止演示':solverBusy?'计算中…':'演示解法';$('demoButton').setAttribute('aria-pressed',String(solverKind==='demo'));
    for(const b of document.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===config.mode));
    for(const b of document.querySelectorAll('[data-size]')){b.setAttribute('aria-pressed',String(Number(b.dataset.size)===game.size));b.disabled=daily;}
    for(const b of document.querySelectorAll('[data-difficulty]')){b.setAttribute('aria-pressed',String(b.dataset.difficulty===difficultyOf(config)));b.disabled=daily;}
    $('difficultyDescription').textContent=daily?'每日挑战保留原有固定打乱算法。':difficultyOf(config)==='challenge'?'完整随机可解盘面，适合长局挑战。':'从完成盘面合法逆行 '+game.shuffleSteps+' 步生成；生成步数不是最短解长度。';
    for(const b of document.querySelectorAll('[data-direction]'))b.disabled=blocked||game.status==='solved';
    $('modeDescription').textContent=daily?config.date+' · 本机日期挑战，固定 4×4 打乱；可提示，不提供演示。':'自由尝试，可用提示或演示辅助复原。';
    $('sizeDescription').textContent=daily?'每日挑战固定 4 × 4；切回自由模式可更换盘面。':'确认后切换盘面并开始新局。';
    $('gameMessage').textContent=message;renderRecords();
  }
  function openDialog(id) { settleClock();cancelSolver();clearHint();pointer=null;dialogOwners.set(id,meta.id);$(id).showModal();syncClock();render(); }
  function closeDialog(id) { if(id==='confirmDialog')pending=null;$(id).close();syncClock();render(); }
  function clearHint() { hintValue=0;for(const tile of tiles.values())tile.classList.remove('hint-tile'); }
  function conclude() {
    if(game.status!=='solved'||!meta.started)return;
    cancelSolver();updateBest();recordGame('solved');
    const best=stats.best[bucketKey(config)];
    $('resultMoves').textContent=String(game.moves);$('resultElapsed').textContent=timeText(meta.elapsed);$('resultBest').textContent=best?String(best.moves):'—';
    $('winDescription').textContent=meta.assisted?'本局借助了提示或演示，已留作辅助记录；独立纪录等你下次挑战。':best&&best.moves===game.moves?'已达到本机独立最少步数纪录！再来挑战更少步数或更快用时。':'复原完成，试着刷新独立最少步数与最快用时吧。';
    openDialog('winDialog');
  }
  function slide(index,fromDemo=false) {
    if(!available()||game.status==='solved')return;
    if(!fromDemo){settleClock();cancelSolver();}
    if(!E.availableSlides(game).includes(index)){message='只能移动与空格同行或同列的方块。';syncClock();render();return;}
    settleClock();const moved=game.board[index],before=game.moves;game=fromDemo?E.moveTile(game,index):E.slideTile(game,index);if(game.moves===before)return;meta.started=true;
    clearHint();message='数字 '+moved+' 移动，累计 '+game.moves+' 步。';
    syncClock();render();conclude();save();
    if(!fromDemo&&!hasDialog()){const tile=tiles.get(moved);if(tile)tile.focus();}
  }
  function moveDirection(direction) {
    if(!available()||game.status==='solved')return;
    const index=E.directionTile(game,direction);
    if(index<0){settleClock();cancelSolver();message='这个方向没有可移动的方块。';syncClock();render();return;}
    slide(index);
  }
  function finishComputationFailure(result) {
    cancelSolver();message=result.status==='timeout'||result.status==='node-limit'?'本次计算达到时间或节点预算，请稍后重试或先移动一步。':result.status==='cancelled'?'已停止计算。':'本次未找到可演示路径，可以继续自行复原后再试。';
    syncClock();render();
  }
  function scheduleDemo(token) {
    solverTimer=setTimeout(()=>{
      solverTimer=null;if(token!==generation||solverKind!=='demo'||!available())return;
      const step=demoSteps[demoIndex++];
      if(!E.availableMoves(game).includes(step)){message='演示已停止，可自行继续。';cancelSolver();syncClock();render();return;}
      slide(step,true);
      if(token!==generation||game.status==='solved')return;
      message='正在演示 '+demoIndex+' / '+demoSteps.length+' 步，可停止或移动方块接手。';render();
      if(demoIndex<demoSteps.length)scheduleDemo(token);else {cancelSolver();syncClock();render();}
    },220);
  }
  function requestSolution(kind) {
    if(!available()||game.status==='solved'||kind==='demo'&&config.mode==='daily')return;
    settleClock();cancelSolver();clearHint();solverKind=kind;solverBusy=true;const token=generation,id=meta.id,board=game.board.join(',');
    message='正在计算'+(kind==='demo'?'演示路径':'下一步提示')+'…';syncClock();render();
    const complete=result=>{
      if(token!==generation||id!==meta.id||board!==game.board.join(',')||!available()||!solverBusy||solverKind!==kind)return;
      if(!object(result)||typeof result.status!=='string')result={status:'invalid',steps:null};
      if(solverWorker){solverWorker.terminate();solverWorker=null;}if(workerWatchdog!==null)clearTimeout(workerWatchdog);workerWatchdog=null;
      solverBusy=false;
      if(result.status!=='solved'||!result.steps||!result.steps.length){finishComputationFailure(result);return;}
      meta.assisted=true;
      if(kind==='hint') {const index=result.steps[0];hintValue=game.board[index];message='提示：先把数字 '+hintValue+' 滑入空格。';solverKind=null;}
      else {demoSteps=result.steps;demoIndex=0;message=(result.optimal?'已找到最短解':'已找到可行解（不保证最短）')+'，共 '+result.steps.length+' 步；随时可停止。';scheduleDemo(token);}
      syncClock();render();save();
    };
    solverTimer=setTimeout(()=>{
      solverTimer=null;if(token!==generation||id!==meta.id||board!==game.board.join(',')||!available())return;
      const fallback=()=>{
        if(token!==generation||!available())return;
        // file:// 或禁用 Worker 时仍可离线使用；同步回退沿用明确的时间/节点上限。
        complete(E.analyzeSolution(game,{timeLimitMs:250,maxNodes:250000,shouldCancel:()=>token!==generation}));
      };
      if(typeof window.Worker!=='function'){fallback();return;}
      try {
        solverWorker=new window.Worker('js/solver-worker.js');
        solverWorker.onmessage=event=>{if(event.data&&event.data.id===token)complete(event.data.result);};
        solverWorker.onerror=()=>{
          if(token!==generation)return;
          if(solverWorker){solverWorker.terminate();solverWorker=null;}if(workerWatchdog!==null)clearTimeout(workerWatchdog);workerWatchdog=null;
          fallback();
        };
        workerWatchdog=setTimeout(()=>complete({status:'timeout',steps:null}),1200);
        solverWorker.postMessage({id:token,game});
      } catch (_) {if(solverWorker){solverWorker.terminate();solverWorker=null;}if(workerWatchdog!==null)clearTimeout(workerWatchdog);workerWatchdog=null;fallback();}
    },20);
  }
  function hint() { requestSolution('hint'); }
  function demo() { if(solverKind==='demo'){settleClock();cancelSolver();message='已停止演示，可自行继续复原。';syncClock();render();save();}else requestSolution('demo'); }
  function closeAllDialogs() { for(const d of document.querySelectorAll('dialog')){dialogOwners.delete(d.getAttribute('id'));if(d.open)d.close();} }
  function resetShuffle() {
    if(!meta.started)return;settleClock();cancelSolver();closeAllDialogs();
    recordGame('abandoned');game=E.resetShuffle(game);meta=freshMeta();clearHint();pointer=null;
    message='已回到本局开头的打乱，重新开始。';syncClock();render();save();$('puzzleBoard').focus();
  }
  function requestStart(next,force=false) {
    if(hasDialog()||!validConfig(next))return;if(!force&&next.mode===config.mode&&next.size===config.size&&next.date===config.date&&difficultyOf(next)===difficultyOf(config))return;
    pending=next;$('confirmTitle').textContent='开始新一局？';
    $('confirmDescription').textContent='当前进度会被替换。下一局：'+scopeLabel(next)+(next.mode==='daily'?'；重开相同日期会使用相同打乱。':'。');openDialog('confirmDialog');
  }
  function startGame(next) {
    if(!validConfig(next))return;settleClock();cancelSolver();if(meta.started||meta.assisted)recordGame('abandoned');closeAllDialogs();
    config={...next,date:next.mode==='daily'?localDate():null};if(config.mode==='free'){preferences.freeSize=config.size;preferences.freeDifficulty=difficultyOf(config);}
    game=E.createGame({size:config.size,seed:config.mode==='daily'?'sliding-daily-v1:'+config.date:undefined,difficulty:config.mode==='daily'?undefined:config.difficulty});meta=freshMeta();pending=null;pointer=null;clearHint();
    message='新一局已准备好，移动任意方块开始计时。';syncClock();render();save();$('puzzleBoard').focus();
  }
  const newConfig = () => config.mode==='daily'?{mode:'daily',size:4,date:localDate()}:{mode:'free',size:config.size,date:null,difficulty:difficultyOf(config)};
  function pointerDown(event) {
    if(!available()||game.status==='solved'||event.isPrimary===false||event.button!==undefined&&event.button!==0)return;
    pointer={id:event.pointerId,x:event.clientX,y:event.clientY,dragging:false};
  }
  function pointerMove(event) {
    if(!pointer||event.pointerId!==pointer.id)return;
    if(Math.max(Math.abs(event.clientX-pointer.x),Math.abs(event.clientY-pointer.y))<26)return;
    if(!pointer.dragging){pointer.dragging=true;const board=$('puzzleBoard');if(board.setPointerCapture)try{board.setPointerCapture(event.pointerId);}catch(_){}}
    event.preventDefault();
  }
  function pointerUp(event) {
    if(!pointer||event.pointerId!==pointer.id)return;const p=pointer;pointer=null;const dx=event.clientX-p.x,dy=event.clientY-p.y;
    if(Math.max(Math.abs(dx),Math.abs(dy))<26)return;
    suppressClickUntil=performance.now()+500;event.preventDefault();moveDirection(Math.abs(dx)>Math.abs(dy)?dx>0?'right':'left':dy>0?'down':'up');
  }
  restore();syncClock();render();save();
  $('newGameButton').addEventListener('click',()=>requestStart(newConfig(),true));
  $('confirmNewButton').addEventListener('click',()=>{if(!$('confirmDialog').open||!pending)return;if(pending.reset)resetShuffle();else startGame(pending);});
  $('winNewButton').addEventListener('click',()=>startGame(newConfig()));
  $('hintButton').addEventListener('click',hint);$('demoButton').addEventListener('click',demo);
  $('resetButton').addEventListener('click',()=>requestReset());
  function requestReset() { if(!meta.started||!available())return;pending={reset:true};$('confirmDescription').textContent='重置会回到本局开头的打乱，当前步数与用时清零。';$('confirmTitle').textContent='重置本局？';openDialog('confirmDialog'); }
  for(const b of document.querySelectorAll('[data-mode]'))b.addEventListener('click',()=>requestStart(b.dataset.mode==='daily'?{mode:'daily',size:4,date:localDate()}:{mode:'free',size:preferences.freeSize,date:null,difficulty:preferences.freeDifficulty}));
  for(const b of document.querySelectorAll('[data-size]'))b.addEventListener('click',()=>{if(config.mode==='free')requestStart({mode:'free',size:Number(b.dataset.size),date:null,difficulty:difficultyOf(config)});});
  for(const b of document.querySelectorAll('[data-difficulty]'))b.addEventListener('click',()=>{if(config.mode==='free')requestStart({...config,difficulty:b.dataset.difficulty});});
  for(const b of document.querySelectorAll('[data-direction]'))b.addEventListener('click',()=>moveDirection(b.dataset.direction));
  $('pauseButton').addEventListener('click',()=>setPaused(!meta.paused));$('resumeButton').addEventListener('click',()=>setPaused(false));$('rulesButton').addEventListener('click',()=>openDialog('rulesDialog'));
  function setPaused(paused) { if(!meta.started||game.status==='solved')return;settleClock();cancelSolver();meta.paused=paused;clearHint();pointer=null;message=paused?'已暂停，计时不会增加。':'继续复原吧。';syncClock();render();save();if(paused)$('resumeButton').focus();else $('puzzleBoard').focus(); }
  for(const b of document.querySelectorAll('[data-close]'))b.addEventListener('click',()=>closeDialog(b.dataset.close));
  for(const d of document.querySelectorAll('dialog'))d.addEventListener('close',()=>{
    const id=d.getAttribute('id');if(d.open||dialogOwners.get(id)!==meta.id)return;
    dialogOwners.delete(id);if(id==='confirmDialog'){pending=null;$('confirmTitle').textContent='开始新一局？';}
    syncClock();render();save();
  });
  $('puzzleBoard').addEventListener('pointerdown',pointerDown);$('puzzleBoard').addEventListener('pointerup',pointerUp);$('puzzleBoard').addEventListener('pointermove',pointerMove);$('puzzleBoard').addEventListener('contextmenu',event=>event.preventDefault());
  document.addEventListener('pointerup',pointerUp);document.addEventListener('pointermove',pointerMove);document.addEventListener('pointercancel',()=>{pointer=null;});
  document.addEventListener('keydown',event=>{
    const target=event.target,control=target&&target.closest&&target.closest('input,textarea,select,[contenteditable="true"]');if(control||hasDialog()||menuOpen||document.hidden)return;if(target&&target.closest&&target.closest('a,button,summary')&&!target.closest('.puzzle-tile'))return;
    const key=event.key.toLowerCase();if(event.altKey||event.ctrlKey||event.metaKey)return;
    if(key==='escape'){if(hintValue||solverKind){event.preventDefault();settleClock();cancelSolver();clearHint();message='已取消提示或演示。';syncClock();render();}return;}
    if(key==='p'&&!event.repeat){event.preventDefault();setPaused(!meta.paused);return;}if(meta.paused)return;
    const direction={arrowup:'up',w:'up',k:'up',arrowdown:'down',s:'down',j:'down',arrowleft:'left',a:'left',h:'left',arrowright:'right',d:'right',l:'right'}[key];
    if(direction){event.preventDefault();moveDirection(direction);}
    else if(key==='t'&&!event.repeat){event.preventDefault();hint();}
    else if(key==='r'&&!event.repeat){event.preventDefault();requestStart(newConfig(),true);}
  });
  document.addEventListener('collection-menu-change',event=>{settleClock();cancelSolver();clearHint();menuOpen=!!(event.detail&&event.detail.open);pointer=null;syncClock();render();});
  document.addEventListener('visibilitychange',()=>{settleClock();cancelSolver();clearHint();pointer=null;syncClock();render();save();});
  window.addEventListener('pagehide',()=>{settleClock();cancelSolver();clockActive=false;pointer=null;save();});window.addEventListener('pageshow',()=>{cancelSolver();clearHint();syncClock();render();save();});
  setInterval(()=>{settleClock();renderTime();if(++ticks%10===0)save();},250);
})();
