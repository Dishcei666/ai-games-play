(function () {
    'use strict';
    const PLAYABLE_BOARD_SIZES = [13, 15, 19];
    const playableBoardSize = size => size === 9 ? 15 : PLAYABLE_BOARD_SIZES.includes(size) ? size : 19;
    let boardSize = 19;
    const BLACK = 1, WHITE = 2, STORAGE_KEY = 'yijing-gomoku-stats-v2';
    const boardEl = document.getElementById('board'), statusText = document.getElementById('statusText'), statusDetail = document.getElementById('statusDetail'), turnHeading = document.getElementById('turnHeading'), turnSubheading = document.getElementById('turnSubheading'), turnOrb = document.getElementById('turnOrb'), moveCount = document.getElementById('moveCount'), turnCount = document.getElementById('turnCount'), aiState = document.getElementById('aiState'), roundBadge = document.getElementById('roundBadge'), historyList = document.getElementById('historyList'), timerText = document.getElementById('timerText'), blackLabel = document.getElementById('blackLabel'), whiteLabel = document.getElementById('whiteLabel'), toast = document.getElementById('toast'), thinkingText = document.getElementById('thinkingText'), searchStats = document.getElementById('searchStats'), thinkProgress = document.getElementById('thinkProgress');
    const modeSelect = document.getElementById('modeSelect'), sideSelect = document.getElementById('sideSelect'), difficulty = document.getElementById('difficulty'), boardSizeSelect = document.getElementById('boardSizeSelect'), resetBtn = document.getElementById('resetBtn'), undoBtn = document.getElementById('undoBtn'), hintBtn = document.getElementById('hintBtn'), pauseBtn = document.getElementById('pauseBtn'), resumeBtn = document.getElementById('resumeBtn'), soundBtn = document.getElementById('soundBtn'), themeBtn = document.getElementById('themeBtn');
    let cells = [], toastTimer, timerHandle, audioContext, clockRunning = false, playerTimer, playerClockStartedAt = null;
    const PLAYER_LIMIT_MS = 15000;
    const now = () => typeof performance === 'object' ? performance.now() : Date.now();
    const forbiddenToggle = document.getElementById('forbiddenToggle');
    const newGameDialog = document.getElementById('newGameDialog');
    const cancelNewGameBtn = document.getElementById('cancelNewGameBtn');
    let manualPaused = false, menuOpen = false, rulesOpen = false, storageWarning = false;
    let pendingNewGame = null;
    const GAME_KEY = 'ai-collection.gomoku.game.v1';
    const PREFERENCES_KEY = 'ai-games-gomoku-preferences-v1';
    const settings = { mode: 'ai', playerSide: 'black', difficulty: 'standard', boardSize: 19, rule: 'freestyle', sound: true, theme: 'light' };
    try {
        const saved = JSON.parse(localStorage.getItem(PREFERENCES_KEY) || '{}');
        if (typeof saved.sound === 'boolean') settings.sound = saved.sound;
        if (saved.theme === 'dark' || saved.theme === 'light') settings.theme = saved.theme;
        if (saved.mode === 'ai' || saved.mode === 'local') settings.mode = saved.mode;
        if (saved.playerSide === 'black' || saved.playerSide === 'white') settings.playerSide = saved.playerSide;
        if (saved.difficulty === 'casual' || saved.difficulty === 'standard' || saved.difficulty === 'sharp') settings.difficulty = saved.difficulty;
        settings.boardSize = playableBoardSize(saved.boardSize);
        if (saved.rule === 'freestyle' || saved.rule === 'renju') settings.rule = saved.rule;
    } catch {}
    boardSize = settings.boardSize;
    const stats = loadStats();
    const state = { grid: emptyBoard(), rule: settings.rule, turn: BLACK, gameOver: false, thinking: false, lastMove: null, winningCells: [], hint: null, history: [], startedAt: Date.now(), elapsed: 0, playerTimeRemainingMs: PLAYER_LIMIT_MS, playerClockVersion: 2, playerTimeouts: 0, round: 1, openingIndex: 0, gameId: 0, aiThought: '等待 Nova 思考', nodes: 0, cacheHits: 0, searchDepth: 0 };
    const engine = GomokuSearch.createClient({ fallback: NovaEngine.createEngine(), createWorker: typeof Worker === 'function' ? () => new Worker('ai-worker.js') : null });
    const directions = [[1,0],[0,1],[1,1],[1,-1]];

    function loadStats(){ const result={wins:0,losses:0,draws:0}; try { const saved=JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');for(const key of Object.keys(result))if(saved&&Number.isSafeInteger(saved[key])&&saved[key]>=0)result[key]=saved[key]; } catch {} return result; }
    function saveStats(){ try { localStorage.setItem(STORAGE_KEY, JSON.stringify(stats)); } catch {} }
    function emptyBoard(){ return Array.from({length:boardSize},()=>Array(boardSize).fill(0)); }
    function playerPiece(){ return settings.playerSide === 'black' ? BLACK : WHITE; }
    function aiPiece(){ return playerPiece() === BLACK ? WHITE : BLACK; }
    function isAiMode(){ return settings.mode === 'ai'; }
    function undoRestricted(){ return isAiMode() && settings.difficulty === 'sharp'; }
    function isAiTurn(){ return isAiMode() && state.turn === aiPiece(); }
    function pieceName(piece){ return piece === BLACK ? '黑子' : '白子'; }
    function coordinate(r,c){ return `${String.fromCharCode(65+c)}${r+1}`; }
    function formatTime(total){ const m = String(Math.floor(total/60)).padStart(2,'0'), s = String(total%60).padStart(2,'0'); return `${m}:${s}`; }

    function createGrid(){
      boardEl.innerHTML=''; cells=[];document.getElementById('boardSizeLabel').textContent=`${boardSize} × ${boardSize}`;
      boardEl.setAttribute('aria-rowcount',boardSize);boardEl.setAttribute('aria-colcount',boardSize);
      boardEl.style.setProperty('--board-size',boardSize);
      const ns='http://www.w3.org/2000/svg', grid=document.createElementNS(ns,'svg');
      grid.setAttribute('class','board-grid');grid.setAttribute('viewBox',`0 0 ${boardSize} ${boardSize}`);
      grid.setAttribute('aria-hidden','true');grid.setAttribute('focusable','false');
      // Grid tracks and SVG both span [0, boardSize]; every intersection is i + 0.5.
      for(let i=0;i<boardSize;i++){
        for(const vertical of [false,true]){
          const line=document.createElementNS(ns,'line'),position=i+.5,last=boardSize-.5;
          line.setAttribute('x1',vertical?position:.5);line.setAttribute('y1',vertical?.5:position);
          line.setAttribute('x2',vertical?position:last);line.setAttribute('y2',vertical?last:position);
          if(i===0||i===boardSize-1)line.setAttribute('class','edge');
          grid.appendChild(line);
        }
      }
      const starOffsets = boardSize === 13 ? [3, 6, 9] : boardSize === 19 ? [3, 9, 15] : [3, 7, 11];
      const center = Math.floor(boardSize / 2);
      for (const r of starOffsets) for (const c of starOffsets) {
        if (boardSize !== 19 && (r === center) !== (c === center)) continue;
        const star = document.createElementNS(ns, 'circle');
        star.setAttribute('cx', c + .5); star.setAttribute('cy', r + .5); star.setAttribute('r', '.065');
        grid.appendChild(star);
      }
      boardEl.appendChild(grid);
      for(let r=0;r<boardSize;r++) for(let c=0;c<boardSize;c++){
        const cell=document.createElement('button'); cell.className='cell'; cell.type='button'; cell.setAttribute('role','gridcell'); cell.setAttribute('aria-rowindex',r+1);cell.setAttribute('aria-colindex',c+1);cell.tabIndex=r===center&&c===center?0:-1;cell.dataset.row=r; cell.dataset.col=c; cell.innerHTML='<span class="stone"></span>'; cell.addEventListener('click',()=>handleCell(r,c)); cell.addEventListener('keydown',event=>moveBoardFocus(event,r,c));cell.addEventListener('focus',()=>cells.forEach(other=>{other.tabIndex=other===cell?0:-1;})); boardEl.appendChild(cell); cells.push(cell);
      }
    }
    function moveBoardFocus(event,r,c){
      if(paused()){event.preventDefault();return;}
      const steps={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]};
      if(event.key==='Home'||event.key==='End'){
        event.preventDefault();
        cells[r*boardSize+(event.key==='Home'?0:boardSize-1)].focus();
        return;
      }
      if(!steps[event.key])return;
      event.preventDefault();
      const [dr,dc]=steps[event.key],nextRow=Math.max(0,Math.min(boardSize-1,r+dr)),nextCol=Math.max(0,Math.min(boardSize-1,c+dc));
      cells[nextRow*boardSize+nextCol].focus();
    }
    function focusLastMove(){
      const target=state.lastMove||{r:boardCenter(),c:boardCenter()};
      cells[target.r*boardSize+target.c]?.focus({preventScroll:true});
    }
    function render(){
      boardEl.style.setProperty('--board-size',boardSize);
      boardEl.setAttribute('aria-label',`${boardSize}乘${boardSize}五子棋棋盘`);
      cells.forEach((cell,index)=>{ const r=Math.floor(index/boardSize),c=index%boardSize,stone=cell.firstElementChild; stone.className='stone'; if(state.grid[r][c]===BLACK)stone.classList.add('black'); if(state.grid[r][c]===WHITE)stone.classList.add('white'); if(state.lastMove?.r===r&&state.lastMove?.c===c)stone.classList.add('last'); if(state.winningCells.some(x=>x.r===r&&x.c===c))stone.classList.add('win'); if(state.hint?.r===r&&state.hint?.c===c&&!state.grid[r][c])stone.classList.add('hint'); cell.setAttribute('aria-label',`${coordinate(r,c)}${state.grid[r][c] ? '，'+pieceName(state.grid[r][c]) : ''}`); });
      const moves=state.history.filter(move=>!move.pass).length; moveCount.textContent=moves; turnCount.textContent=Math.floor(state.history.length/2)+1; roundBadge.textContent=`第 ${String(state.round).padStart(2,'0')} 局`; timerText.textContent=formatTime(state.elapsed); undoBtn.disabled=undoRestricted()||manualPaused||!moves||(isAiMode()&&!state.history.some(m=>!m.pass&&m.piece===playerPiece())); undoBtn.title=undoRestricted()?'极难模式不允许悔棋':isAiMode()?'撤回你上一手和 AI 的回应':'撤回上一手'; hintBtn.disabled=state.gameOver||state.thinking||paused(); thinkingText.textContent=state.aiThought; searchStats.textContent=`${state.nodes} 节点 · ${state.cacheHits} 命中`; renderThinking(); renderHistory(); renderScore(); renderLabels(); renderPlayerClock(); renderRuleSettings(); renderPause();
    }
    function renderLabels(){
      document.getElementById('aiMetric').hidden=!isAiMode(); if(isAiMode()){ const p=playerPiece(); blackLabel.textContent=p===BLACK?'你 · 黑子':'Nova · 黑子'; whiteLabel.textContent=p===WHITE?'你 · 白子':'Nova · 白子'; turnSubheading.textContent=`${state.turn===p?'你':'Nova'} · ${pieceName(state.turn)}`; } else { blackLabel.textContent='玩家 1 · 黑子'; whiteLabel.textContent='玩家 2 · 白子'; turnSubheading.textContent=`${pieceName(state.turn)} · ${state.turn===BLACK?'玩家 1':'玩家 2'}`; }
    }
    function renderHistory(){ if(!state.history.length){historyList.innerHTML='<span class="empty-history">棋局开始后会显示落子坐标</span>';return;} historyList.innerHTML=state.history.slice(-8).reverse().map((m,i)=>`<span class="move-chip ${i===0?'latest':''}"><b>#${m.no}</b>${pieceName(m.piece)} · ${m.pass?'无合法落点，让先':coordinate(m.r,m.c)}</span>`).join(''); }
    function renderScore(){ document.getElementById('wins').textContent=stats.wins; document.getElementById('losses').textContent=stats.losses; document.getElementById('draws').textContent=stats.draws; }
    function setStatus(title,detail,mode='human'){if(manualPaused&&!state.gameOver){title='棋局已暂停';detail='点击继续对局或按 P / Esc，计时与 AI 会继续。';mode='paused';} statusText.textContent=!isAiMode()&&title==='你的回合'?(state.turn===BLACK?'玩家 1 落子':'玩家 2 落子'):title; statusDetail.textContent=detail; turnHeading.textContent=mode==='paused'?'棋局已暂停':mode==='ai'?'Nova 思考中':mode==='done'?'本局已结束':settings.mode==='local'?`${pieceName(state.turn)} 回合`:'轮到你落子'; turnOrb.classList.toggle('white',state.turn===WHITE); aiState.textContent=mode==='paused'?'PAUSE':mode==='ai'?'THINK':mode==='done'?'DONE':'READY'; renderLabels(); }
    function showToast(message){ toast.textContent=message; toast.classList.add('show'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>toast.classList.remove('show'),2300); }
    function beep(kind='move'){ if(!settings.sound)return; try{audioContext ||= new (window.AudioContext||window.webkitAudioContext)(); if(audioContext.state==='suspended')audioContext.resume().catch(()=>{});const osc=audioContext.createOscillator(),gain=audioContext.createGain(); osc.type=kind==='win'?'triangle':'sine'; osc.frequency.value=kind==='win'?620:kind==='error'?180:340; gain.gain.setValueAtTime(.0001,audioContext.currentTime); gain.gain.exponentialRampToValueAtTime(kind==='win'?.08:.035,audioContext.currentTime+.01); gain.gain.exponentialRampToValueAtTime(.0001,audioContext.currentTime+.16); osc.connect(gain).connect(audioContext.destination); osc.start(); osc.stop(audioContext.currentTime+.17);}catch{} }
    function paused(){ return manualPaused || menuOpen || rulesOpen || Boolean(document.hidden) || pendingNewGame !== null || newGameDialog.open; }
    function renderPause(){
      const covered=manualPaused&&!state.gameOver;
      document.getElementById('pauseCover').hidden=!covered;
      document.getElementById('boardFrame').classList.toggle('is-paused',covered);
      boardEl.inert=covered;boardEl.setAttribute('aria-disabled',String(covered));
      pauseBtn.disabled=state.gameOver;pauseBtn.textContent=covered?'▷ 继续':'Ⅱ 暂停';pauseBtn.setAttribute('aria-pressed',String(covered));
    }
    function setPaused(value){
      if(state.gameOver||manualPaused===value||menuOpen||rulesOpen||document.hidden||pendingNewGame)return;
      checkPlayerDeadline();if(state.gameOver)return;
      manualPaused=value;if(value)state.hint=null;
      syncActivity();if(value)resumeBtn.focus();else focusLastMove();
    }
    function timedMode(){return isAiMode()&&settings.difficulty==='sharp';}
    function passIfBlocked(){
      if(state.gameOver||state.rule!=='renju'||state.turn!==BLACK)return false;
      const next=GomokuEngine.pass(state);if(!next)return false;
      pausePlayerClock();Object.assign(state,next);state.playerTimeRemainingMs=PLAYER_LIMIT_MS;state.hint=null;showToast('黑方无合法落点，本回合让先，由白方继续');return true;
    }
    function consumePlayerTime(){if(playerClockStartedAt!==null){const current=now();state.playerTimeRemainingMs=Math.max(0,state.playerTimeRemainingMs-Math.max(0,current-playerClockStartedAt));playerClockStartedAt=current;}}
    function renderPlayerClock(){
      const box=document.getElementById('playerClock');box.hidden=!timedMode();
      const seconds=(Math.ceil(state.playerTimeRemainingMs/100)/10).toFixed(1);
      document.getElementById('playerTimeLeft').innerHTML=`${seconds}<span> 秒</span>`;
      document.getElementById('playerTimeLeft').setAttribute('aria-label',`本手剩余 ${seconds} 秒`);
      box.classList.toggle('urgent',timedMode()&&!state.gameOver&&state.turn===playerPiece()&&state.playerTimeRemainingMs<=5000);
      box.classList.toggle('warned',timedMode()&&state.playerTimeouts>0);
      const warning=document.getElementById('playerTimeoutWarning');
      warning.hidden=!timedMode()||state.playerTimeouts!==1||state.gameOver;
      const warningText='⚠ 已用 1 次超时警告 · 本局再次超时将判负。';
      if(warning.textContent!==warningText)warning.textContent=warningText;
      document.getElementById('playerClockStatus').textContent=state.endReason==='timeout'?(state.playerClockVersion===1?'原规则超时结算':'第二次超时 · 本局判负'):state.gameOver?'本局已结束':paused()?'已暂停 · 保留剩余时间':isAiTurn()?'AI 思考中 · 不扣你的用时':state.playerTimeouts?'每手 15 秒 · 再次超时判负':'每手 15 秒 · 首次超时警告';
    }
    function pausePlayerClock(){consumePlayerTime();clearInterval(playerTimer);playerTimer=null;playerClockStartedAt=null;renderPlayerClock();}
    function timeoutTurn(){
      if(state.gameOver||!timedMode()||state.turn!==playerPiece())return false;
      pausePlayerClock();state.playerClockVersion=2;state.playerTimeouts=Math.min(2,state.playerTimeouts+1);
      if(state.playerTimeouts===1){
        state.playerTimeRemainingMs=PLAYER_LIMIT_MS;
        setStatus('首次超时，已警告','本手重新获得 15 秒；本局再次超时将判负。');
        showToast('首次超时警告：再给本手 15 秒，请及时落子');beep('error');
        syncPlayerClock();persistGame();return true;
      }
      Object.assign(state,GomokuEngine.forfeit(state,playerPiece(),'timeout'));state.playerTimeRemainingMs=0;cancelSearch();finish(aiPiece());persistGame();return true;
    }
    function checkPlayerDeadline(){consumePlayerTime();if(timedMode()&&!state.gameOver&&state.turn===playerPiece()&&state.playerTimeRemainingMs<=0)return timeoutTurn();return false;}
    function syncPlayerClock(){
      if(playerClockStartedAt!==null)return;
      if(!timedMode()||state.gameOver||paused()||isAiTurn()){renderPlayerClock();return;}
      if(checkPlayerDeadline())return;
      playerClockStartedAt=now();playerTimer=setInterval(()=>{if(!checkPlayerDeadline())renderPlayerClock();},100);renderPlayerClock();
    }
    function startClock(){stopClock();if(state.gameOver||paused())return;passIfBlocked();state.startedAt=Date.now()-state.elapsed*1000;clockRunning=true; timerHandle=setInterval(()=>{if(!state.gameOver&&!paused()){state.elapsed=Math.floor((Date.now()-state.startedAt)/1000); timerText.textContent=formatTime(state.elapsed);if(state.elapsed%5===0)persistGame();}},1000);syncPlayerClock(); }
    function stopClock(){ clearInterval(timerHandle);pausePlayerClock();if(clockRunning)state.elapsed=Math.floor((Date.now()-state.startedAt)/1000);clockRunning=false;timerText.textContent=formatTime(state.elapsed); }
    function persistGame(){if(checkPlayerDeadline())return;try{localStorage.setItem(GAME_KEY,GomokuEngine.serializeState(state,{...settings,paused:manualPaused,playerClockVersion:state.playerClockVersion,playerTimeouts:state.playerTimeouts,playerTimeRemainingMs:Math.ceil(state.playerTimeRemainingMs),elapsed:state.elapsed,round:state.round,openingIndex:state.openingIndex}));}catch(_){if(!storageWarning){storageWarning=true;showToast('当前棋局未能保存，请检查浏览器存储设置');}}}
    function restoreGame(){
      try{
        const text=localStorage.getItem(GAME_KEY);if(!text)return false;
        const {game,meta}=GomokuEngine.deserializeState(text);
        Object.assign(settings,{mode:meta.mode,playerSide:meta.playerSide,difficulty:meta.difficulty,boardSize:playableBoardSize(game.size),rule:game.rule});
        boardSize=settings.boardSize;
        if(game.size!==boardSize){
          // Keep the user's preferences and results, but never resume a retired board size.
          persistPreferences();showToast('9 × 9 棋盘已移除，已开始新的 15 × 15 对局；胜负记录保留');return false;
        }
        Object.assign(state,game,{elapsed:meta.elapsed,playerTimeRemainingMs:meta.playerTimeRemainingMs,playerClockVersion:meta.playerClockVersion,playerTimeouts:meta.playerTimeouts,round:meta.round,openingIndex:meta.openingIndex});
        manualPaused=meta.paused&&!game.gameOver;
        state.result=game.gameOver&&isAiMode()?(game.winner===0?'draws':game.winner===playerPiece()?'wins':'losses'):null;
        return true;
      }catch(_){showToast('旧棋局损坏或版本不兼容，已准备新局');return false;}
    }
    function cancelSearch(){state.gameId++;engine.cancel();state.thinking=false;}
    function syncActivity(){
      if(paused()){
        const wasThinking=state.thinking;stopClock();cancelSearch();
        if(wasThinking){state.aiThought='搜索已暂停，继续后重新计算';state.searchInfo=null;state.nodes=0;state.cacheHits=0;state.searchDepth=0;}
        persistGame();render();if(state.gameOver)showRestoredResult();else setStatus('棋局已暂停','返回棋盘后继续本机保存的棋局。','paused');
      }else{startClock();persistGame();render();if(!state.gameOver&&isAiTurn())queueAiTurn();else if(!state.gameOver)setStatus('继续棋局','棋局已保存在当前浏览器，可继续落子。');else showRestoredResult();}
    }
    function timeoutTitle(){return state.playerClockVersion===1?'原规则超时，Nova 获胜':'第二次超时，Nova 获胜';}
    function showRestoredResult(){setStatus(state.endReason==='timeout'?timeoutTitle():state.winner===0?'棋盘已满':`${pieceName(state.winner)} 获胜`,undoRestricted()?'本局已结束，极难模式不允许悔棋，可开始新局。':'本局已结束，可悔棋或开始新局。','done');}

    function countLine(r,c,dr,dc,piece){ let count=0,open=0,nr=r+dr,nc=c+dc; while(nr>=0&&nr<boardSize&&nc>=0&&nc<boardSize&&state.grid[nr][nc]===piece){count++;nr+=dr;nc+=dc;} if(nr>=0&&nr<boardSize&&nc>=0&&nc<boardSize&&!state.grid[nr][nc])open++; nr=r-dr;nc=c-dc; while(nr>=0&&nr<boardSize&&nc>=0&&nc<boardSize&&state.grid[nr][nc]===piece){count++;nr-=dr;nc-=dc;} if(nr>=0&&nr<boardSize&&nc>=0&&nc<boardSize&&!state.grid[nr][nc])open++; return {count:count+1,open}; }
    function boardCenter(){ return Math.floor(boardSize/2); }
    function countEmpty(){ let empty=0; for(let r=0;r<boardSize;r++)for(let c=0;c<boardSize;c++)if(!state.grid[r][c])empty++; return empty; }
    function isEndgame(){ return NovaEngine.isEndgame(countEmpty(),boardSize); }
    function phaseLabel(){ return isEndgame()?'残局精算':state.history.length<6?'开局布局':'中盘搜索'; }
    function candidateCells(){ const occupied=[]; for(let r=0;r<boardSize;r++)for(let c=0;c<boardSize;c++)if(state.grid[r][c])occupied.push({r,c}); if(!occupied.length)return[{r:boardCenter(),c:boardCenter()}]; const seen=new Set(),result=[]; occupied.forEach(({r,c})=>{for(let dr=-2;dr<=2;dr++)for(let dc=-2;dc<=2;dc++){const nr=r+dr,nc=c+dc,key=`${nr},${nc}`;if(nr>=0&&nr<boardSize&&nc>=0&&nc<boardSize&&!state.grid[nr][nc]&&!seen.has(key)){seen.add(key);result.push({r:nr,c:nc});}}}); return result; }
    function legalFor(move,piece=state.turn){return GomokuEngine.isLegalMove(state.grid,move.r,move.c,piece,settings.rule);}
    function legalCandidates(piece=state.turn){const near=candidateCells().filter(move=>legalFor(move,piece));if(near.length)return near;const all=[];for(let r=0;r<boardSize;r++)for(let c=0;c<boardSize;c++)if(!state.grid[r][c]&&legalFor({r,c},piece))all.push({r,c});return all;}
    function winningMove(piece,forPiece=state.turn){ for(const move of candidateCells()){if(!legalFor(move,forPiece))continue;const result=GomokuEngine.analyzeMove(state.grid,move.r,move.c,piece,settings.rule);if(result.legal&&result.winningCells.length)return move;} return null; }
    function patternValue(count,open){if(count>=5)return 1000000;if(!open)return 0;if(count===4&&open===2)return 120000;if(count===4&&open===1)return 18000;if(count===3&&open===2)return 4200;if(count===3&&open===1)return 700;if(count===2&&open===2)return 260;if(count===2&&open===1)return 55;return count===1&&open===2?8:1;}
    function moveScore(move,piece){ state.grid[move.r][move.c]=piece; let score=0; directions.forEach(([dr,dc])=>{const line=countLine(move.r,move.c,dr,dc,piece);score+=patternValue(line.count,line.open);}); state.grid[move.r][move.c]=0; const center=boardCenter()-Math.max(Math.abs(move.r-boardCenter()),Math.abs(move.c-boardCenter())); return score+center*7; }
    function makeMove(r,c,piece){if(checkPlayerDeadline())return false;const next=GomokuEngine.play(state,r,c,piece);if(!next)return false;pausePlayerClock();Object.assign(state,next);state.playerTimeRemainingMs=PLAYER_LIMIT_MS;state.hint=null;beep('move');render();syncPlayerClock();return true;}
    function handleCell(r,c){ if(state.gameOver||state.thinking||paused()||state.grid[r]?.[c]!==0)return; if(checkPlayerDeadline())return;if(isAiMode()&&state.turn!==playerPiece()){showToast('等 Nova 落子完成');beep('error');return;} const piece=state.turn,result=GomokuEngine.analyzeMove(state.grid,r,c,piece,settings.rule);if(!result.legal){showToast(`${result.reason}，请另选位置`);beep('error');return;}if(makeMove(r,c,piece))afterMove(r,c,piece); }
    function afterMove(r,c,piece){if(state.gameOver){finish(state.winner);persistGame();return;}passIfBlocked();persistGame();render();syncPlayerClock();if(isAiTurn())queueAiTurn(); else setStatus('你的回合',settings.mode==='local'?'轮到下一位玩家落子。':'寻找下一条开放线，别忘了留意 Nova 的封堵。','human'); }
    async function queueAiTurn(){
      if(state.thinking||state.gameOver||paused()||!isAiTurn())return;
      const token=state.gameId,piece=aiPiece();
      state.thinking=true;state.aiThought='检查必胜点、威胁与开局库';state.nodes=0;state.cacheHits=0;state.searchDepth=0;state.searchInfo=null;
      setStatus('Nova 正在计算','正在分析局面；可随时重新开始或切换棋盘。','ai');render();
      const cancelled=()=>token!==state.gameId||state.gameOver||paused();
      try {
        await new Promise(resolve=>setTimeout(resolve,30));if(cancelled())return;
        const result=await engine.search({grid:state.grid,piece,rule:settings.rule,difficulty:settings.difficulty,openingIndex:state.openingIndex,cancelled,onProgress:info=>{if(!cancelled())updateThinking(info);}});
        if(cancelled())return;if(!result)throw new Error('Search returned no result');
        state.thinking=false;updateThinking(result);
        aiState.textContent=result.source==='BOOK'?'BOOK':result.source==='VCF'?'VCF':result.source==='VCT'?'VCT':result.source==='TACTIC'?'TACTIC':'SEARCH';
        if(!result.move){if(passIfBlocked()){persistGame();render();syncPlayerClock();setStatus('黑方无合法落点，已让先','轮到白方继续落子。');return;}throw new Error('Search returned no legal move on an unfinished board');}
        const {r,c}=result.move;
        if(state.grid[r][c])throw new Error('Search returned an occupied cell');
        if(!makeMove(r,c,piece))throw new Error('Search returned an illegal move');afterMove(r,c,piece);focusLastMove();
      }catch(error){
        if(cancelled()||error.name==='AbortError')return;
        console.error(error);state.thinking=false;state.aiThought='搜索异常，本手使用基础战术评估';renderThinking();
        const move=winningMove(piece)||winningMove(3-piece)||legalCandidates(piece).sort((a,b)=>moveScore(b,piece)-moveScore(a,piece))[0];
        if(move&&makeMove(move.r,move.c,piece)){afterMove(move.r,move.c,piece);focusLastMove();}else if(!state.gameOver&&passIfBlocked()){persistGame();render();syncPlayerClock();setStatus('黑方无合法落点，已让先','轮到白方继续落子。');}
      }
    }
    function updateThinking(info){state.searchInfo=info;state.aiThought=info.message;state.nodes=info.nodes;state.cacheHits=info.cacheHits;state.searchDepth=info.depth;renderThinking();}
    function renderThinking(){
      const info=state.searchInfo;
      document.getElementById('boardThinking').hidden=!state.thinking||!isAiTurn()||paused()||state.gameOver;
      const stageNames={prepare:'准备候选',vcf:'VCF',vct:'VCT',opponent:'对手威胁',defense:'防守验真',search:'普通搜索','leaf-vcf':'叶端 VCF'};
      const stage=stageNames[info?.searchStage]||'分析局面';
      document.getElementById('boardThinkingText').textContent='AI Thinking...';
      thinkingText.textContent=state.aiThought;
      const proofStatus=info?.forcedLine?' · 根证书验真通过':info?.certificateStatus==='unknown'?' · 证书验真未完成':' · 无已验证根证书';
      searchStats.textContent=info?`${stage} · 普通搜索完成 ${info.depth} / ${info.targetDepth} 层 · ${info.nodes.toLocaleString()} 节点 · ${info.cacheHits} 缓存命中 · ${info.cutoffs} 剪枝 · ${info.elapsed} ms${info.forcedLine&&Number.isInteger(info.tacticalDepth)?` · 战术证明 ${info.tacticalDepth} 次进攻`:''}${proofStatus}`:'搜索深度 / 节点 / 缓存 / 用时';
      document.getElementById('searchCandidate').textContent=info?.move?`${state.thinking?'当前候选':'本次选择'}：${coordinate(info.move.r,info.move.c)} · ${info.source==='BOOK'?'开局库':info.source==='TACTIC'?'战术检测':info.source==='VCF'?'VCF 强制线':info.source==='VCT'?'VCT 连续威胁':'Minimax + Alpha-Beta'}`:'分析数据来自实际搜索，局面评分并非胜率。';
      thinkProgress.parentElement.classList.toggle('is-thinking',state.thinking);
      thinkProgress.style.width=state.thinking?'35%':info?'100%':'0%';
      thinkingText.parentElement.parentElement.classList.toggle('is-thinking',state.thinking);
    }
    function finish(winner){
      state.gameOver=true;manualPaused=false;state.result=isAiMode()?(winner===0?'draws':winner===playerPiece()?'wins':'losses'):null;
      stopClock();
      if(state.result)stats[state.result]++;
      if(state.endReason==='timeout'){setStatus(timeoutTitle(),'极难每手 15 秒，本局第二次超时判负，不允许悔棋。开始新局可重置警告。','done');showToast('本局第二次超时，判负');}
      else if(winner===0){setStatus('棋盘已满','这一局势均力敌，重新开一局再战。','done');showToast('和棋，棋盘已经没有空位');}
      else if(!isAiMode()){setStatus(`${pieceName(winner)} 获胜`,'五子连成，点击新对局再来一局。','done');showToast(`${pieceName(winner)} 完成五连`);}
      else if(winner===playerPiece()){setStatus('你赢下了这一局','漂亮的连续五子，下一局继续保持节奏。','done');showToast('五子连成，恭喜获胜！');}
      else{setStatus('Nova 拿下这一局','试着先控制中心与开放线。','done');showToast('Nova 完成五连');}
      beep('win');saveStats();render();
    }
    function resetGame(increment=true){ stopClock();cancelSearch();manualPaused=false;Object.assign(state,GomokuEngine.createGame(boardSize,settings.rule));state.playerTimeRemainingMs=PLAYER_LIMIT_MS;state.playerClockVersion=2;state.playerTimeouts=0;state.openingIndex++;state.result=null;state.hint=null;state.elapsed=0;state.nodes=0;state.cacheHits=0;state.searchDepth=0;state.aiThought=isAiMode()?'等待 Nova 思考':'双人模式 · 无 AI 搜索';state.searchInfo=null;engine.clear();if(increment)state.round++;startClock();persistGame();render();setStatus('你的回合',settings.mode==='local'?'玩家 1 使用黑子先行。':'找到连续五子，先手赢下这一局。','human');focusLastMove(); if(isAiMode()&&playerPiece()===WHITE)queueAiTurn(); }
    function rebuildFromHistory(){Object.assign(state,GomokuEngine.replay(boardSize,state.history,settings.rule));state.playerTimeRemainingMs=PLAYER_LIMIT_MS;state.playerClockVersion=2;state.playerTimeouts=Math.min(1,state.playerTimeouts);state.hint=null;state.thinking=false;persistGame();render();setStatus(isAiMode()?'你的回合':'下一位玩家回合','悔棋完成，可以重新规划这一手。','human');if(isAiTurn())queueAiTurn(); }
    function undo(){
      if(undoRestricted()){showToast('极难模式不允许悔棋');return;}
      if(paused())return;
      if(!state.history.length||(isAiMode()&&!state.history.some(m=>!m.pass&&m.piece===playerPiece())))return;
      checkPlayerDeadline();
      stopClock();if(state.result){stats[state.result]=Math.max(0,stats[state.result]-1);saveStats();state.result=null;}
      const playerLast=state.history.findLastIndex(move=>!move.pass&&move.piece===playerPiece());
      const remove=isAiMode()?state.history.length-playerLast:state.history.at(-1).pass?Math.min(2,state.history.length):1;
      cancelSearch();state.history.splice(-remove,remove);state.searchInfo=null;state.aiThought='悔棋完成，等待下一手';rebuildFromHistory();startClock();renderThinking();showToast(`已撤回 ${remove} 手`);
    }
    function hint(){ if(state.gameOver||state.thinking||paused()){showToast('等本局恢复后再查看提示');return;} if(checkPlayerDeadline())return;if(isAiMode()&&state.turn!==playerPiece()){showToast('请等 Nova 落子后再看提示');return;} const move=winningMove(state.turn)||winningMove(state.turn===BLACK?WHITE:BLACK)||legalCandidates().sort((a,b)=>moveScore(b,state.turn)-moveScore(a,state.turn))[0];if(!move){showToast('当前没有可提示的合法落点');return;}state.hint=move;render();showToast(`即时参考：${coordinate(move.r,move.c)}，按一手战术与局部棋形建议，不保证最优。`); }
    function syncSettingControls() {
      modeSelect.value = settings.mode;
      sideSelect.value = settings.playerSide;
      difficulty.value = settings.difficulty;
      boardSizeSelect.value = String(settings.boardSize);
      forbiddenToggle.checked = settings.rule === 'renju';
      sideSelect.disabled = difficulty.disabled = settings.mode === 'local';
      renderSettingButtons();
    }
    function requestNewGame(action, description) {
      if (pendingNewGame || menuOpen || rulesOpen || document.hidden || newGameDialog.open) return;
      checkPlayerDeadline();
      pendingNewGame = { action, trigger: document.activeElement };
      document.getElementById('newGameDescription').textContent = description;
      newGameDialog.showModal();
      syncActivity();
      cancelNewGameBtn.focus();
    }
    function finishNewGame(confirmed) {
      const pending = pendingNewGame;
      if (!pending) return;
      pendingNewGame = null;
      if (newGameDialog.open) newGameDialog.close();
      if (confirmed) pending.action();
      else {
        syncActivity();
        pending.trigger?.focus?.({ preventScroll: true });
      }
    }
    function requestRestart() {
      requestNewGame(() => { resetGame(); showToast('新棋局已准备好'); }, '开始新局会清除当前棋盘与本局用时。本机战绩会保留。');
    }
    function applySettings() {
      const next = {
        mode: modeSelect.value, playerSide: sideSelect.value, difficulty: difficulty.value,
        boardSize: playableBoardSize(Number(boardSizeSelect.value)), rule: forbiddenToggle.checked ? 'renju' : 'freestyle'
      };
      syncSettingControls();
      if (Object.keys(next).every(key => next[key] === settings[key])) return;
      requestNewGame(() => {
        Object.assign(settings, next);
        if (boardSize !== next.boardSize) {
          boardSize = next.boardSize;
          createGrid();
        }
        syncSettingControls();
        resetGame(false);
        persistPreferences();
        showToast('已按新设置开始对局');
      }, '切换对局设置会结束当前进度并开始新局。本机战绩会保留。');
    }
    function renderRuleSettings(){renderSettingButtons();document.getElementById('ruleSummary').textContent=settings.rule==='renju'?'黑方禁三三、四四、长连；恰好五连优先获胜。':'自由规则：双方五连及以上获胜。';document.getElementById('difficultyNote').textContent=!isAiMode()?'本地双人：双方不限时。':settings.difficulty==='sharp'?'极难：玩家每手最多 15 秒，首次超时警告、本局再次超时判负；不允许悔棋，AI 最多思考 15 秒。':settings.difficulty==='standard'?'进阶：与极难采用相同 AI 策略，最多思考 15 秒；玩家不限时。':'入门：玩家不限时；AI 最多思考 15 秒。';}
    function persistPreferences(){try{localStorage.setItem(PREFERENCES_KEY,JSON.stringify({mode:settings.mode,playerSide:settings.playerSide,difficulty:settings.difficulty,boardSize:settings.boardSize,rule:settings.rule,sound:settings.sound,theme:settings.theme}));}catch{}}
    function renderPreferences(){
      document.documentElement.dataset.theme=settings.theme;
      themeBtn.textContent=settings.theme==='dark'?'浅色主题':'深色主题';
      themeBtn.setAttribute('aria-pressed',settings.theme==='dark');
      soundBtn.textContent=settings.sound?'音效：开':'音效：关';
      soundBtn.setAttribute('aria-pressed',settings.sound);
      document.querySelector('meta[name="theme-color"]').content=settings.theme==='dark'?'#232720':'#f1efe7';
    }
    function toggleSound(){settings.sound=!settings.sound;renderPreferences();persistPreferences();showToast(settings.sound?'音效已开启':'音效已静音');}
    function toggleTheme(){settings.theme=settings.theme==='dark'?'light':'dark';renderPreferences();persistPreferences();}
    function keyboard(e){if(e.altKey||e.ctrlKey||e.metaKey||menuOpen||document.hidden||e.target.matches('summary,input,select,textarea,[contenteditable="true"]')||document.querySelector('dialog[open]'))return;const key=e.key.toLowerCase();if((key==='p'||key==='escape')&&!e.repeat){e.preventDefault();setPaused(!manualPaused);return;}if(key==='n'&&!e.repeat)requestRestart();if(key==='u')undo();if(key==='h')hint();if(key==='m')toggleSound();}

    const rulesDialog=document.getElementById('rulesDialog');
    document.getElementById('rulesBtn').addEventListener('click',()=>{rulesDialog.showModal();rulesOpen=true;syncActivity();});
    document.getElementById('closeRulesBtn').addEventListener('click',()=>{rulesDialog.close();rulesOpen=false;syncActivity();});
    rulesDialog.addEventListener('close',()=>{if(rulesOpen){rulesOpen=false;syncActivity();}});
    document.addEventListener('collection-menu-change',event=>{menuOpen=Boolean(event.detail?.open);syncActivity();});
    document.addEventListener('visibilitychange',syncActivity);
    window.addEventListener('pagehide',()=>{stopClock();cancelSearch();persistGame();});
    window.addEventListener('pageshow',event=>{if(event.persisted)syncActivity();});
    rulesDialog.addEventListener('click',event=>{if(event.target===rulesDialog){const box=rulesDialog.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)rulesDialog.close();}});
    pauseBtn.addEventListener('click',()=>setPaused(!manualPaused));resumeBtn.addEventListener('click',()=>setPaused(false));
    const settingButtons=[[modeSelect,['ai','local']],[sideSelect,['black','white']],[difficulty,['casual','standard','sharp']]];
    function renderSettingButtons(){
      for(const [control,values] of settingButtons)for(const value of values){
        const button=document.getElementById(control.getAttribute('id')+'-'+value);
        button.setAttribute('aria-pressed',String(control.value===value));
        button.disabled=control.disabled;
      }
    }
    for(const [control,values] of settingButtons)for(const value of values){
      document.getElementById(control.getAttribute('id')+'-'+value).addEventListener('click',()=>{
        if(control.disabled||control.value===value)return;
        control.value=value;applySettings();
      });
    }
    cancelNewGameBtn.addEventListener('click', () => finishNewGame(false));
    document.getElementById('confirmNewGameBtn').addEventListener('click', () => finishNewGame(true));
    newGameDialog.addEventListener('cancel', event => { event.preventDefault(); finishNewGame(false); });
    newGameDialog.addEventListener('close', () => { if (!newGameDialog.open) finishNewGame(false); });
    resetBtn.addEventListener('click',requestRestart); undoBtn.addEventListener('click',undo); hintBtn.addEventListener('click',hint); soundBtn.addEventListener('click',toggleSound); themeBtn.addEventListener('click',toggleTheme); [modeSelect,sideSelect,difficulty,boardSizeSelect,forbiddenToggle].forEach(el=>el.addEventListener('change',applySettings)); window.addEventListener('keydown',keyboard);const restored=restoreGame(); renderPreferences(); syncSettingControls(); createGrid(); renderScore();if(restored){startClock();render();if(manualPaused)resumeBtn.focus();else focusLastMove();if(state.gameOver)showRestoredResult();else{setStatus('继续上次棋局','棋盘和用时已恢复，离开页面的时间不计入对局。');if(isAiTurn())queueAiTurn();}}else resetGame(false);
})();
