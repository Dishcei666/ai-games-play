(function () {
  'use strict';
  const E = window.ZumaEngine, R = window.ZumaRenderer, $ = id => document.getElementById(id);
  const SETTINGS_KEY = 'ai-collection.zuma.settings.v1', RECORDS_KEY = 'ai-collection.zuma.records.v1';
  const LEVELS = E.LEVELS.map(level=>level.id), WORLD = {width:E.WIDTH,height:E.HEIGHT};
  const colors = {red:{name:'红色',symbol:'❀'},blue:{name:'蓝色',symbol:'❋'},gold:{name:'金色',symbol:'✧'},green:{name:'绿色',symbol:'❦'}};
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const number = value => Number.isSafeInteger(value) && value >= 0 && value <= 1e9;
  const freshRecords = () => ({version:1,levels:Object.fromEntries(LEVELS.map(id=>[id,{bestScore:0,maxCombo:0,cleared:false}]))});
  const timeText = value => {const seconds=Math.floor(value);return Math.floor(seconds/60).toString().padStart(2,'0')+':'+(seconds%60).toString().padStart(2,'0');};
  let settings = {version:1,sound:true,aimGuide:true,lastLevel:1}, records = freshRecords();
  let storageWarning = '', saveFailed = false, audioWarning = '', audio = null;
  function read(key) {const raw=localStorage.getItem(key);if(raw===null)return undefined;if(raw.length>50000)throw Error('large');return JSON.parse(raw);}
  try {
    const saved=read(SETTINGS_KEY);
    if(saved!==undefined){if(!object(saved)||saved.version!==1||typeof saved.sound!=='boolean'||typeof saved.aimGuide!=='boolean'||!LEVELS.includes(saved.lastLevel))throw Error('settings');settings=saved;}
  } catch (_) {storageWarning='本机设置无法读取，已恢复默认设置。';}
  try {
    const saved=read(RECORDS_KEY);
    if(saved!==undefined){
      if(!object(saved)||saved.version!==1||!object(saved.levels)||Object.keys(saved.levels).length!==LEVELS.length)throw Error('records');
      for(const id of LEVELS){const best=saved.levels[id];if(!object(best)||!number(best.bestScore)||!number(best.maxCombo)||typeof best.cleared!=='boolean')throw Error('level');}
      records=saved;
    }
  } catch (_) {storageWarning+=(storageWarning?' ':'')+'本机最佳记录无法读取，已重置记录。';}

  const canvas = $('gameCanvas'), ctx = canvas.getContext('2d');
  let game = E.createGame({level:settings.lastLevel}), angle = -Math.PI / 2, effects = [];
  let started = false, paused = false, menuOpen = false, pageAway = false, focusAway = false, resultDismissed = false, roundRecorded = false;
  let pointer = null, pending = null, roundId = 1, message = '点击“开始本关”，珠链才会前进。';
  let frameId = null, generation = 0, lastFrame = null, reducedMotion = false;
  const dialogOwners = new Map();
  const media = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  reducedMotion=!!(media&&media.matches);
  const hasDialog = () => !!document.querySelector('dialog[open]');
  const available = () => !!ctx && started && !paused && !menuOpen && !pageAway && !focusAway && !document.hidden && !hasDialog() && game.status==='playing';

  function save() {
    try {localStorage.setItem(SETTINGS_KEY,JSON.stringify(settings));localStorage.setItem(RECORDS_KEY,JSON.stringify(records));saveFailed=false;}
    catch (_) {saveFailed=true;}
    renderStorage();
  }
  function renderStorage() {
    $('storageNotice').textContent=[storageWarning,saveFailed?'浏览器未允许保存，本局仍可继续。':'刷新会重开本关，最佳记录仅存此浏览器。',audioWarning].filter(Boolean).join(' ');
  }
  function recordBest() {
    if(!started)return;
    const best=records.levels[game.level];
    best.bestScore=Math.max(best.bestScore,game.score);best.maxCombo=Math.max(best.maxCombo,game.maxCombo);
    if(game.status==='won')best.cleared=true;
  }
  function ensureAudio() {
    if(!settings.sound)return;
    try {
      const Audio=window.AudioContext||window.webkitAudioContext;
      if(!Audio){audioWarning='当前浏览器没有启用音频，游戏仍可继续。';renderStorage();return;}
      if(!audio)audio=new Audio();
      if(audio.state==='suspended'){const result=audio.resume();if(result&&result.catch)result.catch(()=>{audioWarning='音频暂不可用，游戏仍可继续。';renderStorage();});}
    } catch (_) {audioWarning='音频暂不可用，游戏仍可继续。';renderStorage();}
  }
  function sound(event) {
    if(!settings.sound||!audio)return;
    const tones={shot:[410,.045,.025],pop:[560+Math.min(6,event.combo||1)*90,.12,.045],won:[880,.24,.06],lost:[130,.25,.045],swap:[320,.045,.018]};
    const tone=tones[event.type];if(!tone)return;
    try {
      const oscillator=audio.createOscillator(),gain=audio.createGain(),now=audio.currentTime;
      oscillator.type=event.type==='shot'?'triangle':'sine';oscillator.frequency.setValueAtTime(tone[0],now);oscillator.frequency.exponentialRampToValueAtTime(tone[0]*(event.type==='lost'?.55:1.22),now+tone[1]);
      gain.gain.setValueAtTime(tone[2],now);gain.gain.exponentialRampToValueAtTime(.001,now+tone[1]);oscillator.connect(gain);gain.connect(audio.destination);oscillator.start(now);oscillator.stop(now+tone[1]);
    } catch (_) {audioWarning='音频暂不可用，游戏仍可继续。';renderStorage();}
  }
  function draw() {
    if(!ctx)return;
    ctx.setTransform(canvas.width/WORLD.width,0,0,canvas.height/WORLD.height,0,0);
    R.draw(ctx,game,{angle,aimGuide:settings.aimGuide,effects,reducedMotion});
  }
  function resizeCanvas() {
    const rect=canvas.getBoundingClientRect(),dpr=Math.max(1,Math.min(3,Number(window.devicePixelRatio)||1));
    const width=Math.max(1,Math.round(rect.width*dpr)),height=Math.max(1,Math.round(rect.height*dpr));
    if(canvas.width!==width)canvas.width=width;if(canvas.height!==height)canvas.height=height;
    draw();
  }
  function renderHUD() {
    const queued=game.pending.length,total=game.chain.length+queued;
    $('scoreValue').textContent=String(game.score);$('comboValue').textContent='×'+Math.max(1,game.maxCombo);$('remainingValue').textContent='剩余 '+total+' 颗'+(queued?' · 待出 '+queued:'');$('elapsedValue').textContent=timeText(game.time);
    const best=records.levels[game.level];$('bestScoreValue').textContent=best.bestScore||best.cleared?String(best.bestScore):'—';$('bestComboValue').textContent=best.maxCombo?'×'+best.maxCombo:'—';
    for(const [id,color]of [['currentBall',game.current],['nextBall',game.next]]){
      const info=colors[color]||{name:'待装填',symbol:'·'};$(id).className='ammo-bead '+color;$(id).textContent=info.symbol;$(id).setAttribute('aria-label',(id==='currentBall'?'当前':'备用')+info.name+'弹');
    }
  }
  function renderUI() {
    const level=E.getLevel(game.level);$('levelNumber').textContent='第 '+game.level+' 关';$('levelName').textContent=level.name;$('levelDescription').textContent=level.description||'瞄准同色珠，给珠链留出回旋空间。';
    $('readyTitle').textContent='第 '+game.level+' 关 · '+level.name;$('readyDescription').textContent=level.description||'瞄准同色珠，让三颗或更多相遇。';
    $('readyCover').hidden=started;$('pauseCover').hidden=!paused;$('resultCover').hidden=!(started&&game.status!=='playing'&&!resultDismissed);
    $('startButton').disabled=!ctx;$('pauseButton').disabled=!started||game.status!=='playing';$('pauseButton').textContent=paused?'继续 P':'暂停 P';$('pauseButton').setAttribute('aria-pressed',String(paused));$('swapButton').disabled=!available();
    $('soundSetting').checked=settings.sound;$('aimSetting').checked=settings.aimGuide;$('gameMessage').textContent=message;
    for(const b of document.querySelectorAll('[data-level]')){
      const id=Number(b.dataset.level),entry=E.getLevel(id);b.setAttribute('aria-pressed',String(id===game.level));b.classList.toggle('cleared',records.levels[id].cleared);
      const name=b.querySelector('span');if(name)name.textContent=entry.name;
      $('levelRecord'+id).textContent=records.levels[id].cleared?'已通关 ✓':'尚未通关';
    }
    renderHUD();renderStorage();draw();
  }
  function clearPointer() {
    const old=pointer;pointer=null;
    if(old&&canvas.releasePointerCapture)try{canvas.releasePointerCapture(old.id);}catch(_){}
  }
  function invalidateLoop() {
    generation++;if(frameId!==null)window.cancelAnimationFrame(frameId);frameId=null;lastFrame=null;
  }
  function schedule() {
    if(frameId!==null||!available())return;
    const token=generation;
    frameId=window.requestAnimationFrame(timestamp=>frame(timestamp,token));
  }
  function syncLoop() {invalidateLoop();schedule();}
  function finishRound() {
    if(roundRecorded||game.status==='playing')return;
    roundRecorded=true;clearPointer();invalidateLoop();recordBest();save();
    const won=game.status==='won',allCleared=LEVELS.every(id=>records.levels[id].cleared);$('resultEmblem').textContent=won?'✦':'◉';$('resultOverline').textContent=won?'珠链已清空':'珠链抵达洞口';
    $('resultTitle').textContent=won?(allCleared?'三关走过，石庭归静。':game.level===3?'第三关，理顺了。':'这一关，理顺了。'):'再换一种瞄准顺序。';
    $('resultDescription').textContent=won?(allCleared?'三关试玩已完成。可以重试刷新分数，也可直接选择任一关。':game.level===3?'本关已通过，还可以选择前两关继续挑战。':'下一条曲径已经准备好。'):'本次最高分已保留，重试会回到相同的初始珠链。';
    $('resultScore').textContent=String(game.score);$('resultCombo').textContent='×'+Math.max(1,game.maxCombo);$('resultTime').textContent=timeText(game.time);$('nextButton').hidden=!won||game.level===3;
    message=won?'本关已清空，最佳记录已保存。':'珠链抵达终点，可以重试相同开局。';renderUI();
  }
  function apply(next) {
    if(next===game)return false;
    game=next;
    const events=Array.isArray(next.events)?next.events:[];
    if(R.createEffects){const added=R.createEffects(events);effects=effects.concat(reducedMotion?added.filter(e=>e.type==='ring'||e.type==='text'):added).slice(-400);}
    for(const event of events){sound(event);if(event.type==='pop')message=(event.combo>1?event.combo+' 连锁！':'同色消除！')+' 消除 '+event.count+' 颗珠子。';}
    renderHUD();$('gameMessage').textContent=message;
    if(game.status!=='playing')finishRound();
    return true;
  }
  function frame(timestamp,token) {
    if(token!==generation)return;
    frameId=null;
    if(!available()){lastFrame=null;return;}
    const dt=lastFrame===null?0:Math.min(.1,Math.max(0,(timestamp-lastFrame)/1000));lastFrame=timestamp;
    if(dt>0){apply(E.advance(game,dt));if(R.updateEffects)effects=R.updateEffects(effects,dt);}
    draw();schedule();
  }
  function begin() {
    if(started||game.status!=='playing'||!ctx)return;
    ensureAudio();started=true;paused=false;message='彩珠会从入口逐颗进入。空格或右键可以免费换球。';renderUI();syncLoop();canvas.focus();
  }
  function fire() {
    if(!available())return;
    ensureAudio();apply(E.shoot(game,angle));draw();
  }
  function swap() {
    if(!available())return;
    ensureAudio();apply(E.swap(game));draw();
  }
  function setPaused(value) {
    if(!started||game.status!=='playing')return;
    clearPointer();paused=!!value;message=paused?'已暂停，珠链和用时不会前进。':'继续瞄准吧。';renderUI();syncLoop();
    if(paused)$('resumeButton').focus();else canvas.focus();
  }
  function openDialog(id) {
    clearPointer();invalidateLoop();dialogOwners.set(id,roundId);$(id).showModal();renderUI();
  }
  function closeDialog(id) {if(id==='confirmDialog')pending=null;$(id).close();renderUI();syncLoop();}
  function closeAllDialogs() {for(const d of document.querySelectorAll('dialog')){dialogOwners.delete(d.getAttribute('id'));if(d.open)d.close();}}
  function prepareLevel(id,retry=false,autoStart=false) {
    if(!LEVELS.includes(id))return;
    const seed=retry?game.seed:undefined;recordBest();save();invalidateLoop();clearPointer();closeAllDialogs();roundId++;
    game=E.createGame({level:id,seed});started=false;paused=false;resultDismissed=false;roundRecorded=false;effects=[];angle=-Math.PI/2;pending=null;settings.lastLevel=id;
    message=retry?'已回到相同珠链，点击开始再试一次。':'点击“开始本关”，珠链才会前进。';save();renderUI();
    if(autoStart)begin();else $('startButton').focus();
  }
  function requestLevel(id,retry=false) {
    if(hasDialog()||!LEVELS.includes(id))return;
    if(!retry&&id===game.level)return;
    pending={id,retry};$('confirmTitle').textContent=retry?'重试这一关？':'切换到第 '+id+' 关？';$('confirmDescription').textContent='当前局会结束，已取得的最高分会保留。'+(retry?'重试会使用相同珠链。':'新关卡会先等待你点击开始。');openDialog('confirmDialog');
  }
  function point(event) {
    const rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height)return null;
    return {x:(event.clientX-rect.left)*WORLD.width/rect.width,y:(event.clientY-rect.top)*WORLD.height/rect.height};
  }
  function inField(p) {return p&&p.x>=0&&p.y>=0&&p.x<=WORLD.width&&p.y<=WORLD.height;}
  function aimAt(p) {
    if(!p)return;const frog=E.getLevel(game.level).shooter,dx=p.x-frog.x,dy=p.y-frog.y;
    if(dx*dx+dy*dy>25)angle=Math.atan2(dy,dx);
  }
  function pointerDown(event) {
    if(!available()||event.isPrimary===false||event.button!==undefined&&event.button!==0||pointer)return;
    ensureAudio();const p=point(event);if(!inField(p))return;pointer={id:event.pointerId,type:event.pointerType||'mouse'};aimAt(p);
    if(canvas.setPointerCapture)try{canvas.setPointerCapture(event.pointerId);}catch(_){}
    canvas.focus();draw();event.preventDefault();
  }
  function pointerMove(event) {
    if(!available())return;
    if(pointer&&event.pointerId!==pointer.id)return;
    if(!pointer&&event.pointerType==='touch')return;
    aimAt(point(event));draw();if(pointer)event.preventDefault();
  }
  function pointerUp(event) {
    if(!pointer||event.pointerId!==pointer.id)return;
    const p=point(event);clearPointer();event.preventDefault();if(!available()||!inField(p))return;
    const frog=E.getLevel(game.level).shooter;if(Math.hypot(p.x-frog.x,p.y-frog.y)<62){message='已取消这一发，重新瞄准即可。';$('gameMessage').textContent=message;return;}
    aimAt(p);fire();
  }
  $('startButton').addEventListener('click',begin);$('pauseButton').addEventListener('click',()=>setPaused(!paused));$('resumeButton').addEventListener('click',()=>setPaused(false));$('swapButton').addEventListener('click',swap);
  $('retryButton').addEventListener('click',()=>requestLevel(game.level,true));$('resultRetryButton').addEventListener('click',()=>prepareLevel(game.level,true));$('nextButton').addEventListener('click',()=>{if(game.status==='won'&&game.level<3)prepareLevel(game.level+1,false,true);});
  $('inspectButton').addEventListener('click',()=>{resultDismissed=true;renderUI();canvas.focus();});$('rulesButton').addEventListener('click',()=>openDialog('rulesDialog'));
  for(const b of document.querySelectorAll('[data-level]'))b.addEventListener('click',()=>requestLevel(Number(b.dataset.level)));
  $('confirmButton').addEventListener('click',()=>{if($('confirmDialog').open&&pending)prepareLevel(pending.id,pending.retry);});
  for(const b of document.querySelectorAll('[data-close]'))b.addEventListener('click',()=>closeDialog(b.dataset.close));
  for(const d of document.querySelectorAll('dialog'))d.addEventListener('close',()=>{const id=d.getAttribute('id');if(d.open||dialogOwners.get(id)!==roundId)return;dialogOwners.delete(id);if(id==='confirmDialog')pending=null;renderUI();syncLoop();});
  $('soundSetting').addEventListener('change',()=>{settings.sound=$('soundSetting').checked;audioWarning='';if(settings.sound)ensureAudio();save();});$('aimSetting').addEventListener('change',()=>{settings.aimGuide=$('aimSetting').checked;draw();save();});
  canvas.addEventListener('pointerdown',pointerDown);canvas.addEventListener('pointermove',pointerMove);canvas.addEventListener('pointerup',pointerUp);canvas.addEventListener('pointercancel',clearPointer);canvas.addEventListener('lostpointercapture',clearPointer);
  canvas.addEventListener('contextmenu',event=>{event.preventDefault();if(event.pointerType==='touch'||pointer&&pointer.type==='touch'||event.sourceCapabilities&&event.sourceCapabilities.firesTouchEvents)return;clearPointer();swap();});
  document.addEventListener('keydown',event=>{
    const target=event.target;if(hasDialog()||menuOpen||pageAway||document.hidden||event.altKey||event.ctrlKey||event.metaKey)return;
    const key=event.key.toLowerCase();
    const resumeShortcut=paused&&key==='p'&&(target===$('resumeButton')||target===$('pauseButton'));
    if(!resumeShortcut&&target&&target.closest&&target.closest('input,textarea,select,[contenteditable="true"],a,button,summary'))return;
    if(key==='escape'){clearPointer();return;}
    if(key==='p'&&!event.repeat){event.preventDefault();setPaused(!paused);return;}
    if(key==='r'&&!event.repeat){event.preventDefault();requestLevel(game.level,true);return;}
    if(paused)return;
    if(key==='enter'&&!event.repeat){event.preventDefault();if(!started)begin();else fire();}
    else if((key===' '||key==='spacebar')&&!event.repeat){event.preventDefault();swap();}
    else if(key==='arrowleft'||key==='arrowright'){event.preventDefault();angle+=key==='arrowleft'?-.065:.065;angle=Math.atan2(Math.sin(angle),Math.cos(angle));draw();}
  });
  document.addEventListener('collection-menu-change',event=>{clearPointer();menuOpen=!!(event.detail&&event.detail.open);renderUI();syncLoop();});
  document.addEventListener('visibilitychange',()=>{clearPointer();renderUI();syncLoop();if(document.hidden){recordBest();save();}});
  window.addEventListener('resize',()=>{clearPointer();resizeCanvas();});window.addEventListener('pagehide',()=>{pageAway=true;clearPointer();invalidateLoop();recordBest();save();});window.addEventListener('pageshow',()=>{pageAway=false;clearPointer();resizeCanvas();renderUI();syncLoop();});
  window.addEventListener('blur',()=>{focusAway=true;clearPointer();renderUI();syncLoop();});window.addEventListener('focus',()=>{focusAway=false;clearPointer();renderUI();syncLoop();});
  if(media&&media.addEventListener)media.addEventListener('change',event=>{reducedMotion=!!event.matches;if(reducedMotion)effects=effects.filter(e=>e.type==='ring'||e.type==='text');draw();});
  resizeCanvas();renderUI();
})();
