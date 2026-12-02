(function () {
  'use strict';
  const E=globalThis.GoEngine, AI=globalThis.GoAI, P=globalThis.GoPuzzles, PS=globalThis.GoPuzzleSession, C=globalThis.GoClock, S=globalThis.GoScoring;
  const $=id=>document.getElementById(id);
  const KEY='ai-collection.go.game.v1', STATS_KEY='ai-collection.go.stats.v2', LEGACY_STATS_KEY='ai-collection.go.stats.v1', PROGRESS_KEY='ai-collection.go.progress.v2', LEGACY_PROGRESS_KEY='ai-collection.go.progress.v1';
  const defaults={mode:'ai',side:1,level:'medium',size:19};
  let config={...defaults}, game=E.createGame({size:defaults.size}), elapsedMs=0, paused=false, recorded=false, playerClock=C.create();
  let puzzleIndex=0, puzzleStatus='ready', puzzleSession=null, puzzleScored=false, puzzleHintLevel=0, puzzleChapter='all', reviewOnly=false, puzzleReplayText='', hint=null, menuOpen=false, search=null, serial=0, lastTick=performance.now(), toastTimer, pendingNewGame=null;
  let stats=read(STATS_KEY,null), progress=loadProgress(), saveTicks=0, clockRunning=false, elapsedRunning=false, scoringMessage='', disputed=[], checkedRevision=null;
  const validStats=value=>value&&['wins','losses','draws'].every(k=>Number.isSafeInteger(value[k])&&value[k]>=0);
  if(!stats||stats.version!==2||!validStats(stats)){const legacy=read(LEGACY_STATS_KEY,null);stats={version:2,wins:0,losses:0,draws:0,legacy:validStats(legacy)?{wins:legacy.wins,losses:legacy.losses,draws:legacy.draws}:null};}
  const colorName=color=>color===1?'黑方':'白方';
  function read(key,fallback){try{const value=localStorage.getItem(key);return value?JSON.parse(value):fallback;}catch{return fallback;}}
  function write(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{/* A restricted browser still permits the current game. */}}
  function loadProgress(){
    const raw=read(PROGRESS_KEY,null),records={};
    if(raw&&raw.version===2&&raw.records&&typeof raw.records==='object'&&!Array.isArray(raw.records))for(const p of P.list){const r=raw.records[p.id];if(r&&['attempts','errors','maxHintLevel','bestStars'].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0)&&r.maxHintLevel<=3&&r.bestStars<=3)records[p.id]={completed:r.completed===true,legacyCompleted:r.legacyCompleted===true,attempts:r.attempts,errors:r.errors,maxHintLevel:r.maxHintLevel,bestStars:r.bestStars};}
    const legacy=read(LEGACY_PROGRESS_KEY,[]);if(Array.isArray(legacy))for(const id of legacy)if(P.list.some(p=>p.id===id)&&!records[id])records[id]={completed:true,legacyCompleted:true,attempts:0,errors:0,maxHintLevel:0,bestStars:0};
    return{version:2,records};
  }
  function puzzleRecord(){return progress.records[puzzle().id]||={completed:false,legacyCompleted:false,bestStars:0,attempts:0,errors:0,maxHintLevel:0};}
  function chapterOf(p){return typeof p.chapter==='string'?p.chapter:p.chapter?.id||'basics';}
  function visiblePuzzleIndices(chapter=puzzleChapter,onlyErrors=reviewOnly){const entries=P.list.map((p,i)=>({p,i})).filter(({p})=>(chapter==='all'||chapterOf(p)===chapter)&&(!onlyErrors||(progress.records[p.id]?.errors||0)>0));if(onlyErrors)entries.sort((a,b)=>(progress.records[b.p.id]?.errors||0)-(progress.records[a.p.id]?.errors||0)||a.i-b.i);return entries.map(({i})=>i);}
  function puzzleAvailable(){return visiblePuzzleIndices().includes(puzzleIndex);}
  function adoptPuzzle(session){puzzleSession=session;game=session.game;puzzleStatus=session.phase==='playing'?'ready':session.phase;}
  function startPuzzle(){adoptPuzzle(PS.create(E,puzzle()));puzzleScored=false;puzzleHintLevel=0;puzzleReplayText='';hint=null;puzzleRecord().attempts++;write(PROGRESS_KEY,progress);}
  function recordPuzzle(previous){
    const record=puzzleRecord();record.errors+=Math.max(0,puzzleSession.errors-(previous?.errors||0));record.maxHintLevel=Math.max(record.maxHintLevel,puzzleSession.hintLevel||0);
    if(puzzleSession.phase==='solved'){record.completed=true;record.bestStars=Math.max(record.bestStars,puzzleSession.stars||1);puzzleScored=true;}
    write(PROGRESS_KEY,progress);
  }
  function validConfig(value){return value && ['ai','local','puzzle'].includes(value.mode) && [1,2].includes(value.side) && ['easy','medium','hard'].includes(value.level) && [9,13,19].includes(value.size);}
  function puzzle(){return P.list[puzzleIndex];}
  function active(){return !paused&&!menuOpen&&!document.hidden&&!$('rulesDialog').open&&!pendingNewGame&&!$('newGameDialog').open;}
  function humanTurn(){return config.mode==='puzzle'?puzzleSession?.phase==='playing'&&puzzleAvailable():config.mode!=='ai'||game.turn===config.side;}
  function playable(){return active() && game.phase==='playing' && (config.mode!=='puzzle'||puzzleStatus==='ready'&&puzzleAvailable());}
  function timedMode(){return config.mode==='ai'&&config.level==='hard';}
  function undoRestricted(){return timedMode();}
  function hasHumanAction(){return config.mode!=='ai'||game.history.some(e=>(e.type==='play'||e.type==='pass')&&e.player===config.side);}
  function syncRunning(){elapsedRunning=active()&&game.phase==='playing'&&(config.mode!=='puzzle'||puzzleStatus==='ready');clockRunning=elapsedRunning&&timedMode()&&humanTurn();}
  function settle(){
    const now=performance.now(),delta=Math.max(0,now-lastTick);lastTick=now;
    if(elapsedRunning)elapsedMs+=delta;
    const result=C.consume(playerClock,delta,clockRunning);playerClock=result.clock;
    if(!result.event)return false;
    cancelSearch();hint=null;
    if(result.event==='warning'){toast('首次超时警告：本手重新获得25秒，本局再次超时将判负。');}
    else{const outcome=E.forfeit(game,config.side,'timeout');if(outcome.ok){game=outcome.game;recordResult();toast('本局第二次超时，判负。');}}
    render();persist();return true;
  }
  function persist(){write(KEY,{version:2,config,game:config.mode==='puzzle'?null:game,elapsedMs:Math.round(elapsedMs),paused,puzzleIndex,puzzleId:puzzle().id,puzzleSession:config.mode==='puzzle'&&puzzleSession?PS.serialize(puzzleSession):null,puzzleHintLevel,puzzleScored,puzzleFilter:{chapter:puzzleChapter,reviewOnly},recorded,playerClock:C.serialize(playerClock)});write(STATS_KEY,stats);write(PROGRESS_KEY,progress);}
  function toast(text){$('toast').textContent=text;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),2800);}
  function cancelSearch(){serial++;if(search){search.controller.abort();if(search.kind==='puzzle-refutation'&&puzzleSession){game=puzzleSession.game;puzzleReplayText='';}}search=null;$('boardThinking').hidden=true;}
  function markedDead(){return game.phase==='finished'&&game.reason==='score'?game.dead:game.proposal?.dead||[];}
  function getScore(){return E.score(game,markedDead());}
  function formatTime(){const s=Math.floor(elapsedMs/1000);return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');}
  function recordResult(){
    if(config.mode!=='ai'||game.phase!=='finished'||recorded||game.legacyResult)return;
    recorded=true;stats[game.winner===0?'draws':game.winner===config.side?'wins':'losses']++;write(STATS_KEY,stats);
  }
  function restore(){
    const saved=read(KEY,null);if(!saved)return;
    if(![1,2].includes(saved.version)||!validConfig(saved.config))return;
    config={...saved.config};puzzleIndex=typeof saved.puzzleId==='string'&&P.list.some(p=>p.id===saved.puzzleId)?P.list.findIndex(p=>p.id===saved.puzzleId):Number.isInteger(saved.puzzleIndex)&&saved.puzzleIndex>=0&&saved.puzzleIndex<P.list.length?saved.puzzleIndex:0;
    if(saved.puzzleFilter&&['all','basics','tactics','life','endgame'].includes(saved.puzzleFilter.chapter)){puzzleChapter=saved.puzzleFilter.chapter;reviewOnly=saved.puzzleFilter.reviewOnly===true;}
    if(config.mode==='puzzle'){
      const restored=saved.puzzleSession?PS.restore(E,puzzle(),saved.puzzleSession):null;
      if(restored){adoptPuzzle(restored);puzzleScored=saved.puzzleScored===true||restored.phase==='solved';if(restored.migratedErrors){recordPuzzle({errors:restored.errors-restored.migratedErrors});toast('练习已补充真实反驳，保留原落子和最好成绩。');}}else startPuzzle();
      puzzleHintLevel=Number.isInteger(saved.puzzleHintLevel)?Math.max(0,Math.min(3,saved.puzzleHintLevel)):0;
      elapsedMs=Number.isFinite(saved.elapsedMs)&&saved.elapsedMs>=0?saved.elapsedMs:0;paused=saved.paused===true;return;
    }
    const restored=E.restore(saved.game);
    if(!restored||restored.size!==config.size){game=E.createGame({size:config.size});toast('存档未能通过规则校验，已开始新局。');return;}
    game=restored;elapsedMs=Number.isFinite(saved.elapsedMs)&&saved.elapsedMs>=0?Math.min(saved.elapsedMs,31536000000):0;paused=saved.paused===true&&game.phase!=='finished';recorded=saved.recorded===true||game.legacyResult===true;
    if(saved.version===2){const restoredClock=C.restore(saved.playerClock);const terminalClock=restoredClock&&game.reason==='timeout'&&timedMode()&&game.forfeitedBy===config.side&&restoredClock.timeouts===2&&restoredClock.remainingMs===0;
      if(!restoredClock||(game.reason==='timeout'&&!terminalClock)||(restoredClock.timeouts===2&&game.reason!=='timeout')){game=E.createGame({size:config.size});elapsedMs=0;paused=false;recorded=false;toast('倒计时存档无效，已开始新局。');return;}playerClock=restoredClock;}
    if(saved.version===1&&game.phase==='scoring'&&Array.isArray(saved.dead)){const proposal=E.proposeDead(game,saved.dead);if(proposal.ok)game=proposal.game;}
  }
  function fresh(){
    settle();cancelSearch();if(config.mode==='puzzle')startPuzzle();else{game=E.createGame({size:config.size});puzzleSession=null;}
    elapsedMs=0;paused=false;recorded=false;playerClock=C.create();scoringMessage='';disputed=[];checkedRevision=null;hint=null;$('searchStats').textContent='等待电脑思考。';lastTick=performance.now();
    render();persist();maybeTask();
  }
  function hasProgress(){
    if(config.mode==='puzzle')return puzzleSession?.phase!=='solved'&&!!(puzzleSession?.path.length||puzzleSession?.hintLevel||puzzleSession?.errors||search);
    return game.phase!=='finished'&&!!(game.history.length||search||playerClock.timeouts||timedMode()&&playerClock.remainingMs<C.LIMIT_MS);
  }
  function requestNewGame(action,description,always=false){
    if(pendingNewGame||$('newGameDialog').open)return;
    settle();
    if(!always&&!hasProgress()){action();return;}
    pendingNewGame={action,trigger:document.activeElement};
    cancelSearch();$('newGameDescription').textContent=description;
    $('newGameDialog').showModal();lastTick=performance.now();render();persist();$('cancelNewGameBtn').focus();
  }
  function finishNewGame(confirmed){
    const pending=pendingNewGame;if(!pending)return;
    pendingNewGame=null;if($('newGameDialog').open)$('newGameDialog').close();lastTick=performance.now();
    if(confirmed)pending.action();else{render();persist();maybeTask();pending.trigger?.focus?.();}
  }
  function change(name,value){
    if(config[name]===value)return;
    const label={mode:{ai:'人机对战',local:'本地双人',puzzle:'解谜练习'},side:{1:'黑方先行',2:'白方后行'},level:{easy:'入门',medium:'进阶',hard:'极难'},size:{9:'9路棋盘',13:'13路棋盘',19:'19路棋盘'}}[name]?.[value]||'新的设置';
    requestNewGame(()=>{config={...config,[name]:value};fresh();},`切换到${label}会结束当前进度并开始新局。本机战绩和已完成练习会保留。`,true);
  }
  function changePuzzle(index,always=true){
    if(index===puzzleIndex)return;
    requestNewGame(()=>{puzzleIndex=index;fresh();},'切换练习会放弃本题当前变化；已完成进度与最好星级会保留。',always);
  }
  function buildBoard(){
    const board=$('board'),size=game.size;
    if(Number(board.dataset.size)===size)return;
    board.dataset.size=String(size);board.style.setProperty('--size',size);board.setAttribute('aria-label',`${size}乘${size}围棋棋盘`);
    let lines='';const p=i=>(i+.5)*100/size,first=p(0),last=p(size-1);
    for(let i=0;i<size;i++)lines+=`<line class="${i===0||i===size-1?'edge':''}" x1="${first}" y1="${p(i)}" x2="${last}" y2="${p(i)}"/><line class="${i===0||i===size-1?'edge':''}" x1="${p(i)}" y1="${first}" x2="${p(i)}" y2="${last}"/>`;
    const star=size===9?[2,4,6]:size===13?[3,6,9]:[3,9,15];
    const points=size===9?[[2,2],[2,6],[4,4],[6,2],[6,6]]:star.flatMap(r=>star.map(c=>[r,c]));
    for(const [r,c] of points)lines+=`<circle cx="${p(c)}" cy="${p(r)}" r="${size===19?.42:.52}"/>`;
    board.innerHTML=`<svg class="board-grid" viewBox="0 0 100 100" aria-hidden="true">${lines}</svg>`;
    const fragment=document.createDocumentFragment();
    for(let i=0;i<size*size;i++){const cell=document.createElement('button');cell.type='button';cell.className='cell';cell.dataset.index=String(i);cell.setAttribute('role','gridcell');cell.tabIndex=i===0?0:-1;cell.innerHTML='<span class="stone"></span>';fragment.append(cell);}
    board.append(fragment);
  }
  function renderBoard(){
    buildBoard();const finishedScore=game.phase==='finished'&&game.reason==='score';
    const isPuzzle=config.mode==='puzzle',scoring=!isPuzzle&&(game.phase==='scoring'||finishedScore),score=scoring?getScore():null,removed=new Set(markedDead());
    const hints=isPuzzle&&puzzleHintLevel?PS.hint(puzzle(),puzzleSession,puzzleHintLevel):null,region=new Set(puzzleHintLevel===2?hints?.points||[]:[]);
    if(isPuzzle)hint=puzzleHintLevel===3?hints?.points?.[0]??null:null;
    for(const cell of $('board').querySelectorAll('[data-index]')){
      const i=Number(cell.dataset.index),value=game.board[i],stone=cell.firstElementChild;
      stone.className='stone'+(value===1?' black':value===2?' white':'')+(value&&i===game.lastMove?' last':'')+(i===hint?' hint':'')+(value&&removed.has(i)?' dead':'')+(value&&disputed.includes(i)?' disputed':'')+(config.mode==='puzzle'&&puzzle().targets.includes(i)&&value?' target':'');
      cell.className='cell'+(scoring&&(!value||removed.has(i))&&score.ownership[i]?' territory'+(score.ownership[i]===2?' white-area':''):'')+(region.has(i)?' hint-region':'');
      const row=Math.floor(i/game.size),col=i%game.size;
      cell.setAttribute('aria-label',`第${row+1}行第${col+1}列，${value?colorName(value)+'棋子':'空点'}${value&&removed.has(i)?'，提议标死':''}${disputed.includes(i)?'，死活有争议':''}${i===hint?'，建议落点':''}${region.has(i)?'，提示区域':''}`);
      cell.setAttribute('aria-disabled',String(!active()||game.phase==='finished'||(game.phase==='scoring'&&!value)||(game.phase==='playing'&&(!humanTurn()||!!value))||(config.mode==='puzzle'&&puzzleStatus!=='ready')));
    }
    $('boardSizeLabel').textContent=`${game.size} × ${game.size}`;
    $('pauseCover').hidden=!paused;$('pauseBtn').textContent=paused?'▶ 继续':'Ⅱ 暂停';$('pauseBtn').setAttribute('aria-pressed',String(paused));
    $('boardThinking').hidden=!(search?.kind==='move'&&active());
  }
  function renderPlayerClock(){
    $('playerClock').hidden=!timedMode();
    $('playerTimeLeft').innerHTML=`${(Math.ceil(playerClock.remainingMs/100)/10).toFixed(1)}<span> 秒</span>`;
    $('playerClock').classList.toggle('urgent',clockRunning&&playerClock.remainingMs<=5000);
    $('playerClock').classList.toggle('warned',playerClock.timeouts>0);
    $('playerTimeoutWarning').hidden=!timedMode()||playerClock.timeouts!==1||game.phase==='finished';
    $('playerClockStatus').textContent=game.reason==='timeout'?'第二次超时 · 本局判负':game.phase==='finished'?'本局已结束':game.phase==='scoring'?'点目期间不扣时间':!active()?'已暂停 · 保留剩余时间':!humanTurn()?'AI 思考中 · 不扣你的用时':playerClock.timeouts?'每手25秒 · 再次超时判负':'每手25秒 · 首次超时警告';
  }
  function renderScorePanel(){
    if(config.mode==='puzzle'){$('scoringPanel').hidden=true;return;}
    const scoring=game.phase==='scoring',finished=game.phase==='finished'&&game.reason==='score';
    $('scoringPanel').hidden=!(scoring||finished);if(!scoring&&!finished)return;
    const s=getScore(),accepted=game.proposal?.accepted||{};
    $('scoringTitle').textContent=finished?(game.legacyResult?'旧版确认结果':'最终结果 · 已确认'):'点目试算 · 尚未结算';
    $('scoringHelp').textContent=finished?'按下方分项计算面积；提子数量不重复加分。':'点击整块死子标记或取消。修改标记会撤销双方确认；有争议可继续行棋。';
    for(const [id,value] of Object.entries({blackScore:s.black,whiteScore:s.white,blackStones:s.blackStones,blackTerritory:s.blackTerritory,whiteStones:s.whiteStones,whiteTerritory:s.whiteTerritory,scoreKomi:s.komi,neutralPoints:s.neutral,deadCount:s.dead.length}))$(id).textContent=value;
    $('scoreSummary').textContent=`${s.winner===0?'双方同分':`${colorName(s.winner)}${finished?'胜':'试算领先'} ${s.margin} 目`}`;
    $('scoreAgreement').textContent=finished?(game.legacyResult?'旧版人工确认结果，未重新计入新版战绩。':'双方已确认同一份点目提案。'):`黑方${accepted[1]?'已确认':'待确认'} · 白方${accepted[2]?'已确认':'待确认'}`;
    $('scoringMessage').textContent=finished?(game.legacyResult?'按旧版人工确认方式保留，不代表电脑已核对死活。':'最终分数与领地标记已保留，可开始新对局。'):scoringMessage||(game.history.filter(e=>e.type==='play').length<game.size?'当前较早停手：这是双方放弃继续行棋后的试算，不是局势估计。':'死活未定时请继续行棋；少气不等于死棋。');
    $('scoringActions').hidden=finished;
    $('confirmScoreBtn').textContent=config.mode==='local'?(accepted[1]?'黑方已确认':'黑方确认'):(accepted[config.side]?'已确认 · 等待电脑核查':'我确认这份点目');
    $('confirmScoreBtn').disabled=!active()||!!search||!!accepted[config.mode==='local'?1:config.side];
    $('confirmWhiteBtn').hidden=config.mode!=='local';$('confirmWhiteBtn').textContent=accepted[2]?'白方已确认':'白方确认';$('confirmWhiteBtn').disabled=!active()||!!accepted[2];
    $('resumePlayBtn').disabled=!active();
  }
  function renderPuzzle(){
    const p=puzzle(),session=puzzleSession,record=puzzleRecord(),visible=visiblePuzzleIndices(),available=visible.includes(puzzleIndex);
    const signature=visible.map(i=>P.list[i].id+':'+(progress.records[P.list[i].id]?.bestStars||0)+':'+(progress.records[P.list[i].id]?.completed?1:0)).join('|');
    if($('puzzleSelect').dataset.options!==signature){
      $('puzzleSelect').dataset.options=signature;$('puzzleSelect').replaceChildren();
      for(const index of visible){const item=P.list[index],r=progress.records[item.id],option=document.createElement('option');option.value=String(index);option.textContent=item.title+(r?.bestStars?' · '+'★'.repeat(r.bestStars):r?.completed?' · 已完成':'');$('puzzleSelect').append(option);}
      if(!visible.length){const option=document.createElement('option');option.value='';option.textContent='当前筛选没有题目';$('puzzleSelect').append(option);}
    }
    $('chapterSelect').value=puzzleChapter;$('puzzleReviewOnly').checked=reviewOnly;$('puzzleSelect').disabled=!visible.length;$('puzzleSelect').value=available?String(puzzleIndex):'';
    $('puzzleTitle').textContent=available?p.title:'暂无待练题目';$('puzzleGoal').textContent=available?p.goal:'取消错题筛选或选择其他章节';$('puzzleDescription').textContent=available?p.description:'错题会在作答失败后自动加入重练列表。';
    const proof=p.proof;
    $('puzzleProofInfo').textContent=proof?.level==='authored'?'验证范围：收录变化；其他变化未验证。':`验证范围：${proof?.label||'收录变化'}。已验参考首着 ${proof?.firstMoves?.length||0} 种，未宣称唯一解。`;
    const solved=session.phase==='solved',failed=session.phase==='failed',unknown=session.phase==='unknown';
    $('puzzleFeedback').className='puzzle-feedback'+(solved?' success':failed?' failed':unknown?' uncertain':'');
    $('puzzleFeedback').textContent=!available?'当前筛选没有题目。':puzzleReplayText||session.feedback||(solved?'成功，已经完成题目目标。':failed?'这手有反驳，可以查看变化并回到错误前。':unknown?'这条变化尚未验证，不计失败；可以回退重新计算。':session.phase==='opponent'?'对手正在应手，观察下一处关键点。':'先观察目标，再读完这条变化。');
    $('puzzleStars').textContent=(solved?'本次 '+'★'.repeat(session.stars||1)+'☆'.repeat(3-(session.stars||1))+' · ':'')+(record.bestStars?'最好 '+'★'.repeat(record.bestStars)+'☆'.repeat(3-record.bestStars):record.legacyCompleted?'旧版已完成 · 星级未记录':'完成后记录星级')+` · 本次错误 ${session.errors}`;
    const hints=puzzleHintLevel?PS.hint(p,session,puzzleHintLevel):null;
    $('puzzleHintText').hidden=!hints;$('puzzleHintText').textContent=hints?['','思路提示：','区域提示：','参考落点：'][puzzleHintLevel]+hints.text+(puzzleHintLevel===3&&hints.line?.length?' 关键变化：'+hints.line.map(i=>i===null?'停一手':`${Math.floor(i/game.size)+1}行${i%game.size+1}列`).join(' → '):''):'';
    $('hintBtn').textContent=puzzleHintLevel>=3?'已显示落点':puzzleHintLevel===2?'落点提示':puzzleHintLevel===1?'区域提示':'思路提示';
    $('hintBtn').disabled=!active()||!available||session.phase!=='playing'||!!search||puzzleHintLevel>=3;
    $('puzzleUndoBtn').disabled=!active()||!available||!session.path.length;$('puzzleUndoBtn').textContent=failed?'回到错误前':'回到上一决策点';
    $('showRefutationBtn').hidden=!session.refutation?.length;$('showRefutationBtn').disabled=!active()||!!search;$('showRefutationBtn').textContent=`演示反驳（${Math.min(3,session.refutation?.length||0)}手）`;
    $('retryPuzzleBtn').disabled=!active()||!available;$('nextPuzzleBtn').disabled=!active()||!visible.length;$('nextPuzzleBtn').textContent=visible.indexOf(puzzleIndex)===visible.length-1?'回到本组第一题':'下一题';
    $('puzzleProgress').textContent=`已完成 ${P.list.filter(item=>progress.records[item.id]?.completed).length} / ${P.list.length} · 错题 ${P.list.filter(item=>(progress.records[item.id]?.errors||0)>0).length}`;
    $('puzzleVariationInfo').textContent=`已走 ${session.path.length} 手 · ${session.phase==='opponent'?'对手应手':solved?(session.grade==='valid'?'有效解完成':'题目目标完成'):unknown?'未验证变化':'轮到你计算'}。星级按错误与提示记录，不按速度。`;
  }
  function render(){
    renderBoard();const isPuzzle=config.mode==='puzzle',isAI=config.mode==='ai',isScoring=!isPuzzle&&game.phase==='scoring',finished=!isPuzzle&&game.phase==='finished';
    $('timerText').textContent=formatTime();$('turnOrb').classList.toggle('white',game.turn===2);
    $('modeBadge').textContent={ai:'人机对战',local:'本地双人',puzzle:'局部解谜'}[config.mode];
    $('turnHeading').textContent=paused?'棋局已暂停':finished?(game.winner===0?'本局和棋':game.reason==='score'?`${colorName(game.winner)}胜 ${game.result.margin} 目`:`${colorName(game.winner)}获胜`):isScoring?'双方点目确认':isPuzzle?(puzzleStatus==='solved'?'解谜成功':puzzleStatus==='failed'?'存在反驳':puzzleStatus==='unknown'?'这条变化尚未验证':puzzleStatus==='opponent'?'观察对手应手':`${colorName(game.turn)}行棋 · 读完变化`):!humanTurn()?'AI Thinking...':isAI?'轮到你落子':`轮到${colorName(game.turn)}落子`;
    $('turnSubheading').textContent=finished?(game.reason==='timeout'?'玩家本局第二次超时，判负':game.reason==='resign'?`${colorName(3-game.winner)}认输`:'面积计分 · 分项见下方最终结果'):isPuzzle?(puzzle().targets.length?'蓝色圆环标记目标棋块':'按题面目标比较面积与行棋次序'):`${colorName(game.turn)}行棋 · 白贴 ${game.komi} 目`;
    $('statusText').textContent=isScoring?'双方确认同一份点目后才结束本局。':finished?'可开始新对局，继续下一盘。':game.passes?`${colorName(3-game.turn)}已停一手。`:isPuzzle?puzzle().goal:'落子、围空，也留好自己的气。';
    $('statusDetail').textContent=isScoring?'如有死活争议，可以继续行棋。':finished?'结果已保存至本机。':isPuzzle?puzzle().description:'双方连续停一手后进入点目；金点为最后一手。';
    $('blackCaptures').textContent=game.captures[1];$('whiteCaptures').textContent=game.captures[2];$('moveCount').textContent=game.history.filter(e=>e.type==='play'||e.type==='pass').length;
    $('blackLabel').textContent=isAI?(config.side===1?'你 · 黑子':'AI · 黑子'):'黑方';$('whiteLabel').textContent=isAI?(config.side===2?'你 · 白子':'AI · 白子'):'白方';
    $('boardInstruction').textContent=isScoring?'点击棋块标记死子':isPuzzle?(!puzzleAvailable()?'当前筛选没有题目':puzzleStatus==='opponent'?'对手按题目变化应手中':puzzle().targets.length?'蓝圈为目标 · 读完变化':'按题目目标完成变化'):'点击交叉点落子';
    $('puzzlePanel').hidden=!isPuzzle;$('sideSetting').hidden=!isAI;$('difficultySetting').hidden=!isAI;$('sizeSetting').hidden=isPuzzle;$('difficultyNote').hidden=!isAI;
    $('difficultyNote').textContent=config.level==='easy'?'入门：快速局部判断，玩家不限时。':'进阶与极难采用相同棋力，电脑每手最多思考10秒。'+(config.level==='hard'?'极难增加25秒限时挑战：首次警告、再次超时判负，禁止悔棋。':'进阶玩家不限时，可以悔棋。');
    $('boardSizeSelect').value=String(config.size);
    for(const b of document.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===config.mode));
    for(const b of document.querySelectorAll('[data-side]'))b.setAttribute('aria-pressed',String(Number(b.dataset.side)===config.side));
    for(const b of document.querySelectorAll('[data-level]'))b.setAttribute('aria-pressed',String(b.dataset.level===config.level));
    $('passBtn').disabled=isPuzzle||!playable()||!humanTurn();$('resignBtn').disabled=isPuzzle||!playable()||!humanTurn();
    $('undoBtn').disabled=isPuzzle||undoRestricted()||!active()||!game.history.length||!hasHumanAction()||recorded;$('undoBtn').title=undoRestricted()?'极难人机对局不允许悔棋':'撤回上一手及电脑回应';
    $('hintBtn').disabled=!playable()||!humanTurn()||!!search;
    if(!isPuzzle)$('hintBtn').textContent='提示';
    $('pauseBtn').disabled=finished;
    renderScorePanel();
    if(isPuzzle)renderPuzzle();
    for(const name of ['wins','losses','draws'])$(name).textContent=stats[name];
    $('legacyStats').hidden=!validStats(stats.legacy);if(validStats(stats.legacy))$('legacyStats').textContent=`旧版人工点目记录：${stats.legacy.wins}胜 / ${stats.legacy.losses}负 / ${stats.legacy.draws}和，单独保留。`;
    syncRunning();renderPlayerClock();
  }
  function transition(result){
    if(!result.ok){toast(result.error);return false;}
    if(settle())return false;
    cancelSearch();game=result.game;hint=null;scoringMessage='';disputed=[];checkedRevision=null;
    if(['play','pass'].includes(game.history.at(-1)?.type))playerClock=C.nextTurn(playerClock);
    recordResult();render();persist();return true;
  }
  function maybeTask(){maybeAI();maybeConfirmAI();maybePuzzleOpponent();}
  function applyPuzzleResult(result){
    if(!result?.ok){toast(result?.error||'这一步暂时无法执行。');return false;}
    settle();const previous=puzzleSession;cancelSearch();adoptPuzzle(result.session);puzzleHintLevel=0;hint=null;puzzleReplayText='';recordPuzzle(previous);render();persist();maybePuzzleOpponent();return true;
  }
  async function puzzleDelay(task){
    await new Promise(resolve=>{const timer=setTimeout(resolve,globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches?0:280);task.controller.signal.addEventListener('abort',()=>{clearTimeout(timer);resolve();},{once:true});});
  }
  async function maybePuzzleOpponent(){
    if(config.mode!=='puzzle'||!active()||!puzzleAvailable()||puzzleSession?.phase!=='opponent'||search)return;
    const task={controller:new AbortController(),kind:'puzzle-reply',id:++serial},session=puzzleSession;search=task;render();
    try{await puzzleDelay(task);if(search!==task||task.id!==serial||!active()||puzzleSession!==session)return;search=null;applyPuzzleResult(PS.advanceOpponent(E,puzzle(),session));}
    finally{if(search===task){search=null;render();}}
  }
  function undoPuzzle(){
    if(config.mode!=='puzzle'||!active()||!puzzleAvailable())return;
    const previous=PS.undo(E,puzzle(),puzzleSession);if(!previous)return;
    settle();cancelSearch();adoptPuzzle(previous);puzzleHintLevel=0;hint=null;puzzleReplayText='';render();persist();maybePuzzleOpponent();
  }
  async function showRefutation(){
    if(config.mode!=='puzzle'||!active()||search||!puzzleSession.refutation?.length)return;
    let preview=puzzleSession.game;const snapshots=[],line=puzzleSession.refutation.slice(0,3);
    for(const move of line){const next=move===null?E.pass(preview):E.play(preview,move);if(!next.ok){toast('这条反驳未能通过规则检查，请回到错误前重新计算。');return;}preview=next.game;snapshots.push(preview);}
    const task={controller:new AbortController(),kind:'puzzle-refutation',id:++serial},session=puzzleSession;search=task;game=session.game;render();
    try{for(let i=0;i<snapshots.length;i++){await puzzleDelay(task);if(search!==task||task.id!==serial||!active()||puzzleSession!==session)return;game=snapshots[i];puzzleReplayText=`${session.feedback||'对手存在反驳。'} 反驳演示 ${i+1}/${snapshots.length}：${line[i]===null?'停一手':`${Math.floor(line[i]/game.size)+1}行${line[i]%game.size+1}列`}。可回到错误前重新计算。`;render();}}
    finally{if(search===task){search=null;render();persist();}}
  }
  async function maybeAI(){
    if(search||config.mode!=='ai'||!playable()||humanTurn())return;
    const controller=new AbortController(),task={controller,kind:'move',id:++serial},position=game;search=task;render();
    try{
      const result=await AI.chooseMove(position,{difficulty:config.level,signal:controller.signal});
      if(search!==task||task.id!==serial||!active()||game!==position)return;
      search=null;$('searchStats').textContent=`完成 ${result.stats.depth} 手 · ${result.stats.nodes} 节点 · ${Math.round(result.stats.elapsedMs)} ms`;
      const action=result.move===null?E.pass(game):E.play(game,result.move);
      if(action.ok){transition(action);if(result.move===null)toast('电脑选择停一手。');}
      else {toast('电脑结果失效，请暂停后继续重试。');render();}
    }catch(error){if(error?.name!=='AbortError'){toast('电脑计算中断，可暂停后继续重试。');console.error(error);}}
    finally{if(search===task){search=null;render();}}
  }
  function finishConfirmed(){if(game.phase==='scoring'&&game.proposal.accepted[1]&&game.proposal.accepted[2])transition(E.finish(game));}
  function confirmFor(color){
    if(!active()||game.phase!=='scoring'||search)return;
    if(transition(E.confirmScore(game,color))){finishConfirmed();maybeConfirmAI();}
  }
  async function maybeConfirmAI(){
    if(config.mode!=='ai'||!active()||game.phase!=='scoring'||search||!game.proposal?.accepted[config.side]||game.proposal.accepted[3-config.side]||checkedRevision===game.proposal.revision)return;
    const controller=new AbortController(),task={controller,kind:'scoring',id:++serial},position=game;search=task;scoringMessage='电脑正在核查这份死子提案……';render();
    try{
      const result=await S.inspectProposal(position,{budgetMs:500,signal:controller.signal});
      if(search!==task||task.id!==serial||game!==position||!active())return;
      search=null;
      if(result.accepted){
        if(transition(E.confirmScore(game,3-config.side))){finishConfirmed();}
      }else{
        checkedRevision=game.proposal.revision;disputed=result.disputed||[];scoringMessage='死活有争议：'+result.reason+' 请继续行棋解决，尚未记录胜负。';render();persist();
      }
    }catch(error){if(error?.name!=='AbortError'){scoringMessage='本次未能完成死活核查，请继续行棋；尚未记录胜负。';}}
    finally{if(search===task){search=null;render();}}
  }
  function clickPoint(index){
    if(!active())return;
    if(config.mode==='puzzle'){if(playable()&&humanTurn()&&!search)applyPuzzleResult(PS.attempt(E,puzzle(),puzzleSession,index));return;}
    if(game.phase==='scoring'){
      if(!game.board[index])return;const stones=E.groupAt(game.board,index,game.size).stones,set=new Set(markedDead()),remove=stones.some(i=>set.has(i));
      stones.forEach(i=>remove?set.delete(i):set.add(i));transition(E.proposeDead(game,Array.from(set)));return;
    }
    if(!playable()||!humanTurn())return;
    if(settle())return;
    if(transition(E.play(game,index)))maybeAI();
  }
  function togglePause(){if(game.phase==='finished'||pendingNewGame)return;settle();if(game.phase==='finished')return;paused=!paused;cancelSearch();lastTick=performance.now();render();persist();if(!paused)maybeTask();}
  function undo(){
    if(undoRestricted()){toast('极难人机对局不允许悔棋。');return;}
    if(config.mode==='puzzle'||!active()||!game.history.length||!hasHumanAction()||recorded)return;
    settle();cancelSearch();let previous=E.undo(game);
    while(previous&&previous.history.length&&(previous.phase==='scoring'||config.mode==='ai'&&previous.turn!==config.side))previous=E.undo(previous);
    if(previous){game=previous;hint=null;disputed=[];scoringMessage='';checkedRevision=null;render();persist();maybeTask();}
  }
  async function showHint(){
    if(!playable()||!humanTurn()||search)return;
    if(settle())return;
    if(config.mode==='puzzle'){
      puzzleHintLevel=Math.min(3,puzzleHintLevel+1);puzzleSession=PS.useHint(puzzleSession,puzzleHintLevel);recordPuzzle(puzzleSession);render();persist();return;
    }
    const controller=new AbortController(),task={controller,kind:'hint',id:++serial},position=game;search=task;render();
    try{const result=await AI.chooseMove(position,{difficulty:config.level,budgetMs:650,signal:controller.signal});if(search!==task||serial!==task.id||game!==position||!active())return;hint=result.move;toast(hint===null?'参考建议：可以考虑停一手。':'虚线圆环为参考着，不保证最优。');}
    catch(error){if(error?.name!=='AbortError')toast('暂时无法生成提示。');}
    finally{if(search===task){search=null;render();}}
  }
  $('board').addEventListener('click',event=>{const cell=event.target.closest('[data-index]');if(cell)clickPoint(Number(cell.dataset.index));});
  $('board').addEventListener('keydown',event=>{
    const cell=event.target.closest('[data-index]');if(!cell)return;const old=Number(cell.dataset.index),size=game.size,row=Math.floor(old/size),col=old%size;
    const offsets={ArrowUp:row>0?-size:0,ArrowDown:row<size-1?size:0,ArrowLeft:col>0?-1:0,ArrowRight:col<size-1?1:0};
    if(Object.hasOwn(offsets,event.key)){event.preventDefault();const next=$('board').querySelector(`[data-index="${old+offsets[event.key]}"]`);cell.tabIndex=-1;next.tabIndex=0;next.focus();}
  });
  for(const button of document.querySelectorAll('[data-mode]'))button.addEventListener('click',()=>change('mode',button.dataset.mode));
  for(const button of document.querySelectorAll('[data-side]'))button.addEventListener('click',()=>change('side',Number(button.dataset.side)));
  for(const button of document.querySelectorAll('[data-level]'))button.addEventListener('click',()=>change('level',button.dataset.level));
  $('boardSizeSelect').addEventListener('change',()=>change('size',Number($('boardSizeSelect').value)));
  $('puzzleSelect').addEventListener('change',()=>changePuzzle(Number($('puzzleSelect').value)));
  function changePuzzleFilter(){
    const chapter=$('chapterSelect').value,onlyErrors=$('puzzleReviewOnly').checked,visible=visiblePuzzleIndices(chapter,onlyErrors),next=visible.length&&!visible.includes(puzzleIndex)?visible[0]:puzzleIndex;
    const apply=()=>{settle();cancelSearch();puzzleChapter=chapter;reviewOnly=onlyErrors;if(next!==puzzleIndex){puzzleIndex=next;fresh();}else{render();persist();maybePuzzleOpponent();}};
    if(next!==puzzleIndex)requestNewGame(apply,'更改筛选会切换练习并放弃本题当前变化；完成记录会保留。',true);else apply();
  }
  $('chapterSelect').addEventListener('change',changePuzzleFilter);$('puzzleReviewOnly').addEventListener('change',changePuzzleFilter);
  $('retryPuzzleBtn').addEventListener('click',()=>requestNewGame(fresh,'重新尝试会清除本题当前变化，开始新的一次练习；最好星级会保留。',true));$('nextPuzzleBtn').addEventListener('click',()=>{const visible=visiblePuzzleIndices();if(!visible.length)return;const next=visible[(visible.indexOf(puzzleIndex)+1)%visible.length];if(next===puzzleIndex)requestNewGame(fresh,'重新尝试会清除本题当前变化；最好星级会保留。');else changePuzzle(next,false);});
  $('puzzleUndoBtn').addEventListener('click',undoPuzzle);$('showRefutationBtn').addEventListener('click',showRefutation);
  $('resetBtn').addEventListener('click',()=>requestNewGame(fresh,'开始新局会清除当前棋盘与本局用时。本机战绩和已完成练习会保留。',true));$('pauseBtn').addEventListener('click',togglePause);$('resumeBtn').addEventListener('click',togglePause);$('undoBtn').addEventListener('click',undo);$('hintBtn').addEventListener('click',showHint);
  $('cancelNewGameBtn').addEventListener('click',()=>finishNewGame(false));$('confirmNewGameBtn').addEventListener('click',()=>finishNewGame(true));
  $('newGameDialog').addEventListener('cancel',event=>{event.preventDefault();finishNewGame(false);});
  $('newGameDialog').addEventListener('close',()=>{if(!$('newGameDialog').open&&pendingNewGame)finishNewGame(false);});
  $('passBtn').addEventListener('click',()=>{if(playable()&&humanTurn()&&config.mode!=='puzzle'&&!settle()&&transition(E.pass(game)))maybeAI();});
  $('resignBtn').addEventListener('click',()=>{if(playable()&&humanTurn()&&config.mode!=='puzzle'&&!settle())transition(E.resign(game));});
  $('confirmScoreBtn').addEventListener('click',()=>confirmFor(config.mode==='local'?1:config.side));
  $('confirmWhiteBtn').addEventListener('click',()=>{if(config.mode==='local')confirmFor(2);});
  $('resumePlayBtn').addEventListener('click',()=>{if(active()&&game.phase==='scoring'&&transition(E.resume(game)))maybeTask();});
  $('rulesBtn').addEventListener('click',()=>{settle();cancelSearch();$('rulesDialog').showModal();render();});$('closeRulesBtn').addEventListener('click',()=>$('rulesDialog').close());
  $('rulesDialog').addEventListener('close',()=>{lastTick=performance.now();render();maybeTask();});
  document.addEventListener('collection-menu-change',event=>{settle();menuOpen=event.detail.open;cancelSearch();lastTick=performance.now();render();persist();if(!menuOpen)maybeTask();});
  document.addEventListener('visibilitychange',()=>{settle();if(document.hidden)cancelSearch();lastTick=performance.now();render();persist();if(!document.hidden)maybeTask();});
  window.addEventListener('pagehide',()=>{settle();cancelSearch();persist();});
  document.addEventListener('keydown',event=>{
    if(event.altKey||event.target.matches('input,select,textarea')||event.target.closest('dialog[open]'))return;
    if(event.ctrlKey||event.metaKey){if(event.key.toLowerCase()==='z'&&!event.shiftKey){event.preventDefault();undo();}return;}
    if(event.key==='Escape'&&menuOpen)return;
    if(event.key==='p'||event.key==='P'||event.key==='Escape'){event.preventDefault();togglePause();}
    else if(event.key.toLowerCase()==='u'){event.preventDefault();undo();}else if(event.key.toLowerCase()==='h'){event.preventDefault();showHint();}
  });
  restore();recordResult();render();persist();maybeTask();
  setInterval(()=>{settle();$('timerText').textContent=formatTime();renderPlayerClock();if(++saveTicks%10===0)persist();},100);
})();
