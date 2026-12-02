(function(){
  'use strict';
  const E=window.TetrisEngine,S=window.TetrisSession,R=window.TetrisRenderer,A=window.TetrisAI,$=id=>document.getElementById(id);
  const KEY='ai-collection.tetris.game.v1',STATS='ai-collection.tetris.stats.v1';
  const names={easy:'入门',medium:'进阶',hard:'高手'},delays={easy:850,medium:550,hard:300},startLevels=S.START_LEVELS;
  const freshStats=()=>({version:1,classic:Object.fromEntries(startLevels.map(level=>[level,0])),versus:{easy:{wins:0,losses:0,draws:0},medium:{wins:0,losses:0,draws:0},hard:{wins:0,losses:0,draws:0}},counted:[]});
  const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v),count=v=>Number.isSafeInteger(v)&&v>=0&&v<=1e9;
  const id=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,11);
  const time=value=>{const seconds=Math.floor(value/1000);return Math.floor(seconds/60).toString().padStart(2,'0')+':'+(seconds%60).toString().padStart(2,'0');};
  let game=S.create(),roundId=id(),stats=freshStats(),settings={sound:true,ghost:true},paused=false,menuOpen=false,pageAway=false;
  let warning='',saveFailed=false,audio=null,audioUnavailable=false,raf=null,generation=0,lastFrame=null,saveAfter=0,aiAfter=0,confirmAction=null;
  let message='点击开始，或在棋盘上使用方向键开始。',renderers=[],previewKeys=[],pointer=null,keyboardMode='';
  const held=new Map(),activeHorizontal=[null,null],repeatTimers=[150,150];
  const media=window.matchMedia?.('(prefers-reduced-motion: reduce)');let reducedMotion=!!media?.matches;
  $('startLevelSelect').replaceChildren(...startLevels.map(level=>{
    const option=document.createElement('option');option.value=String(level);option.textContent='第 '+level+' 级 · '+(E.dropInterval(level)/1000).toFixed(2)+' 秒 / 格';return option;
  }));
  try{
    const raw=localStorage.getItem(STATS);
    if(raw){if(raw.length>20000)throw Error('large');const saved=JSON.parse(raw);
      if(!object(saved)||saved.version!==1||!object(saved.classic)||![1,5,10].every(k=>count(saved.classic[k]))||!startLevels.every(k=>!Object.hasOwn(saved.classic,k)||count(saved.classic[k]))||!object(saved.versus)||!Object.keys(names).every(k=>object(saved.versus[k])&&['wins','losses','draws'].every(n=>count(saved.versus[k][n])))||!Array.isArray(saved.counted)||saved.counted.length>64||!saved.counted.every(v=>typeof v==='string'&&/^[a-z0-9-]{1,60}$/.test(v)))throw Error('stats');
      // v1 originally had only levels 1/5/10. Keep those scores and AI records;
      // initialize newly selectable levels independently instead of resetting.
      stats={version:1,classic:Object.fromEntries(startLevels.map(level=>[level,saved.classic[level]??0])),versus:Object.fromEntries(Object.keys(names).map(level=>[level,{wins:saved.versus[level].wins,losses:saved.versus[level].losses,draws:saved.versus[level].draws}])),counted:saved.counted.slice()};
    }
  }catch(_){warning='本机成绩损坏，已重置成绩；游戏仍可继续。';}
  try{
    const raw=localStorage.getItem(KEY);
    if(raw){if(raw.length>200000)throw Error('large');const saved=JSON.parse(raw);
      if(!object(saved)||saved.version!==1||typeof saved.id!=='string'||!/^[a-z0-9-]{1,60}$/.test(saved.id)||!object(saved.settings)||typeof saved.settings.sound!=='boolean'||typeof saved.settings.ghost!=='boolean'||typeof saved.paused!=='boolean')throw Error('save');
      game=S.deserializeState(saved.session);roundId=saved.id;settings={sound:saved.settings.sound,ghost:saved.settings.ghost};paused=game.status==='playing';
      message=paused?'已恢复上次棋局，点击继续后才开始下落。':game.status==='ended'?'已恢复上次结束的棋局。':'已恢复待开始的棋局。';
    }
  }catch(_){warning+=(warning?' ':'')+'棋局存档损坏或不兼容，已安全开启新局。';}
  function text(key,value){const element=$(key);if(element&&element.textContent!==String(value))element.textContent=String(value);}
  const dialogOpen=()=>!!document.querySelector('dialog[open]');
  const running=()=>game.status==='playing'&&!paused&&!menuOpen&&!pageAway&&!document.hidden&&!dialogOpen();
  function clearInput(){held.clear();activeHorizontal.fill(null);repeatTimers.fill(150);pointer=null;}
  function stopLoop(){generation++;if(raf!==null)cancelAnimationFrame(raf);raf=null;lastFrame=null;clearInput();}
  function schedule(){if(raf===null&&running()){const token=generation;raf=requestAnimationFrame(stamp=>frame(stamp,token));}}
  function renderStorage(){text('saveStatus',[warning,saveFailed?'浏览器暂未允许保存，本局仍可继续。':'进度与成绩仅保存在当前浏览器。',audioUnavailable?'音频暂不可用。':''].filter(Boolean).join(' '));}
  function persist(){
    try{localStorage.setItem(KEY,JSON.stringify({version:1,id:roundId,paused,settings,session:S.serializeState(game)}));localStorage.setItem(STATS,JSON.stringify(stats));saveFailed=false;}
    catch(_){saveFailed=true;}renderStorage();
  }
  function ensureAudio(){
    if(!settings.sound)return;
    try{const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio){audioUnavailable=true;return;}
      if(!audio)audio=new Audio();if(audio.state==='suspended')audio.resume()?.catch(()=>{audioUnavailable=true;renderStorage();});
    }catch(_){audioUnavailable=true;}
  }
  function sound(kind){
    if(!settings.sound||!audio)return;
    const tone=kind==='clear'?[660,.14]:kind==='ended'?[165,.25]:kind==='rotate'?[400,.035]:[245,.045];
    try{const oscillator=audio.createOscillator(),gain=audio.createGain(),now=audio.currentTime;oscillator.type='triangle';oscillator.frequency.setValueAtTime(tone[0],now);gain.gain.setValueAtTime(.025,now);gain.gain.exponentialRampToValueAtTime(.0001,now+tone[1]);oscillator.connect(gain);gain.connect(audio.destination);oscillator.start(now);oscillator.stop(now+tone[1]);}catch(_){audioUnavailable=true;}
  }
  function record(){
    if(game.mode==='classic')stats.classic[game.startLevel]=Math.max(stats.classic[game.startLevel],game.games[0].score);
    if(game.status!=='ended'||stats.counted.includes(roundId))return;
    if(game.mode==='versus'&&game.opponent==='ai'){
      const bucket=stats.versus[game.difficulty];const key=game.winner===null?'draws':game.winner===0?'wins':'losses';bucket[key]=Math.min(1e9,bucket[key]+1);
    }
    stats.counted.push(roundId);stats.counted=stats.counted.slice(-64);
  }
  function draw(){for(let index=0;index<game.games.length;index++)renderers[index]?.draw(game.games[index],{ghost:settings.ghost,animation:!reducedMotion});}
  function renderKeyboard(){
    const local=game.mode==='versus'&&game.opponent==='local',signature=local?'local':'single';if(signature===keyboardMode)return;keyboardMode=signature;
    const rows=local?[
      ['A / D / S','P1 移动 / 软降'],['W / Q','P1 旋转'],['左 Shift / E','P1 硬降 / 暂存'],
      ['← / → / ↓','P2 移动 / 软降'],['↑ / 右 Ctrl','P2 旋转'],['Enter / 右 Shift','P2 硬降 / 暂存'],['P / Esc','双方暂停']
    ]:[['← / →','移动 · ↓ 软降'],['↑ / X','旋转 · Z 逆转'],['Space','硬降 · C / Shift 暂存'],['P / Esc','暂停 · R 新局']];
    $('keyboardHelp').replaceChildren();
    for(const [keys,label]of rows){const row=document.createElement('div'),span=document.createElement('span'),kbd=document.createElement('kbd'),b=document.createElement('b');kbd.textContent=keys;span.appendChild(kbd);b.textContent=label;row.append(span,b);$('keyboardHelp').appendChild(row);}
  }
  function render(){
    const versus=game.mode==='versus';$('playerPanel2').hidden=!versus;$('boardsArea').classList.toggle('is-versus',versus);document.body.classList.toggle('versus-mode',versus);
    $('readyCover').hidden=game.status!=='ready';$('pauseCover').hidden=game.status!=='playing'||!paused;
    text('modeBadge',versus?'双人攻防':'经典单人');text('elapsedValue',time(game.elapsedMs));text('gameMessage',message);
    for(let index=0;index<game.games.length;index++){
      const g=game.games[index],n=index+1;text('score'+n,g.score.toLocaleString('zh-CN'));text('lines'+n,g.lines);text('level'+n,g.level);
        const pending=game.pending[index].length,high=g.board.slice(E.HIDDEN,E.HIDDEN+6).some(row=>row.some(Boolean));
        text('incoming'+n,pending);$('incoming'+n).parentElement.classList.toggle('danger',pending>0);
        $('playerPanel'+n).classList.toggle('high-stack',high);
      text('holdKey'+n,index===1?(game.opponent==='local'?'右 Shift':'电脑'):versus&&game.opponent==='local'?'E':'C');
      $('hold'+n).setAttribute('aria-disabled',String(!g.canHold));
      text('playerName'+n,index===0?'P1 · 你':game.opponent==='ai'?'电脑 · '+names[game.difficulty]:'P2 · 玩家二');
        text('playerState'+n,g.status==='ended'?'■ 已到顶':game.status==='ready'?'准备就绪':paused?'Ⅱ 已暂停':high?'⚠ 高位危险 · 留出入场空间':pending?'⇣ 待收 '+pending+' 行 · 消行可抵消':versus?'已发送 '+game.sent[index]+' 行':'每消 10 行升一级');
      const signature=[g.hold,...g.next].join('|');
      if(signature!==previewKeys[index]){
        R.preview($('hold'+n),g.hold);$('next'+n).replaceChildren();
        for(const type of g.next){const slot=document.createElement('div');slot.className='next-piece';$('next'+n).appendChild(slot);R.preview(slot,type);}
        previewKeys[index]=signature;
      }
    }
    for(const button of document.querySelectorAll('[data-mode]'))button.setAttribute('aria-pressed',String(button.dataset.mode===game.mode));
    for(const button of document.querySelectorAll('[data-ai]'))button.setAttribute('aria-pressed',String(button.dataset.ai===game.difficulty));
    $('opponentSelect').value=game.opponent;$('startLevelSelect').value=String(game.startLevel);
    $('opponentGroup').hidden=!versus;$('aiGroup').hidden=!versus||game.opponent!=='ai';$('levelGroup').hidden=versus;
    $('soundToggle').checked=settings.sound;$('ghostToggle').checked=settings.ghost;
    text('pauseButton',paused?'▶ 继续':'Ⅱ 暂停');$('pauseButton').disabled=game.status!=='playing';$('pauseButton').setAttribute('aria-pressed',String(paused));
    for(const button of document.querySelectorAll('#controlPad [data-action]'))button.disabled=!running()||button.dataset.action==='hold'&&!game.games[0].canHold;
    if(versus){const bucket=stats.versus[game.difficulty];text('bestLabel',game.opponent==='ai'?'本档攻防胜场':'同屏双人');text('bestValue',game.opponent==='ai'?bucket.wins:'P1 / P2');text('recordScope',game.opponent==='ai'?'电脑 · '+names[game.difficulty]:'共用键盘，各自操控');text('battleRecord',game.opponent==='ai'?bucket.wins+' 胜 · '+bucket.losses+' 负 · '+bucket.draws+' 和':'同屏对局不计入人机战绩');}
    else{text('bestLabel','经典最高分');text('bestValue',stats.classic[game.startLevel].toLocaleString('zh-CN'));text('recordScope','经典 · 起始 '+game.startLevel+' 级');text('battleRecord','不同起始等级分别保存最高分');}
    text('aiDescription','进阶会结合暂存选择落点；高手兼顾下一块、待收垃圾与对手公开堆叠，在消行攻击和紧急求生间取舍。');
    $('battleRecord').parentElement.hidden=!versus;renderKeyboard();
    renderStorage();draw();
  }
  function showResult(){
    text('resultTitle',game.mode==='classic'?'本局结束':game.winner===null?'双方同时到顶，平局':game.winner===0?'P1 获胜':game.opponent==='ai'?'电脑获胜':'P2 获胜');
    text('resultDescription',game.mode==='classic'?'方块到达顶部。留出平整表面，再来一次。':'通过消行攻击、抵消垃圾行，撑得更久的一方获胜。');
    text('resultScore',game.games[0].score.toLocaleString('zh-CN'));text('resultLines',game.games[0].lines);text('resultTime',time(game.elapsedMs));
    if(!dialogOpen())$('resultDialog').showModal();
  }
  function commit(next){
    if(next===game)return false;
    const before=game;game=next;
    const locked=game.games.some((g,i)=>g.pieces!==before.games[i].pieces);
    if(game.games[0].pieces!==before.games[0].pieces){const cleared=game.games[0].lastEvent?.cleared||0;sound(cleared?'clear':'lock');if(cleared)message=cleared===4?'四行齐消！':cleared+' 行消除'+(game.mode==='versus'?' · 先抵消待接收垃圾，再发送攻击。':'。');}
    record();
    if(game.status==='ended'&&before.status!=='ended'){stopLoop();sound('ended');message=game.mode==='classic'?'本局已结束，最高分已保留。':game.opponent==='ai'?'人机攻防结束，战绩已保留。':'攻防结束，可以查看棋盘或重新开始。';showResult();}
    render();if(locked||game.status==='ended')persist();return true;
  }
  function act(index,action){if(!running())return false;const changed=commit(S.act(game,index,action));if(changed&&(action.type==='rotate'||action.type==='hold'))sound('rotate');return changed;}
  function begin(){if(game.status!=='ready')return;ensureAudio();game=S.start(game);paused=false;message=game.mode==='classic'?'保持平整，连续消行。':'双方使用相同的方块序列，垃圾在落锁时结算，消行可以先抵消。';render();persist();$('board1').focus();schedule();}
  function setPaused(value){if(game.status!=='playing')return;paused=!!value;stopLoop();message=paused?'已暂停，方块和用时停止。':'继续游戏。';render();persist();if(paused)$('resumeButton').focus();else{$('board1').focus();schedule();}}
  function rebuildRenderers(){for(const r of renderers)r?.dispose();renderers=[$('board1'),$('board2')].map(canvas=>R.create(canvas));previewKeys=[];}
  function newGame(options){record();stopLoop();for(const dialog of document.querySelectorAll('dialog'))if(dialog.open)dialog.close();game=S.create(options);roundId=id();paused=false;confirmAction=null;aiAfter=0;saveAfter=0;rebuildRenderers();message='新棋局已准备好，点击开始。';render();persist();$('startButton').focus();}
  function currentOptions(){return{mode:game.mode,opponent:game.opponent,difficulty:game.difficulty,startLevel:game.startLevel};}
  function requestNew(options=currentOptions()){
    if($('confirmDialog').open){render();return;}
    confirmAction=options;
    text('confirmDescription','当前进度会被替换，已取得的最高分和已结束的攻防战绩会保留。');
    stopLoop();$('confirmDialog').showModal();render();$('cancelConfirmButton').focus();
  }
  function repeatInputs(dt){
    for(let player=0;player<game.games.length;player++){
      const horizontal=[...held.values()].filter(v=>v.player===player&&v.type==='move').at(-1);
      if(horizontal){if(activeHorizontal[player]!==horizontal.code){activeHorizontal[player]=horizontal.code;repeatTimers[player]=150;}repeatTimers[player]-=dt;let n=0;while(repeatTimers[player]<=0&&n++<4&&running()){act(player,{type:'move',dx:horizontal.dx});repeatTimers[player]+=45;}}
      else activeHorizontal[player]=null;
      for(const soft of held.values())if(soft.player===player&&soft.type==='softDrop'){soft.remaining-=dt;let n=0;while(soft.remaining<=0&&n++<4&&running()){act(player,{type:'softDrop'});soft.remaining+=35;}}
    }
  }
  function frame(stamp,token){
    if(token!==generation)return;raf=null;if(!running()){lastFrame=null;return;}
    const dt=lastFrame===null?0:Math.min(50,Math.max(0,stamp-lastFrame));lastFrame=stamp;
    if(dt){repeatInputs(dt);if(running())commit(S.advance(game,dt));aiAfter+=dt;saveAfter+=dt;
      if(running()&&game.mode==='versus'&&game.opponent==='ai'&&aiAfter>=delays[game.difficulty]){
        aiAfter=0;const opponent=game.games[0];
        // Only displayed information reaches the planner. Future garbage hole
        // positions, the opponent's bag and random state remain private.
        const board=Array.from({length:E.HEIGHT},(_,y)=>y<E.HIDDEN?Array(E.WIDTH).fill(0):opponent.board[y].slice());
        const battle={pendingCount:game.pending[1].length,opponent:{board,combo:opponent.combo,backToBack:opponent.backToBack,pendingCount:game.pending[0].length}};
        const plan=A.plan(game.games[1],{difficulty:game.difficulty,battle});let next=game;
        for(const action of plan.actions||[]){next=S.act(next,1,action);if(next.status!=='playing')break;}commit(next);
      }
      if(saveAfter>=1000){saveAfter=0;persist();}
    }
    draw();schedule();
  }
  const simple={left:{type:'move',dx:-1},right:{type:'move',dx:1},cw:{type:'rotate',direction:1},ccw:{type:'rotate',direction:-1},soft:{type:'softDrop'},hard:{type:'hardDrop'},hold:{type:'hold'}};
  function binding(event){
    const code=event.code||({ArrowLeft:'ArrowLeft',ArrowRight:'ArrowRight',ArrowDown:'ArrowDown',ArrowUp:'ArrowUp',' ':'Space',Enter:'Enter'}[event.key])||('Key'+String(event.key).toUpperCase());
    let player=0,key;
    if(game.mode==='versus'&&game.opponent==='local'){
      key=({KeyA:'left',KeyD:'right',KeyS:'soft',KeyW:'cw',KeyQ:'ccw',ShiftLeft:'hard',KeyE:'hold'})[code];
      if(!key){player=1;key=({ArrowLeft:'left',ArrowRight:'right',ArrowDown:'soft',ArrowUp:'cw',ControlRight:'ccw',Enter:'hard',ShiftRight:'hold'})[code];}
    }else key=({ArrowLeft:'left',ArrowRight:'right',ArrowDown:'soft',ArrowUp:'cw',KeyX:'cw',KeyZ:'ccw',Space:'hard',KeyC:'hold',ShiftLeft:'hold',ShiftRight:'hold'})[code];
    return key?{player,action:simple[key],code}:null;
  }
  document.addEventListener('keydown',event=>{
    if(menuOpen||dialogOpen()||document.hidden||pageAway||event.altKey||event.metaKey)return;
    const form=event.target?.closest?.('summary,input,select,textarea,[contenteditable="true"]');if(form)return;
    const key=event.key.toLowerCase(),rightControl=event.code==='ControlRight'&&game.mode==='versus'&&game.opponent==='local';if(event.ctrlKey&&!rightControl)return;
    if((key==='p'||key==='escape')&&!event.repeat){event.preventDefault();setPaused(!paused);return;}
    if(event.target?.closest?.('button,a'))return;
    if(key==='r'&&!event.repeat){event.preventDefault();requestNew();return;}
    const hit=binding(event);if(!hit)return;event.preventDefault();if(event.repeat)return;
    if(game.status==='ready')begin();if(!running())return;ensureAudio();act(hit.player,hit.action);
    if(hit.action.type==='move'||hit.action.type==='softDrop')held.set(hit.code,{...hit.action,player:hit.player,code:hit.code,remaining:35});
  });
  document.addEventListener('keyup',event=>{held.delete(event.code||event.key);});
  $('startButton').addEventListener('click',begin);$('newGameButton').addEventListener('click',()=>requestNew());$('pauseButton').addEventListener('click',()=>setPaused(!paused));$('resumeButton').addEventListener('click',()=>setPaused(false));
  for(const button of document.querySelectorAll('[data-mode]'))button.addEventListener('click',()=>{if(button.dataset.mode!==game.mode)requestNew({...currentOptions(),mode:button.dataset.mode});});
  for(const button of document.querySelectorAll('[data-ai]'))button.addEventListener('click',()=>{if(button.dataset.ai!==game.difficulty)requestNew({...currentOptions(),difficulty:button.dataset.ai});});
  $('opponentSelect').addEventListener('change',()=>{const opponent=$('opponentSelect').value;if(opponent!==game.opponent)requestNew({...currentOptions(),opponent});});
  $('startLevelSelect').addEventListener('change',()=>{const startLevel=Number($('startLevelSelect').value);if(startLevel!==game.startLevel)requestNew({...currentOptions(),startLevel});});
  $('soundToggle').addEventListener('change',()=>{settings.sound=$('soundToggle').checked;if(settings.sound)ensureAudio();render();persist();});$('ghostToggle').addEventListener('change',()=>{settings.ghost=$('ghostToggle').checked;render();persist();});
  $('confirmActionButton').addEventListener('click',()=>{const action=confirmAction;confirmAction=null;if(action&&$('confirmDialog').open)newGame(action);});$('cancelConfirmButton').addEventListener('click',()=>{confirmAction=null;$('confirmDialog').close();render();schedule();});
  $('rulesButton').addEventListener('click',()=>{stopLoop();$('rulesDialog').showModal();render();});
  for(const button of document.querySelectorAll('[data-close]'))button.addEventListener('click',()=>$(button.dataset.close)?.close());
  for(const dialog of document.querySelectorAll('dialog')){
    dialog.addEventListener('cancel',()=>{if(dialog.id==='confirmDialog')confirmAction=null;});
    dialog.addEventListener('close',()=>{if(dialog.open)return;if(dialog.id==='confirmDialog')confirmAction=null;render();schedule();});
  }
  $('resultNewButton').addEventListener('click',()=>newGame(currentOptions()));$('resultCloseButton').addEventListener('click',()=>$('resultDialog').close());
  for(const button of document.querySelectorAll('#controlPad [data-action]')){
    button.addEventListener('pointerdown',event=>{if(event.button!==0||!running())return;event.preventDefault();ensureAudio();const action=simple[button.dataset.action];if(!action)return;act(0,action);pointer=event.pointerId;button.setPointerCapture?.(event.pointerId);if(action.type==='move'||action.type==='softDrop')held.set('pointer',{...action,player:0,code:'pointer',remaining:35});});
    button.addEventListener('click',event=>{if(event.detail===0&&running()){ensureAudio();act(0,simple[button.dataset.action]);}});
    for(const name of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(name,()=>{held.delete('pointer');pointer=null;});
  }
  document.addEventListener('pointerup',()=>{held.delete('pointer');pointer=null;});
  for(const canvas of [$('board1'),$('board2')])canvas.addEventListener('pointerdown',()=>{if(game.status==='ready')begin();canvas.focus();});
  document.addEventListener('collection-menu-change',event=>{menuOpen=!!event.detail?.open;stopLoop();render();persist();schedule();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&game.status==='playing')paused=true;stopLoop();render();persist();schedule();});
  window.addEventListener('blur',()=>{if(game.status==='playing'){paused=true;stopLoop();render();persist();}});
  window.addEventListener('pagehide',()=>{pageAway=true;stopLoop();persist();});window.addEventListener('pageshow',()=>{pageAway=false;render();schedule();});
  window.addEventListener('resize',draw);media?.addEventListener?.('change',event=>{reducedMotion=event.matches;draw();});
  rebuildRenderers();record();render();if(game.status==='ended')showResult();persist();
})();
