(function () {
  'use strict';
  const E = window.MinesweeperEngine, Solver = window.MinesweeperSolver, $ = id => document.getElementById(id);
  const PRESETS = { easy:{rows:9,cols:9,mines:10}, medium:{rows:16,cols:16,mines:40}, hard:{rows:16,cols:30,mines:99} };
  const LABELS = {easy:'简单',medium:'中等',hard:'困难',custom:'自定义'};
  const KEY='ai-collection.minesweeper.game.v1', STATS_KEY='ai-collection.minesweeper.stats.v1';
  const defaults = () => ({difficulty:'easy',custom:{rows:16,cols:16,mines:40},clickMode:'reveal',cellSize:0,generationMode:'normal'});
  let settings=defaults(), state=E.createGame(PRESETS.easy), meta={id:makeId(),difficulty:'easy',elapsed:0,paused:false,assisted:false};
  let stats={wins:0,losses:0,best:{easy:null,medium:null,hard:null},recorded:[]};
  let message='先选一格，开始探路。首格及周围不会有雷。', hint=null, focused=0, collectionMenuOpen=false, saveAvailable=true, confirmConfig=null;
  let lastTick=performance.now(), clockActive=false, touch=null, chordPress=null, suppressClick=null, ticks=0;
  const cellButtons=[];
  const compute=window.CollectionTasks.create({workerUrl:'js/compute-worker.js',timeoutMs:3500,fallback:payload=>window.MinesweeperGeneration.run(payload,{maxTimeMs:250,maxAttempts:3})});
  let taskVersion=0,generating=false,activeTask=null,replacing=false;
  function cancelCompute(){taskVersion++;compute.cancel();if(generating)message='无猜验证已取消，点击首格可以重新验证。';generating=false;activeTask=null;}
  function makeId(){return Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);}
  function timeText(ms){const sec=Math.floor(ms/1000);return Math.floor(sec/60).toString().padStart(2,'0')+':'+(sec%60).toString().padStart(2,'0');}
  function validConfig(c){return !!c&&Number.isInteger(c.rows)&&c.rows>=8&&c.rows<=24&&Number.isInteger(c.cols)&&c.cols>=8&&c.cols<=30&&Number.isInteger(c.mines)&&c.mines>=1&&c.mines<=Math.min(c.rows*c.cols-9,Math.floor(c.rows*c.cols*35/100));}
  function syncCustomInputs(c){for(const [key,id]of [['rows','customRows'],['cols','customCols'],['mines','customMines']])$(id).value=String(c[key]);$('customMines').setAttribute('max',Math.min(c.rows*c.cols-9,Math.floor(c.rows*c.cols*35/100)));}
  function normalizedSettings(s){return s&&Object.hasOwn(LABELS,s.difficulty)&&validConfig(s.custom)&&['reveal','flag'].includes(s.clickMode)&&[0,28,36,44].includes(s.cellSize)&&(s.generationMode===undefined||['normal','noguess'].includes(s.generationMode))?{difficulty:s.difficulty,custom:{rows:s.custom.rows,cols:s.custom.cols,mines:s.custom.mines},clickMode:s.clickMode,cellSize:s.cellSize,generationMode:s.generationMode||'normal'}:null;}
  function hasDialog(){return !!document.querySelector('dialog[open]');}
  function available(){return !generating&&!meta.paused&&!document.hidden&&!collectionMenuOpen&&!hasDialog()&&['ready','playing'].includes(state.status);}
  function running(){return state.status==='playing'&&available();}
  function settleClock(){const now=performance.now();if(clockActive)meta.elapsed+=Math.max(0,now-lastTick);lastTick=now;clockActive=running();}
  function syncClock(){lastTick=performance.now();clockActive=running();}
  function save(){try{localStorage.setItem(KEY,JSON.stringify({version:1,state,meta,settings}));localStorage.setItem(STATS_KEY,JSON.stringify(stats));saveAvailable=true;}catch(_){saveAvailable=false;}$('saveStatus').textContent=saveAvailable?'进度自动保存，仅存当前浏览器。':'浏览器未允许保存，本局仍可继续。';}
  function restore(){
    try{const raw=localStorage.getItem(STATS_KEY);if(raw){const s=JSON.parse(raw);if(!s||!['wins','losses'].every(k=>Number.isSafeInteger(s[k])&&s[k]>=0)||!s.best||!['easy','medium','hard'].every(k=>s.best[k]===null||Number.isFinite(s.best[k])&&s.best[k]>=0&&s.best[k]<1e12)||!Array.isArray(s.recorded))throw Error('stats');stats={wins:s.wins,losses:s.losses,best:{easy:s.best.easy,medium:s.best.medium,hard:s.best.hard},recorded:s.recorded.filter(v=>typeof v==='string').slice(-200)};}}catch(_){message='本机战绩记录无法读取，已重置；仍可继续游玩。';}
    try{const raw=localStorage.getItem(KEY);if(!raw)return;if(raw.length>1000000)throw Error('large');const saved=JSON.parse(raw),m=saved.meta,s=normalizedSettings(saved.settings);if(saved.version!==1||!E.validateState(saved.state)||!s||!m||typeof m.id!=='string'||m.id.length>100||!Object.hasOwn(LABELS,m.difficulty)||!Number.isFinite(m.elapsed)||m.elapsed<0||m.elapsed>=1e12||typeof m.paused!=='boolean'||typeof m.assisted!=='boolean')throw Error('invalid');
      if(m.difficulty!=='custom'){const p=PRESETS[m.difficulty];if(saved.state.rows!==p.rows||saved.state.cols!==p.cols||saved.state.mineCount!==p.mines)throw Error('preset');}
      state=saved.state;settings={...s,difficulty:m.difficulty};meta={id:m.id,difficulty:m.difficulty,elapsed:m.elapsed,paused:state.status==='playing'&&m.paused,assisted:m.assisted,generationMode:m.difficulty!=='custom'&&m.generationMode==='noguess'?'noguess':'normal',generationStatus:'normal'};meta.generationStatus=meta.generationMode==='noguess'?(state.status==='ready'?'pending':m.generationStatus==='fallback'?'fallback':'unverified'):'normal';settings.generationMode=meta.generationMode;message=state.status==='playing'?'已恢复上次进度，继续寻找线索吧。':state.status==='ready'?'已恢复准备中的棋盘。首格及周围不会有雷。':'已恢复上一局结束的棋盘。';
    }catch(_){state=E.createGame(PRESETS.easy);settings=defaults();meta={id:makeId(),difficulty:'easy',elapsed:0,paused:false,assisted:false};message='存档不兼容或完整性检查未通过，已开启新局。';}
  }
  function clearChord(suppress=false){
    if(!chordPress)return;
    for(const index of [chordPress.index,...chordPress.neighbors])if(cellButtons[index])cellButtons[index].className=cellButtons[index].className.replace(/\s+chord-(?:preview|source)/g,'');
    if(suppress)suppressClick={index:chordPress.index,until:performance.now()+1000};chordPress=null;
  }
  function clearTouch(suppress=false){clearChord(suppress);if(!touch)return;if(touch.timer!==null)clearTimeout(touch.timer);if(suppress)suppressClick={index:touch.index,until:performance.now()+1000};touch=null;}
  function pointerDown(event,index){
    if(available()&&state.revealed[index]&&state.counts[index]>0&&(event.button===0||event.button===undefined)){
      clearTouch(true);chordPress={index,id:event.pointerId,x:event.clientX,y:event.clientY,neighbors:E.neighbors(state.rows,state.cols,index).filter(i=>!state.revealed[i]&&!state.flags[i])};
      cellButtons[index].className+=' chord-source';for(const i of chordPress.neighbors)cellButtons[i].className+=' chord-preview';return;
    }
    if(!['touch','pen'].includes(event.pointerType)||!available())return;
    clearTouch(true);touch={index,id:event.pointerId,x:event.clientX,y:event.clientY,moved:false,held:false,timer:null};
    const current=touch;current.timer=setTimeout(()=>{if(touch!==current||current.moved)return;current.timer=null;current.held=true;suppressClick={index,until:performance.now()+1200};act(index,state.revealed[index]?'reveal':'flag');},550);
  }
  function pointerMove(event){
    if(chordPress&&event.pointerId===chordPress.id&&Math.hypot(event.clientX-chordPress.x,event.clientY-chordPress.y)>10)clearChord(true);
    if(!touch||event.pointerId!==touch.id)return;if(Math.hypot(event.clientX-touch.x,event.clientY-touch.y)>10){touch.moved=true;if(touch.timer!==null)clearTimeout(touch.timer);touch.timer=null;suppressClick={index:touch.index,until:performance.now()+1000};}
  }
  function pointerEnd(event,cancelled){
    if(chordPress&&event.pointerId===chordPress.id){
      const index=chordPress.index,moved=Number.isFinite(event.clientX)&&Math.hypot(event.clientX-chordPress.x,event.clientY-chordPress.y)>10;
      clearChord(true);if(!cancelled&&!moved)act(index,'reveal');return;
    }
    if(!touch||event.pointerId!==touch.id)return;const suppress=cancelled||touch.moved||touch.held;clearTouch(suppress);
  }
  function boardClick(index){if(suppressClick&&suppressClick.index===index&&performance.now()<suppressClick.until){suppressClick=null;return;}act(index,state.revealed[index]?'reveal':settings.clickMode);}
  function contextFlag(event,index){
    event.preventDefault();
    if(chordPress&&chordPress.index===index)return;
    if(touch&&touch.index===index){const shouldAct=!touch.held&&!touch.moved;clearTouch(true);if(shouldAct)act(index,state.revealed[index]?'reveal':'flag');return;}
    clearTouch(true);if(suppressClick&&suppressClick.index===index&&performance.now()<suppressClick.until)return;act(index,'flag');
  }
  function effectiveCellSize(){
    if(settings.cellSize===0){
      const narrow=window.matchMedia&&window.matchMedia('(max-width:760px)').matches;
      const height=Number.isFinite(window.innerHeight)?window.innerHeight:768;
      const vertical=Math.floor((height-64-182)/state.rows);
      const width=Number.isFinite(window.innerWidth)?window.innerWidth:1366;
      return narrow?Math.max(28,Math.min(48,Math.floor((width-64)/Math.min(state.cols,9)))):Math.max(28,Math.min(48,vertical));
    }
    return settings.cellSize===36&&state.cols<=9&&window.matchMedia&&window.matchMedia('(max-width:380px)').matches?32:settings.cellSize;
  }
  function makeBoard(){
    clearTouch();cellButtons.length=0;$('mineBoard').textContent='';
    $('mineBoard').setAttribute('aria-rowcount',state.rows);$('mineBoard').setAttribute('aria-colcount',state.cols);
    for(let r=0;r<state.rows;r++){const row=document.createElement('div');row.className='mine-row';row.setAttribute('role','row');row.setAttribute('aria-rowindex',r+1);
      for(let c=0;c<state.cols;c++){const i=r*state.cols+c,b=document.createElement('button');b.type='button';b.className='mine-cell';b.dataset.index=String(i);b.setAttribute('role','gridcell');b.setAttribute('aria-colindex',c+1);
        b.addEventListener('click',()=>boardClick(i));b.addEventListener('contextmenu',event=>contextFlag(event,i));
        b.addEventListener('pointerdown',event=>pointerDown(event,i));b.addEventListener('pointermove',pointerMove);b.addEventListener('pointerup',event=>pointerEnd(event,false));b.addEventListener('pointercancel',event=>pointerEnd(event,true));b.addEventListener('focus',()=>{focused=i;});
        b.addEventListener('pointerleave',event=>{if(chordPress&&chordPress.index===i&&chordPress.id===event.pointerId)clearChord(true);});
        cellButtons.push(b);row.appendChild(b);
      }$('mineBoard').appendChild(row);
    }
  }
  function renderCounters(){const remaining=state.status==='won'?0:state.mineCount-E.countFlags(state),seconds=Math.floor(meta.elapsed/1000);$('mineCounter').textContent=remaining<0?'-'+String(-remaining).padStart(2,'0'):String(remaining).padStart(3,'0');$('mineCounter').setAttribute('aria-label','剩余标旗数 '+remaining);$('timerCounter').textContent=String(seconds).padStart(3,'0');$('timerCounter').setAttribute('aria-label','用时 '+seconds+' 秒');}
  function renderBoard(){
    const terminal=state.status==='won'||state.status==='lost';
    $('mineFrame').style.setProperty('--cell',effectiveCellSize()+'px');
    $('mineBoard').setAttribute('aria-label',state.rows+' 行 '+state.cols+' 列扫雷棋盘，'+state.mineCount+' 颗雷');$('mineBoard').setAttribute('aria-hidden',String(meta.paused));
    for(let i=0;i<cellButtons.length;i++){
      const b=cellButtons[i],revealed=state.revealed[i],flagged=state.flags[i],prefix=(Math.floor(i/state.cols)+1)+' 行 '+(i%state.cols+1)+' 列，';let content='',label=flagged?'已插旗，未翻开':'未翻开',classes='mine-cell';
      // Only ended boards may expose hidden mine locations. Covered live cells have identical DOM.
      if(revealed){classes+=' revealed';if(state.board&&state.board[i]){content='✹';classes+=' mine';label='地雷';}else{const count=state.counts[i];content=count?String(count):'';classes+=' n'+count;label=count?'已翻开，周围 '+count+' 颗雷':'已翻开，空白';}}
      if(terminal&&state.board[i]){content=state.status==='won'||flagged?'⚑':'✹';classes+=flagged||state.status==='won'?' flagged':' revealed mine';label=state.status==='won'||flagged?'地雷，已标记':'地雷';}
      else if(flagged&&!revealed){content=terminal?'×':'⚑';classes+=terminal?' wrong-flag':' flagged';if(terminal)label='错误标旗，此处没有雷';}
      if(state.status==='lost'&&state.exploded===i)classes+=' exploded';
      if(!terminal&&revealed&&!b.className.split(/\s+/).includes('revealed'))classes+=' just-revealed';
      if(hint&&hint.sources?.includes(i))classes+=' hint-source';if(hint&&hint.constraints?.includes(i))classes+=' hint-constraint';if(hint&&hint.index===i)classes+=' hint-target';b.className=classes;b.textContent=content;b.setAttribute('aria-label',prefix+label+(hint&&hint.index===i?'，提示位置':hint&&hint.sources?.includes(i)?'，推理数字依据':hint&&hint.constraints?.includes(i)?'，涉及的未知格':''));b.tabIndex=i===focused?0:-1;b.disabled=meta.paused||generating;
    }
    $('boardSpec').textContent=state.rows+' × '+state.cols+' · '+state.mineCount+' 颗雷';
    const safeOpen=state.status==='lost'?state.revealed.reduce((sum,open,i)=>sum+Number(open&&!state.board[i]),0):E.countRevealed(state);
    $('boardProgress').textContent='已翻开 '+safeOpen+' / '+(state.rows*state.cols-state.mineCount);
    $('smileButton').textContent=state.status==='won'?'☻':state.status==='lost'?'☹':'☺';$('smileButton').dataset.face=state.status==='won'?'won':state.status==='lost'?'lost':'ready';
    $('pauseCover').hidden=!meta.paused;$('pauseButton').disabled=state.status!=='playing';$('pauseButton').textContent=meta.paused?'▷ 继续':'Ⅱ 暂停';$('pauseButton').setAttribute('aria-pressed',String(meta.paused));
    $('hintButton').disabled=!available()||state.status!=='playing';$('assistanceBadge').hidden=!meta.assisted;
  }
  const customInput = () => ({ rows:Number($('customRows').value), cols:Number($('customCols').value), mines:Number($('customMines').value) });
  function renderSettings(){
    for(const b of document.querySelectorAll('[data-generation-mode]')){b.setAttribute('aria-pressed',String(b.dataset.generationMode===(meta.generationMode||'normal')));b.disabled=meta.difficulty==='custom'&&b.dataset.generationMode==='noguess';}
    $('generationStatus').textContent=generating?'正在限时生成并用公开逻辑验算…':meta.generationStatus==='verified'?'无猜 · 已从首格验证整盘可解':meta.generationStatus==='fallback'?'普通棋盘 · 本次未通过无猜验证':meta.generationStatus==='unverified'?'无猜资格重新验证中，暂不作保证':meta.generationMode==='noguess'?'无猜候选 · 首次翻开时验证':'普通随机 · 首格安全，不保证无猜';
    for(const b of document.querySelectorAll('[data-difficulty]'))b.setAttribute('aria-pressed',String(b.dataset.difficulty===settings.difficulty));
    for(const b of document.querySelectorAll('[data-click-mode]'))b.setAttribute('aria-pressed',String(b.dataset.clickMode===settings.clickMode));
    for(const b of document.querySelectorAll('[data-cell-size]'))b.setAttribute('aria-pressed',String(Number(b.dataset.cellSize)===settings.cellSize));
    $('customSettings').hidden=settings.difficulty!=='custom';$('cellSizeLabel').textContent=effectiveCellSize()+' px'+(settings.cellSize===0?' · 自动':effectiveCellSize()!==settings.cellSize?' · 窄屏适配':'');
    const draft = customInput();
    const customChanged = settings.difficulty === 'custom' && validConfig(draft) && (draft.rows !== state.rows || draft.cols !== state.cols || draft.mines !== state.mineCount);
    $('pendingSettings').textContent=LABELS[meta.difficulty]+' · '+state.rows+' × '+state.cols+' · '+state.mineCount+' 颗雷。'+(customChanged?'参数已修改，点击“应用自定义”切换棋盘。':'切换难度需确认。');
  }
  function renderStats(){
    for(const [key,id]of [['easy','bestEasy'],['medium','bestMedium'],['hard','bestHard']])$(id).textContent=stats.best[key]===null?'—':timeText(stats.best[key]);
    const custom=meta.difficulty==='custom',noGuess=meta.generationMode==='noguess',eligible=!custom&&!noGuess,best=eligible?stats.best[meta.difficulty]:null;
    $('currentBestContext').textContent=LABELS[meta.difficulty]+' · '+(custom||!noGuess?'普通随机':meta.generationStatus==='fallback'?'尝试无猜（已回退）':'尝试无猜');
    $('currentBestTime').textContent=best===null?'—':timeText(best);
    $('bestRecordPanel').className='fastest-card'+(eligible?'':' ineligible');
    $('currentBestNote').textContent=custom?'自定义棋盘不计标准最快纪录。':noGuess?(meta.generationStatus==='fallback'?'本局无猜验证未通过，仍不计普通随机纪录。':'尝试无猜的对局不计普通随机纪录。'):meta.assisted?'本局已使用提示，不刷新独立完成纪录。':best===null?'独立完成一局，留下你的首个纪录。':'无提示独立完成 · 仅保存在当前浏览器';
    $('winsCount').textContent=String(stats.wins);$('lossesCount').textContent=String(stats.losses);const total=stats.wins+stats.losses;$('winRate').textContent=total?Math.round(stats.wins/total*100)+'%':'—';
  }
  function render(){renderBoard();renderCounters();renderSettings();renderStats();$('gameMessage').textContent=message;$('hintPanel').hidden=!hint;if(hint){$('hintTitle').textContent='第 '+(Math.floor(hint.index/state.cols)+1)+' 行，第 '+(hint.index%state.cols+1)+' 列';$('hintExplanation').textContent=hint.explanation;$('applyHintButton').textContent=hint.action==='reveal'?'翻开此格':hint.action==='unflag'?'撤除此旗':'标记此格';}}
  function act(index,action){
    if(!available()||!Number.isInteger(index)||index<0||index>=cellButtons.length)return;clearTouch();settleClock();focused=index;
    if(action!=='flag'&&state.status==='ready'&&!state.flags[index]&&meta.generationMode==='noguess'){generateAt(index);return;}
    const before=state,next=action==='flag'?E.toggleFlag(state,index):state.revealed[index]?E.chord(state,index):E.reveal(state,index);
    if(next===before){if(action!=='flag'&&state.flags[index]&&!state.revealed[index]){message='此格已插旗，右键或长按可撤旗。';render();}syncClock();return;}state=next;hint=null;
    message=action==='flag'?(state.flags[index]?'已插旗。标旗只代表你的判断。':'已撤旗。'):state.status==='playing'?'继续观察周围数字，谨慎展开。':'';
    syncClock();if(['won','lost'].includes(state.status))finish(true);else{render();save();}
  }
  function setPaused(value){if(state.status!=='playing')return;settleClock();cancelCompute();clearTouch(true);meta.paused=value;hint=null;message=value?'已暂停，用时不会增加。':'已继续本局。';syncClock();render();save();if(value)$('resumeButton').focus();else{cellButtons[focused].focus();verifyRestored();}}
  function openDialog(id){settleClock();cancelCompute();clearTouch(true);$(id).showModal();syncClock();render();}
  function discardConfirmation() {
    if (!confirmConfig) return;
    confirmConfig = null;
    syncCustomInputs(settings.custom);
    $('customError').hidden = true;
  }
  function closeDialog(id){if(id==='confirmDialog')discardConfirmation();$(id).close();syncClock();render();verifyRestored();}
  function readCustom(){
    const c=customInput(), { rows, cols }=c;
    const max=Number.isInteger(rows)&&Number.isInteger(cols)?Math.min(rows*cols-9,Math.floor(rows*cols*35/100)):1;$('customMines').setAttribute('max',Math.max(1,max));
    if(!validConfig(c)){$('customError').hidden=false;$('customError').textContent='请输入整数：行数 8–24、列数 8–30，雷数 1–'+Math.max(1,max)+'。';return null;}
    $('customError').hidden=true;return c;
  }
  function requestNew(same=false){
    const config = same ? {rows:state.rows, cols:state.cols, mines:state.mineCount}
      : settings.difficulty === 'custom' ? readCustom() : PRESETS[settings.difficulty];
    if (config) requestConfig({...config, difficulty:meta.difficulty, generationMode:meta.generationMode||'normal'});
  }
  function selectDifficulty(difficulty){
    if(difficulty===meta.difficulty)return;
    const config=difficulty==='custom'?settings.custom:PRESETS[difficulty];
    if(config){$('customError').hidden=true;requestConfig({...config,difficulty,generationMode:difficulty==='custom'?'normal':settings.generationMode});}
  }
  function requestConfig(config){
    if($('confirmDialog').open)return;
    confirmConfig=config;
    $('confirmDescription').textContent='当前进度会被替换。下一局：'+LABELS[config.difficulty]+(config.generationMode==='noguess'?'（尝试无猜）':'')+'，'+config.rows+' × '+config.cols+'，'+config.mines+' 颗雷。本机纪录会保留。';openDialog('confirmDialog');$('cancelConfirmButton').focus();
  }
  function startGame(config){
    settleClock();cancelCompute();replacing=true;clearTouch();for(const d of document.querySelectorAll('dialog'))if(d.open)d.close();state=E.createGame({rows:config.rows,cols:config.cols,mines:config.mines});settings.difficulty=config.difficulty;settings.generationMode=config.difficulty!=='custom'&&config.generationMode==='noguess'?'noguess':'normal';if(config.difficulty==='custom'){settings.custom={rows:config.rows,cols:config.cols,mines:config.mines};syncCustomInputs(config);}$('customError').hidden=true;meta={id:makeId(),difficulty:config.difficulty,elapsed:0,paused:false,assisted:false,generationMode:settings.generationMode,generationStatus:settings.generationMode==='noguess'?'pending':'normal'};focused=0;hint=null;suppressClick=null;confirmConfig=null;replacing=false;message='新局已准备好。首格及周围不会有雷。';makeBoard();syncClock();render();save();
  }
  function selectGeneration(mode){
    if(!['normal','noguess'].includes(mode)||mode===(meta.generationMode||'normal')||meta.difficulty==='custom'&&mode==='noguess')return;
    requestConfig({rows:state.rows,cols:state.cols,mines:state.mineCount,difficulty:meta.difficulty,generationMode:mode});
  }
  function generateAt(index){
    const original=state,id=meta.id,version=++taskVersion;generating=true;activeTask='generate';hint=null;message='正在生成候选棋盘并限时验算；只有完整推理到终局才会标记无猜。';syncClock();render();
    compute.run({type:'generate',options:{rows:state.rows,cols:state.cols,mines:state.mineCount,seed:state.seed,firstIndex:index}}).then(({value,source})=>{
      if(version!==taskVersion||meta.id!==id||state!==original||document.hidden||collectionMenuOpen||hasDialog())return;
      if(!value||!E.validateState(value.state)||value.state.firstIndex!==index||value.state.rows!==original.rows||value.state.cols!==original.cols||value.state.mineCount!==original.mineCount)throw Error('invalid generation');
      const ready=E.createGame({rows:original.rows,cols:original.cols,mines:original.mineCount,seed:value.state.seed});
      state=E.reveal({...ready,flags:original.flags.slice()},index);generating=false;activeTask=null;meta.generationStatus=value.verified===true?'verified':'fallback';
      message=value.verified===true?`整盘已由公开数字逻辑验证可解（第 ${value.attempts} 个候选）。玩家仍需自行推理，错误标旗不作保证。${source==='fallback'?'本机使用短时兼容计算。':''}`:'本次限时验证未通过，已明确回退为普通随机棋盘；不保证无猜。';
      syncClock();if(['won','lost'].includes(state.status))finish(true);else{render();save();}
    }).catch(error=>{
      if(version!==taskVersion||meta.id!==id||window.CollectionTasks.isAbortError(error))return;
      generating=false;activeTask=null;state=E.reveal(original,index);meta.generationStatus='fallback';message='无猜计算不可用或超时，已回退普通随机棋盘；不保证无猜。';syncClock();if(['won','lost'].includes(state.status))finish(true);else{render();save();}
    });
  }
  function verifyRestored(){
    if(replacing||meta.generationStatus!=='unverified'||activeTask||meta.paused||document.hidden||collectionMenuOpen||hasDialog()||state.status==='ready')return;
    const id=meta.id,version=++taskVersion;activeTask='verify';
    compute.run({type:'verify',state}).then(({value})=>{
      if(version!==taskVersion||meta.id!==id)return;
      activeTask=null;meta.generationStatus=value?.verified===true?'verified':'fallback';message=value?.verified===true?'已重新推理验证存档的初始棋盘，无猜标记有效。':'存档未通过完整无猜复验，本局按普通棋盘继续；不保证无猜。';render();save();
    }).catch(error=>{
      if(version!==taskVersion||meta.id!==id||window.CollectionTasks.isAbortError(error))return;
      activeTask=null;meta.generationStatus='fallback';message='存档无猜复验超时或不可用，本局按普通棋盘继续。';render();save();
    });
  }
  function showHint(){
    if(!available()||state.status!=='playing')return;if(hint)return;
    const found=Solver.getHint(E.getPublicState(state),{deadline:Date.now()+80});
    if(!found||!Number.isInteger(found.index)||found.index<0||found.index>=cellButtons.length||!['reveal','flag','unflag'].includes(found.action)){message='目前没有找到可确认的基础线索。可以检查标旗、比较相邻数字，或换个区域继续观察；这不代表一定需要猜测。';render();return;}
    hint=found;meta.assisted=true;focused=hint.index;message='金色为数字依据，蓝色虚线为涉及的未知格，青色为建议落点。标旗不会被直接当作证明。';render();save();cellButtons[hint.index].scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function applyHint(){if(!hint||!available())return;const h=hint;if(h.action==='unflag'&&!state.flags[h.index]||h.action==='flag'&&state.flags[h.index]){hint=null;render();return;}act(h.index,h.action==='reveal'?'reveal':'flag');}
  function finish(show){
    settleClock();meta.paused=false;hint=null;let newBest=false;
    if(!stats.recorded.includes(meta.id)){if(state.status==='won'){stats.wins++;if(!meta.assisted&&meta.generationMode!=='noguess'&&meta.difficulty!=='custom'&&(stats.best[meta.difficulty]===null||meta.elapsed<stats.best[meta.difficulty])){stats.best[meta.difficulty]=meta.elapsed;newBest=true;}}else stats.losses++;stats.recorded.push(meta.id);stats.recorded=stats.recorded.slice(-200);}
    message=state.status==='won'?'所有安全格已翻开，成功扫雷！':'踩到雷了。棋盘已展开，可回看数字与错旗。';syncClock();render();save();
    if(show){$('resultMark').textContent=state.status==='won'?'胜':'负';$('resultTitle').textContent=state.status==='won'?'成功扫雷':'这次，差一点';$('resultDescription').textContent=state.status==='won'?'每个安全的落点，都来自耐心的观察。':'回看数字与标旗，让下一局多一分把握。';$('resultTime').textContent=timeText(meta.elapsed);$('resultMoves').textContent=String(state.moves);const bv=E.threeBV(state);$('resultBV').textContent=bv===null?'—':String(bv);$('resultBest').textContent=meta.assisted?'本局使用过提示，不参与独立最佳用时。':meta.difficulty==='custom'?'自定义棋盘计入胜负，不参与标准最佳用时。':meta.generationMode==='noguess'?'尝试无猜的对局计入胜负，不混入普通随机盘的最佳用时。':newBest?'新的本机最佳用时！':'最佳用时仅保存在当前浏览器。';openDialog('resultDialog');}
  }
  restore();makeBoard();syncCustomInputs(settings.custom);syncClock();if(['won','lost'].includes(state.status))finish(false);else{render();save();}verifyRestored();
  $('newGameButton').addEventListener('click',()=>requestNew());$('smileButton').addEventListener('click',()=>requestNew(true));$('hintButton').addEventListener('click',showHint);$('applyHintButton').addEventListener('click',applyHint);$('dismissHintButton').addEventListener('click',()=>{hint=null;render();});$('pauseButton').addEventListener('click',()=>setPaused(!meta.paused));$('resumeButton').addEventListener('click',()=>setPaused(false));$('rulesButton').addEventListener('click',()=>openDialog('rulesDialog'));
  $('confirmNewButton').addEventListener('click',()=>{const config=confirmConfig;if(config&&$('confirmDialog').open)startGame(config);});$('resultNewButton').addEventListener('click',()=>startGame({rows:state.rows,cols:state.cols,mines:state.mineCount,difficulty:meta.difficulty,generationMode:meta.generationMode}));
  for(const b of document.querySelectorAll('[data-generation-mode]'))b.addEventListener('click',()=>selectGeneration(b.dataset.generationMode));
  for(const b of document.querySelectorAll('[data-difficulty]'))b.addEventListener('click',()=>selectDifficulty(b.dataset.difficulty));
  $('applyCustomButton').addEventListener('click',()=>{
    const config = readCustom();
    if (config && (config.rows !== state.rows || config.cols !== state.cols || config.mines !== state.mineCount)) requestConfig({...config,difficulty:'custom',generationMode:'normal'});
  });
  for(const b of document.querySelectorAll('[data-click-mode]'))b.addEventListener('click',()=>{settings.clickMode=b.dataset.clickMode;renderSettings();save();});
  for(const b of document.querySelectorAll('[data-cell-size]'))b.addEventListener('click',()=>{settings.cellSize=Number(b.dataset.cellSize);renderBoard();renderSettings();save();});
  for(const id of ['customRows','customCols','customMines'])$(id).addEventListener('input',()=>{readCustom();renderSettings();});
  for(const b of document.querySelectorAll('[data-close]'))b.addEventListener('click',()=>closeDialog(b.dataset.close));
  $('confirmDialog').addEventListener('cancel',event=>{event.preventDefault();closeDialog('confirmDialog');});
  for(const d of document.querySelectorAll('dialog'))d.addEventListener('close',()=>{if(d.open)return;if(d.getAttribute('id')==='confirmDialog')discardConfirmation();syncClock();render();verifyRestored();});
  $('boardScroll').addEventListener('scroll',()=>{clearChord(true);if(touch){touch.moved=true;if(touch.timer!==null)clearTimeout(touch.timer);touch.timer=null;suppressClick={index:touch.index,until:performance.now()+1000};}});
  document.addEventListener('pointermove',pointerMove);
  document.addEventListener('pointerup',event=>pointerEnd(event,false));
  document.addEventListener('pointercancel',event=>pointerEnd(event,true));
  window.addEventListener('resize',()=>{clearTouch(true);renderBoard();renderSettings();});
  window.addEventListener('blur',()=>clearTouch(true));
  document.addEventListener('keydown',event=>{
    if(event.ctrlKey||event.metaKey||event.altKey)return;
    const cell=event.target.closest&&event.target.closest('.mine-cell');if(!cell||hasDialog()||collectionMenuOpen||document.hidden||meta.paused)return;
    const key=event.key.toLowerCase(),index=Number(cell.dataset.index);let row=Math.floor(index/state.cols),col=index%state.cols;
    if(key.startsWith('arrow')){event.preventDefault();if(key==='arrowup')row=Math.max(0,row-1);if(key==='arrowdown')row=Math.min(state.rows-1,row+1);if(key==='arrowleft')col=Math.max(0,col-1);if(key==='arrowright')col=Math.min(state.cols-1,col+1);focused=row*state.cols+col;renderBoard();cellButtons[focused].focus();}
    else if(key==='f'||key===' '){event.preventDefault();act(index,'flag');}
    else if(key==='enter'){event.preventDefault();act(index,'reveal');}
    else if(key==='r'&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();requestNew(true);}
  });
  document.addEventListener('collection-menu-change',event=>{settleClock();collectionMenuOpen=!!(event.detail&&event.detail.open);if(collectionMenuOpen)cancelCompute();clearTouch(true);syncClock();render();if(!collectionMenuOpen)verifyRestored();});
  document.addEventListener('visibilitychange',()=>{settleClock();if(document.hidden)cancelCompute();clearTouch(true);syncClock();render();save();if(!document.hidden)verifyRestored();});
  window.addEventListener('pagehide',()=>{settleClock();cancelCompute();clockActive=false;clearTouch(true);save();});
  window.addEventListener('pageshow',()=>{syncClock();verifyRestored();});
  setInterval(()=>{settleClock();renderCounters();if(++ticks%10===0)save();},250);
})();

