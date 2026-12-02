(function () {
  'use strict';
  const E = window.XiangqiEngine, AI = window.XiangqiAI, $ = id => document.getElementById(id);
  const NAMES = { rK:'帅',rA:'仕',rE:'相',rH:'马',rR:'车',rC:'炮',rP:'兵',bK:'将',bA:'士',bE:'象',bH:'马',bR:'车',bC:'炮',bP:'卒' };
  const REASONS = { checkmate:'将死，对方已无法化解将军。',stalemate:'困毙，对方已无合法走法。','perpetual-check':'连续长将，按本局规则判负。',repetition:'三次出现相同局面，本局和棋。','no-capture':'连续 120 半步（双方各 60 步）没有吃子，本局和棋。',resignation:'一方认输，本局结束。',timeout:'本局第二次超时，按极难规则判负。','双方均无进攻子力':'双方均无车马炮兵等进攻子力，本局立即判和。' };
  const LEVELS = {easy:'入门',medium:'进阶',hard:'极难'}, KEY='ai-collection.xiangqi.game.v1', STATS_KEY='ai-collection.xiangqi.stats.v1';
  const defaults = {mode:'ai',playerSide:'red',difficulty:'medium',highlight:true,thinkingTime:'deep'};
  let game=E.createGame(), config={...defaults}, pending={...defaults}, elapsed={red:0,black:0}, paused=false, flipped=false, selected=-1, focused=81, replayIndex=null, hint=null, thinking='', generation=0, controller=null, lastTick=performance.now(), sessionId=makeId(), confirmAction=null, message='', lastAnalysis=null, collectionMenuOpen=false, aiBlocked=false, saveAvailable=true;
  let stats={wins:0,losses:0,draws:0,easy:{w:0,l:0,d:0},medium:{w:0,l:0,d:0},hard:{w:0,l:0,d:0},recorded:[]};
  const PLAYER_LIMIT_MS = 15000;
  let playerClock = freshPlayerClock();
  const cellButtons=[];
  let pendingMotion=null;
  const moveEffects=new Set();
  const replayAnalyzer=window.XiangqiReplayAnalysis.create((position,options)=>AI.chooseMove(position,{...options,thinkingTime:config.thinkingTime}));
  let replayAnalysis=null, replayAnalysisError='';
  function makeId(){return Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,9);}
  function opposite(side){return side==='red'?'black':'red';}
  function sideName(side){return side==='red'?'红方':'黑方';}
  function timeText(ms){const s=Math.floor(ms/1000);return Math.floor(s/60).toString().padStart(2,'0')+':'+(s%60).toString().padStart(2,'0');}
  function normalizeConfig(value){return value && ['ai','local'].includes(value.mode) && ['red','black'].includes(value.playerSide) && Object.hasOwn(LEVELS,value.difficulty) && typeof value.highlight==='boolean' && (value.thinkingTime===undefined||['normal','deep'].includes(value.thinkingTime)) ? {mode:value.mode,playerSide:value.playerSide,difficulty:value.difficulty,highlight:value.highlight,thinkingTime:value.difficulty==='easy'?'normal':'deep'} : null;}
  function hasDialog(){return !!document.querySelector('dialog[open]');}
  function running(){return game.status==='playing' && !paused && replayIndex===null && !document.hidden && !collectionMenuOpen && !hasDialog();}
  function freshPlayerClock() {
    return { version: 1, remainingMs: PLAYER_LIMIT_MS, timeouts: 0 };
  }
  function timedMode() { return config.mode === 'ai' && config.difficulty === 'hard'; }
  function restorePlayerClock(value, position, settings) {
    if (value === undefined && position.reason !== 'timeout') return freshPlayerClock();
    if (!value || value.version !== 1 || !Number.isInteger(value.remainingMs) || value.remainingMs < 0 || value.remainingMs > PLAYER_LIMIT_MS || !Number.isInteger(value.timeouts) || value.timeouts < 0 || value.timeouts > 2) throw Error('invalid player clock');
    const timed = settings.mode === 'ai' && settings.difficulty === 'hard';
    if (!timed && (value.timeouts !== 0 || value.remainingMs !== PLAYER_LIMIT_MS)) throw Error('unexpected player clock');
    if (position.reason === 'timeout') {
      if (!timed || value.timeouts !== 2 || value.remainingMs !== 0 || position.forfeitedBy !== settings.playerSide) throw Error('invalid timeout result');
    } else if (value.timeouts === 2) throw Error('unsettled timeout result');
    return { version: 1, remainingMs: value.remainingMs, timeouts: value.timeouts };
  }
  function renderPlayerClock() {
    $('playerClock').hidden = !timedMode();
    const seconds = (Math.ceil(playerClock.remainingMs / 100) / 10).toFixed(1);
    $('playerTimeLeft').textContent = seconds;
    $('playerTimeLeft').setAttribute('aria-label', '本手剩余 ' + seconds + ' 秒');
    $('playerClock').classList.toggle('urgent', timedMode() && game.status === 'playing' && game.turn === config.playerSide && playerClock.remainingMs <= 5000);
    $('playerTimeoutWarning').hidden = !timedMode() || playerClock.timeouts !== 1 || game.status !== 'playing';
    $('playerClockStatus').textContent = game.reason === 'timeout' ? '第二次超时 · 本局判负' : game.status !== 'playing' ? '本局已结束' : !running() ? '已暂停 · 保留剩余时间' : game.turn !== config.playerSide ? 'AI 思考中 · 不扣你的用时' : playerClock.timeouts ? '每手 15 秒 · 再次超时判负' : '每手 15 秒 · 首次超时警告';
    $('boardThinking').hidden = thinking !== 'move' || !running();
  }
  function timeoutTurn() {
    if (!timedMode() || game.status !== 'playing' || game.turn !== config.playerSide) return false;
    cancelAI();
    selected = -1;
    hint = null;
    playerClock.timeouts++;
    if (playerClock.timeouts === 1) {
      playerClock.remainingMs = PLAYER_LIMIT_MS;
      message = '首次超时警告，本手重新获得 15 秒。本局再次超时将判负。';
      render();
      persist();
    } else {
      game = E.forfeit(game, config.playerSide);
      message = REASONS.timeout;
      finish();
    }
    return true;
  }
  function settleClock(beforeHide = false) {
    const now = performance.now();
    const active = running() || beforeHide && game.status === 'playing' && !paused && replayIndex === null && !collectionMenuOpen && !hasDialog();
    const delta = Math.max(0, now - lastTick);
    lastTick = now;
    if (!active) return false;
    elapsed[game.turn] += delta;
    if (!timedMode() || game.turn !== config.playerSide) return false;
    playerClock.remainingMs = Math.max(0, playerClock.remainingMs - delta);
    return playerClock.remainingMs <= 0 && timeoutTurn();
  }
  function persist(){settleClock();try{localStorage.setItem(KEY,JSON.stringify({version:1,game,config,pending:config,elapsed,paused,flipped,sessionId,playerClock:{...playerClock,remainingMs:Math.ceil(playerClock.remainingMs)}}));localStorage.setItem(STATS_KEY,JSON.stringify(stats));}catch(_){saveAvailable=false;} $('saveStatus').textContent=saveAvailable?'进度自动保存，仅存当前浏览器。':'浏览器未允许保存，本局仍可继续。';}
  function restore(){let failed=false;try{const rawStats=localStorage.getItem(STATS_KEY);if(rawStats){const s=JSON.parse(rawStats);const bucket=v=>v&&['w','l','d'].every(k=>Number.isSafeInteger(v[k])&&v[k]>=0)?{w:v.w,l:v.l,d:v.d}:{w:0,l:0,d:0};if(s&&['wins','losses','draws'].every(k=>Number.isSafeInteger(s[k])&&s[k]>=0)&&Array.isArray(s.recorded))stats={wins:s.wins,losses:s.losses,draws:s.draws,easy:bucket(s.easy),medium:bucket(s.medium),hard:bucket(s.hard),recorded:s.recorded.filter(v=>typeof v==='string').slice(-100)};}
    const raw=localStorage.getItem(KEY);if(raw){if(raw.length>3000000)throw Error('large');const save=JSON.parse(raw);if(save.version!==1||!E.validateGame(save.game)||!(save.game.history.length?save.game.history[0].board:save.game.board).every((piece,index)=>piece===E.initialBoard()[index])||!normalizeConfig(save.config)||!normalizeConfig(save.pending)||!save.elapsed||!['red','black'].every(k=>Number.isFinite(save.elapsed[k])&&save.elapsed[k]>=0&&save.elapsed[k]<1e12)||typeof save.sessionId!=='string'||typeof save.paused!=='boolean'||typeof save.flipped!=='boolean')throw Error('invalid');playerClock=restorePlayerClock(save.playerClock,save.game,normalizeConfig(save.config));game=save.game;config=normalizeConfig(save.config);pending={...config};elapsed={red:save.elapsed.red,black:save.elapsed.black};paused=save.paused;flipped=save.flipped;sessionId=save.sessionId;message='已恢复上次棋局。';}}catch(_){failed=true;game=E.createGame();config={...defaults};pending={...defaults};elapsed={red:0,black:0};paused=false;flipped=false;sessionId=makeId();}if(failed){playerClock=freshPlayerClock();}lastTick=performance.now();if(failed)message='存档不兼容或完整性检查未通过，已为你开启新局。';}
  function displayIndex(index){return flipped?89-index:index;}
  function actualIndex(index){return flipped?89-index:index;}
  function visibleBoard(){if(replayIndex===null)return game.board;const b=E.initialBoard();for(const m of game.moves.slice(0,replayIndex)){b[m.to]=b[m.from];b[m.from]=null;}return b;}
  function makeBoard(){for(let r=0;r<10;r++){const row=document.createElement('div');row.className='board-row';row.setAttribute('role','row');row.setAttribute('aria-rowindex',r+1);for(let c=0;c<9;c++){const button=document.createElement('button');button.className='square';button.type='button';button.setAttribute('role','gridcell');button.setAttribute('aria-colindex',c+1);button.dataset.display=String(r*9+c);button.addEventListener('click',()=>selectCell(actualIndex(r*9+c)));row.appendChild(button);cellButtons.push(button);} $('xiangqiBoard').appendChild(row);}drawLines();}
  function drawLines(){let svg='<g transform="translate(0 40)"><g fill="none" stroke="currentColor" stroke-width="1.5">';for(let r=0;r<10;r++)svg+=`<path d="M50 ${50+r*100}H850"/>`;svg+='<path stroke-width="2.5" d="M50 50V950H850V50Z"/>';for(let c=1;c<8;c++)svg+=`<path d="M${50+c*100} 50V450M${50+c*100} 550V950"/>`;svg+='<path d="M350 50L550 250M550 50L350 250M350 750L550 950M550 750L350 950"/>';
    for(const [r,c] of [[2,1],[2,7],[7,1],[7,7],[3,0],[3,2],[3,4],[3,6],[3,8],[6,0],[6,2],[6,4],[6,6],[6,8]])for(const [dx,dy] of [[-1,-1],[1,-1],[-1,1],[1,1]]){if(c===0&&dx<0||c===8&&dx>0)continue;const x=50+c*100,y=50+r*100;svg+=`<path d="M${x+dx*12} ${y+dy*27}V${y+dy*12}H${x+dx*27}"/>`;}
    svg+='</g><g fill="currentColor" font-family="KaiTi,STKaiti,serif" font-size="48" letter-spacing="12" text-anchor="middle"><text x="265" y="517">楚河</text><text x="660" y="517">汉界</text></g><g fill="currentColor" font-family="Microsoft YaHei,system-ui,sans-serif" font-size="23" text-anchor="middle">';for(let c=0;c<9;c++){svg+=`<text x="${50+c*100}" y="-2">${flipped?['一','二','三','四','五','六','七','八','九'][c]:c+1}</text><text x="${50+c*100}" y="1018">${flipped?9-c:['九','八','七','六','五','四','三','二','一'][c]}</text>`;}svg+='</g></g>';$('boardLines').innerHTML=svg;
  }
  function moveText(m,board){if(m&&m.notation)return String(m.notation);const i=m?game.moves.indexOf(m):-1;const b=board||i>=0&&game.history[i]&&game.history[i].board||null;return b&&m&&m.piece?E.notation(b,m):(m&&NAMES[m.piece]||'');}
  function viewLastMove(){const n=replayIndex===null?game.moves.length:replayIndex;return n?game.moves[n-1]:null;}
  function clearMoveEffects(){pendingMotion=null;for(const effect of moveEffects){effect.animation.cancel();effect.cleanup();}moveEffects.clear();}
  function prepareMoveMotion(move){clearMoveEffects();pendingMotion=move;}
  function animateMove(move){
    if(!move||replayIndex!==null||paused||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
    const from=cellButtons[displayIndex(move.from)],to=cellButtons[displayIndex(move.to)],piece=to.querySelector('.piece');
    if(!piece?.animate||!from.getBoundingClientRect)return;
    const a=from.getBoundingClientRect(),b=to.getBoundingClientRect();
    const track=(animation,cleanup)=>{const effect={animation,cleanup};moveEffects.add(effect);animation.onfinish=()=>{cleanup();moveEffects.delete(effect);};};
    to.style.zIndex='6';
    track(piece.animate([{transform:`translate(${a.left-b.left}px, ${a.top-b.top}px)`},{transform:'translate(0, 0)'}],{duration:150,easing:'cubic-bezier(.2,.7,.3,1)'}),()=>{to.style.zIndex='';});
    if(move.captured){
      const ghost=document.createElement('span'),d=displayIndex(move.to);
      ghost.className='piece capture-ghost '+E.pieceSide(move.captured);ghost.textContent=NAMES[move.captured];ghost.setAttribute('aria-hidden','true');
      ghost.style.left=((d%9+.5)/9*100)+'%';ghost.style.top=((Math.floor(d/9)+.5)/10*100)+'%';$('xiangqiBoard').appendChild(ghost);
      track(ghost.animate([{opacity:1,transform:'translate(-50%, -50%) scale(1)'},{opacity:0,transform:'translate(-50%, -50%) scale(.8)'}],{duration:260,easing:'ease-out'}),()=>ghost.remove());
    }
  }
  function renderBoard(){const b=visibleBoard(),last=viewLastMove(),legal=selected>=0&&replayIndex===null&&game.status==='playing'?E.getLegalMovesFrom(b,selected):[],targets=new Set(legal.map(m=>m.to));const checkSide=replayIndex===null?game.turn:replayIndex%2?'black':'red',checked=E.isInCheck(b,checkSide);
    for(let d=0;d<90;d++){const i=actualIndex(d),el=cellButtons[d],p=b[i];const changed=el.dataset.piece!==(p||'');if(changed){el.textContent='';el.dataset.piece=p||'';}el.className='square'+(i===selected?' selected':'')+(config.highlight&&targets.has(i)?p?' attackable':' legal':'')+(last&&last.from===i?' last-from':'')+(last&&last.to===i?' last-to':'')+(checked&&p===(checkSide==='red'?'rK':'bK')?' in-check':'')+(hint&&hint.from===i?' hint-from':'')+(hint&&hint.to===i?' hint-to':'');el.tabIndex=i===focused?0:-1;el.setAttribute('aria-selected',i===selected?'true':'false');el.setAttribute('aria-label',`${Math.floor(i/9)+1} 行 ${i%9+1} 列，${p?sideName(E.pieceSide(p))+NAMES[p]:'空位'}${targets.has(i)?p?'，可攻击':'，可落子':''}`);if(p&&changed){const piece=document.createElement('span');piece.className='piece '+E.pieceSide(p);piece.setAttribute('aria-hidden','true');piece.textContent=NAMES[p];el.appendChild(piece);}}
    $('xiangqiBoard').setAttribute('aria-label',`9 列 10 行中国象棋棋盘，${flipped?'黑方':'红方'}在下`);let overlay='';if(last){const f=displayIndex(last.from),t=displayIndex(last.to);const x1=50+f%9*100,y1=50+Math.floor(f/9)*100,x2=50+t%9*100,y2=50+Math.floor(t/9)*100;overlay=`<defs><marker id="moveArrow" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="#997b39"/></marker></defs><path d="M${x1} ${y1}L${x2} ${y2}" stroke="#997b39" stroke-width="4" stroke-dasharray="8 7" opacity=".55" fill="none" marker-end="url(#moveArrow)"/>`;} $('moveOverlay').innerHTML=overlay;const motion=pendingMotion;pendingMotion=null;animateMove(motion);
  }
  function renderRecords(){const list=$('moveList');list.textContent='';if(!game.moves.length){const p=document.createElement('p');p.className='empty-record';p.textContent='棋局的故事，从第一步开始。';list.appendChild(p);}for(let i=0;i<game.moves.length;i+=2){const row=document.createElement('div');row.className='move-record';const num=document.createElement('span');num.textContent=String(i/2+1)+'.';row.appendChild(num);for(let j=i;j<Math.min(i+2,game.moves.length);j++){const m=game.moves[j],button=document.createElement('button');button.type='button';button.textContent=moveText(m)+(m.check?' +':'');button.className=(j%2===0?'red-move':'black-move')+((replayIndex===null?game.moves.length:replayIndex)===j+1?' current':'');button.setAttribute('aria-label',`回看第 ${j+1} 手，${sideName(m.side||E.pieceSide(m.piece))}${moveText(m)}`);button.addEventListener('click',()=>enterReplay(j+1));row.appendChild(button);}list.appendChild(row);} $('recordCount').textContent=game.moves.length+' 手';const shown=replayIndex===null?game.moves:game.moves.slice(0,replayIndex);for(const s of ['red','black'])$(s+'Captured').textContent=shown.filter(m=>(m.side||E.pieceSide(m.piece))===s&&m.captured).map(m=>NAMES[m.captured]).join(' ')||'—';}
  function renderSettings() {
    for (const [attribute, key] of [['mode','mode'], ['side','playerSide'], ['level','difficulty']]) {
      for (const button of document.querySelectorAll('[data-' + attribute + ']')) {
        button.setAttribute('aria-pressed', String(button.dataset[attribute] === config[key]));
        button.disabled = attribute !== 'mode' && config.mode === 'local';
      }
    }
    $('highlightSetting').checked = config.highlight;
    $('aiStrengthNote').hidden = config.mode === 'local';
    $('aiStrengthNote').textContent = config.difficulty === 'easy' ? 'AI 思考上限 0.09 秒。' : '固定最高搜索强度 · AI 思考上限 10 秒。';
    $('difficultyNote').textContent = config.mode === 'local' ? '本地双人：双方不限时。' : config.difficulty === 'hard' ? '极难：与进阶使用相同强 AI。玩家每手 15 秒，首次超时警告，本局再次超时判负；不允许悔棋。' : config.difficulty === 'medium' ? '进阶：与极难使用相同强 AI，玩家不限时。' : '入门：玩家不限时。';
    $('pendingSettings').textContent = '切换对战方式、执子或难度前先确认，取消可继续当前局。当前：' + (config.mode === 'local' ? '本地双人' : '人机 · ' + sideName(config.playerSide) + ' · ' + LEVELS[config.difficulty]);
  }
  function renderClocks(){const top=flipped?'red':'black',bottom=opposite(top);$('topClock').textContent=timeText(elapsed[top]);$('bottomClock').textContent=timeText(elapsed[bottom]);}
  function renderLegacyStats(){const classified=['easy','medium','hard'].reduce((sum,k)=>sum+stats[k].w+stats[k].l+stats[k].d,0),old=Math.max(0,stats.wins+stats.losses+stats.draws-classified);$('legacyStatsNote').hidden=old===0;$('legacyStatsNote').textContent=old?'总计含 '+old+' 局未分难度的历史记录。':'';}
  function renderAnalysis(){const el=$('aiDecisionSummary');el.hidden=!lastAnalysis;if(lastAnalysis)el.textContent=`${lastAnalysis.source==='worker'?'后台搜索':lastAnalysis.source==='cooperative'?'离线分片搜索':'本地搜索'} · ${lastAnalysis.forcedWin?'已证明 '+lastAnalysis.matePlies+' 半步强制胜':'实际完成深度 '+lastAnalysis.depth} · ${lastAnalysis.nodes.toLocaleString('zh-CN')} 节点 · ${(lastAnalysis.elapsedMs/1000).toFixed(2)} 秒${lastAnalysis.budgetReached?' · 已达本次计算预算':''}${lastAnalysis.forcedMove?' · 唯一合法应着，无需展开搜索':lastAnalysis.depth===0&&!lastAnalysis.forcedWin?' · 尚未完成一层，仅为合法保底着':''}`;
    const summary=$('replayAnalysisSummary');$('analyzeReplayButton').disabled=replayIndex===null||!!thinking||document.hidden||collectionMenuOpen||hasDialog();$('analyzeReplayButton').textContent=thinking==='analysis'?'正在分析…':'分析此局面';
    let text='按本局 '+LEVELS[config.difficulty]+' 难度搜索，可查看建议与实战下一手的比较。';
    if(thinking==='analysis')text='正在后台计算本局面及实战下一手；翻页或退出会取消旧任务。';
    else if(replayAnalysisError)text=replayAnalysisError;
    else if(replayAnalysis){const a=replayAnalysis;if(a.terminal)text='此局面已经结束：'+(REASONS[a.reason]||a.reason||'无后续行棋')+'。';else{
      const b=visibleBoard(),move=moveText({...a.move,piece:b[a.move.from],side:a.turn},b),score=(a.redScore>0?'+':'')+a.redScore;
      text='建议 '+move+'；红方视角 '+score+' 分（正值偏红，负值偏黑）。深度 '+a.depth+' · '+a.nodes.toLocaleString('zh-CN')+' 节点 · '+(a.elapsedMs/1000).toFixed(2)+' 秒'+(a.cached?' · 缓存':'')+(a.budgetReached?' · 达到预算':'')+'。';
      if(a.depth===0)text+=' 尚未完成一层，分值与建议仅为保底参考。';
      if(a.comparison){const c=a.comparison,actual=moveText({...c.actual,piece:b[c.actual.from],side:a.turn},b);text+=' 实战下一手 '+actual+'：'+(c.matched?'与本次建议一致。':c.comparable?'同深度估计损失 '+c.loss+' 分。'+(c.loss>=150?'可优先复查这一步。':''):'本次未完成同深度比较，不判定失误。');}
    }}summary.textContent=text;
  }
  function render(){renderAnalysis();renderLegacyStats();renderBoard();renderRecords();renderSettings();renderClocks();renderPlayerClock();const top=flipped?'red':'black',bottom=opposite(top);for(const [where,side]of [['top',top],['bottom',bottom]]){const mine=config.mode==='ai'&&config.playerSide===side;$(where+'Player').textContent=(config.mode==='ai'?(mine?'你':'电脑'):'棋手')+' · '+sideName(side);$(where+'Seal').className='side-seal '+side+'-seal';$(where+'Seal').textContent=side==='red'?'帅':'将';$(where+'Seal').parentElement.classList.toggle('active',game.status==='playing'&&game.turn===side);$(where+'Status').textContent=replayIndex!==null?'正在回看棋谱':game.status!=='playing'?'本局已经结束':game.turn===side?(paused?'已暂停':thinking==='move'?'思考中…':'轮到落子'):'静候落子';}
    const ended=game.status!=='playing',check=E.isInCheck(game.board,game.turn);$('turnText').textContent=replayIndex!==null?'正在复盘':ended?game.winner?sideName(game.winner)+'获胜':'和棋':paused?'棋局已暂停':thinking?thinking==='hint'?'正在计算提示…':'电脑思考中…':sideName(game.turn)+'行棋'+(check?' · 将军':'');$('turnIndicator').className='turn-indicator '+game.turn+(thinking?' thinking':'');$('moveCount').textContent='第 '+(Math.floor(game.moves.length/2)+1)+' 回合';$('gameMessage').textContent=message||(ended?REASONS[game.reason]||'本局结束。':check?'正在被将军，请先解除将军。':config.mode==='ai'&&game.turn!==config.playerSide?'电脑正在考虑下一步。':'点选一枚己方棋子，再点目标位置。');$('gameMessage').className='game-message'+(check?' alert':'');$('pauseCover').hidden=!paused||replayIndex!==null;$('pauseButton').textContent=paused?'▶ 继续':'Ⅱ 暂停';$('pauseButton').setAttribute('aria-pressed',String(paused));$('pauseButton').disabled=ended||replayIndex!==null;$('undoButton').disabled=timedMode()||!game.moves.length||ended||replayIndex!==null||config.mode==='ai'&&playerMoveCount()===0;$('hintButton').textContent=aiBlocked&&config.mode==='ai'&&game.turn!==config.playerSide?'重试 AI':'提示';$('hintButton').disabled=ended||paused||replayIndex!==null||!!thinking||config.mode==='ai'&&game.turn!==config.playerSide&&!aiBlocked;$('resignButton').disabled=ended||replayIndex!==null||paused||config.mode==='ai'&&game.turn!==config.playerSide&&!aiBlocked;$('replayButton').disabled=!game.moves.length;$('replayPanel').hidden=replayIndex===null;$('replayPosition').textContent=replayIndex===0?'初始局面':`第 ${replayIndex} / ${game.moves.length} 手 · ${moveText(game.moves[(replayIndex||1)-1]||{})}`;for(const id of ['replayFirst','replayPrev'])$(id).disabled=replayIndex===0;for(const id of ['replayNext','replayLast'])$(id).disabled=replayIndex===game.moves.length;$('winsCount').textContent=String(stats.wins);$('lossesCount').textContent=String(stats.losses);$('drawsCount').textContent=String(stats.draws);for(const level of ['easy','medium','hard'])$(level+'Stats').textContent=`${stats[level].w} 胜 ${stats[level].l} 负 ${stats[level].d} 和`;}
  function cancelAI(){generation++;if(controller)controller.abort();controller=null;thinking='';}
  function canPlay(){return running()&&(config.mode==='local'||game.turn===config.playerSide)&&thinking!=='move';}
  function selectCell(index){if(!canPlay()||settleClock())return;focused=index;const p=game.board[index];if(E.pieceSide(p)===game.turn){if(thinking==='hint')cancelAI();selected=selected===index?-1:index;hint=null;message='';render();return;}if(selected<0)return;const from=selected;const next=E.applyMove(game,from,index);if(!next){message='这个位置不可走，请选择高亮落点。';render();return;}if(settleClock())return;cancelAI();prepareMoveMotion(next.moves.at(-1));game=next;selected=-1;hint=null;message=game.moves.at(-1).captured?'吃子 · '+moveText(game.moves.at(-1)):'';afterMove();}
  function afterMove(){playerClock.remainingMs=PLAYER_LIMIT_MS;lastTick=performance.now();if(game.status!=='playing')finish();else{render();persist();scheduleAI();}}
  function scheduleAI(){if(!running()||config.mode!=='ai'||game.turn===config.playerSide||thinking||aiBlocked)return;runSearch(false);}
  async function runSearch(isHint){if(settleClock())return;cancelAI();if(!running())return;const token=generation;controller=new AbortController();const signal=controller.signal;thinking=isHint?'hint':'move';message='';render();try{const result=await AI.chooseMove(game,{difficulty:config.difficulty,thinkingTime:config.thinkingTime,signal});if(token!==generation||signal.aborted)return;if(settleClock())return;if(!running()){thinking='';controller=null;render();return;}thinking='';controller=null;if(result&&Number.isFinite(result.depth)&&Number.isFinite(result.nodes)&&Number.isFinite(result.elapsedMs))lastAnalysis={depth:Math.max(0,result.depth),nodes:Math.max(0,result.nodes),elapsedMs:Math.max(0,result.elapsedMs),budgetReached:!!result.budgetReached,source:result.source,forcedMove:!!result.forcedMove,forcedWin:!!result.forcedWin&&Number.isInteger(result.matePlies)&&result.matePlies>0,matePlies:result.matePlies};if(!result||!result.move){aiBlocked=!isHint;message='当前没有可用建议。'+(isHint?'':'请点击重试 AI 或开始新局。');render();return;}if(isHint){hint=result.move;selected=hint.from;focused=hint.from;message='建议 '+moveText({...hint,piece:game.board[hint.from],side:game.turn},game.board)+'。已用青色标记起点与落点，请自行决定。';render();return;}const next=E.applyMove(game,result.move.from,result.move.to);if(!next){aiBlocked=true;message='电脑返回了无效走法，请重试 AI、悔棋或开始新局。';render();return;}settleClock();prepareMoveMotion(next.moves.at(-1));game=next;message='电脑走了 '+moveText(game.moves.at(-1))+'。';afterMove();}catch(error){if(token!==generation||signal.aborted)return;thinking='';controller=null;aiBlocked=!isHint;message='计算暂时未完成，可再次请求提示、重试 AI 或开始新局。';render();}}
  function showHint(){if(aiBlocked&&config.mode==='ai'&&game.turn!==config.playerSide&&running()){aiBlocked=false;scheduleAI();return;}if(!canPlay()||thinking)return;runSearch(true);}
  function playerMoveCount(){const side=config.mode==='ai'?config.playerSide:null;return side?game.moves.filter(m=>(m.side||E.pieceSide(m.piece))===side).length:game.moves.length;}
  function undo(){if(timedMode()||!game.moves.length||game.status!=='playing'||replayIndex!==null||config.mode==='ai'&&playerMoveCount()===0)return;settleClock();cancelAI();const n=config.mode==='ai'&&game.turn===config.playerSide?2:1;aiBlocked=false;const next=E.undo(game,Math.min(n,game.moves.length));if(!next)return;clearMoveEffects();game=next;selected=-1;hint=null;message='已退回'+(n===2?'你上一步之前':'上一步之前')+'，用时保留。';lastTick=performance.now();render();persist();scheduleAI();}
  function setPaused(value){clearMoveEffects();settleClock();if(game.status!=='playing')return;cancelAI();paused=value;aiBlocked=false;selected=-1;hint=null;lastTick=performance.now();message=value?'棋局已暂停。':'';render();persist();if(!value)scheduleAI();}
  function openDialog(id){clearMoveEffects();if(settleClock())return false;cancelAI();$(id).showModal();lastTick=performance.now();render();return true;}
  function closeDialog(id){
    if(id==='confirmDialog'){confirmAction=null;pending={...config};}
    $(id).close();lastTick=performance.now();scheduleAI();
  }
  function askNew(next=config){
    if(hasDialog()||collectionMenuOpen||document.hidden)return;
    pending={...next};
    confirmAction=startGame;
    $('confirmTitle').textContent='开始新的对局？';
    $('confirmDescription').textContent='确认后按所选设置开始新局，本机战绩会保留。'+(pending.mode==='local'?' 本地双人。':` 你执${sideName(pending.playerSide)}，AI 为${LEVELS[pending.difficulty]}。`);
    $('confirmActionButton').textContent='确认开始';
    if(openDialog('confirmDialog'))$('cancelConfirmButton').focus();
    else{confirmAction=null;pending={...config};}
  }
  function startGame(){clearMoveEffects();settleClock();cancelAI();replayAnalyzer.clear();replayAnalysis=null;replayAnalysisError='';if($('resultDialog').open)$('resultDialog').close();game=E.createGame();playerClock=freshPlayerClock();config=normalizeConfig(pending);pending={...config};elapsed={red:0,black:0};paused=false;flipped=config.mode==='ai'&&config.playerSide==='black';selected=-1;focused=flipped?8:81;replayIndex=null;hint=null;sessionId=makeId();lastAnalysis=null;aiBlocked=false;message='新局已开始，红方先行。';lastTick=performance.now();drawLines();render();persist();scheduleAI();}
  function askResign(){if(game.status!=='playing'||paused||replayIndex!==null||config.mode==='ai'&&game.turn!==config.playerSide&&!aiBlocked)return;const resigning=config.mode==='ai'?config.playerSide:game.turn;confirmAction=()=>{settleClock();cancelAI();game={...game,status:'ended',winner:opposite(resigning),reason:'resignation',resignedBy:resigning};message=sideName(resigning)+'认输。';finish();};$('confirmTitle').textContent='确认认输？';$('confirmDescription').textContent=sideName(resigning)+'将认输，本局会结算为'+sideName(opposite(resigning))+'获胜。';$('confirmActionButton').textContent='确认认输';openDialog('confirmDialog');}
  function finish(){cancelAI();if(config.mode==='ai'&&!stats.recorded.includes(sessionId)){const bucket=Object.hasOwn(stats,config.difficulty)?stats[config.difficulty]:null;if(game.winner===config.playerSide){stats.wins++;if(bucket)bucket.w++;}else if(game.winner){stats.losses++;if(bucket)bucket.l++;}else{stats.draws++;if(bucket)bucket.d++;}stats.recorded.push(sessionId);stats.recorded=stats.recorded.slice(-100);}render();persist();$('resultTitle').textContent=game.winner?sideName(game.winner)+'获胜':'和棋 · 棋逢对手';$('resultOverline').textContent=config.mode==='ai'&&game.winner?(game.winner===config.playerSide?'恭喜获胜':'再接再厉'):'一局终了';$('resultReason').textContent=REASONS[game.reason]||'棋局结束。';$('resultReplayButton').disabled=!game.moves.length;$('resultMoves').textContent=String(game.moves.length);$('resultTime').textContent=timeText(elapsed.red+elapsed.black);if(!hasDialog())$('resultDialog').showModal();}
  function enterReplay(index=game.moves.length){if(!game.moves.length)return;clearMoveEffects();if(settleClock())return;cancelAI();replayIndex=Math.max(0,Math.min(game.moves.length,index));selected=-1;replayAnalysis=replayAnalyzer.peek(game,replayIndex,config.difficulty);replayAnalysisError='';hint=replayAnalysis&&replayAnalysis.move||null;message='正在回看棋谱，计时暂停。';render();}
  function exitReplay(){cancelAI();replayIndex=null;replayAnalysis=null;replayAnalysisError='';hint=null;message='已回到当前棋局。';lastTick=performance.now();render();scheduleAI();}
  async function analyzeReplay(){
    if(replayIndex===null||document.hidden||collectionMenuOpen||hasDialog()||thinking)return;
    cancelAI();const token=generation,index=replayIndex,id=sessionId;controller=new AbortController();const signal=controller.signal;thinking='analysis';hint=null;replayAnalysisError='';render();
    try{const result=await replayAnalyzer.analyze(game,index,{difficulty:config.difficulty,signal});
      if(token!==generation||signal.aborted||replayIndex!==index||sessionId!==id)return;
      thinking='';controller=null;
      if(!result||result.cancelled||result.error){replayAnalysisError='本次分析未完成，可再次尝试。';render();return;}
      replayAnalysis=result;hint=result.move||null;render();
    }catch(_){if(token!==generation||signal.aborted)return;thinking='';controller=null;replayAnalysisError='本次分析未完成，可再次尝试。';render();}
  }
  restore();makeBoard();render();persist();
  for(const [attr,key]of [['mode','mode'],['side','playerSide'],['level','difficulty']])for(const button of document.querySelectorAll('[data-'+attr+']'))button.addEventListener('click',()=>{if(button.disabled||config[key]===button.dataset[attr])return;askNew({...config,[key]:button.dataset[attr]});});
  $('highlightSetting').addEventListener('change',()=>{config.highlight=$('highlightSetting').checked;pending.highlight=config.highlight;renderBoard();persist();});
  $('newGameButton').addEventListener('click',()=>askNew());$('hintButton').addEventListener('click',showHint);$('undoButton').addEventListener('click',undo);$('pauseButton').addEventListener('click',()=>setPaused(!paused));$('resumeButton').addEventListener('click',()=>setPaused(false));$('resignButton').addEventListener('click',askResign);$('rulesButton').addEventListener('click',()=>openDialog('rulesDialog'));$('flipButton').addEventListener('click',()=>{clearMoveEffects();flipped=!flipped;drawLines();render();persist();});
  $('confirmActionButton').addEventListener('click',()=>{const action=confirmAction;confirmAction=null;$('confirmDialog').close();lastTick=performance.now();if(action)action();});
  $('confirmDialog').addEventListener('cancel',event=>{event.preventDefault();closeDialog('confirmDialog');});
  for(const button of document.querySelectorAll('[data-close]'))button.addEventListener('click',()=>closeDialog(button.dataset.close));
  for(const dialog of document.querySelectorAll('dialog'))dialog.addEventListener('close',()=>{if(dialog.open)return;if(dialog===$('confirmDialog')){confirmAction=null;pending={...config};}lastTick=performance.now();scheduleAI();});
  $('replayButton').addEventListener('click',()=>enterReplay());$('exitReplayButton').addEventListener('click',exitReplay);$('replayFirst').addEventListener('click',()=>enterReplay(0));$('replayPrev').addEventListener('click',()=>enterReplay(replayIndex-1));$('replayNext').addEventListener('click',()=>enterReplay(replayIndex+1));$('replayLast').addEventListener('click',()=>enterReplay(game.moves.length));$('resultReplayButton').addEventListener('click',()=>{$('resultDialog').close();enterReplay();});$('resultNewButton').addEventListener('click',()=>{$('resultDialog').close();startGame();});
  $('analyzeReplayButton').addEventListener('click',analyzeReplay);
  document.addEventListener('keydown',event=>{if(hasDialog()||collectionMenuOpen||document.hidden)return;const target=event.target,key=event.key;if(typeof key!=='string')return;if(target&&target.closest&&target.closest('input,textarea,select')||target&&target.isContentEditable)return;const plain=!(event.ctrlKey||event.metaKey||event.altKey);
    if((event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&key.toLowerCase()==='z'){if(!$('undoButton').disabled){event.preventDefault();undo();}return;}
    if(plain&&key.toLowerCase()==='p'){if(!$('pauseButton').disabled){event.preventDefault();setPaused(!paused);}return;}
    if(plain&&key.toLowerCase()==='r'){event.preventDefault();askNew();return;}
    if(key==='Escape'){if(selected>=0||hint){event.preventDefault();selected=-1;hint=null;renderBoard();}return;}
    const cell=target&&target.closest&&target.closest('.square');if(!cell)return;let d=displayIndex(focused),r=Math.floor(d/9),c=d%9;if(key.startsWith('Arrow')){event.preventDefault();if(key==='ArrowUp')r=Math.max(0,r-1);if(key==='ArrowDown')r=Math.min(9,r+1);if(key==='ArrowLeft')c=Math.max(0,c-1);if(key==='ArrowRight')c=Math.min(8,c+1);focused=actualIndex(r*9+c);renderBoard();cellButtons[displayIndex(focused)].focus();}else if(key==='Enter'||key===' '){event.preventDefault();selectCell(actualIndex(Number(cell.dataset.display)));}});
  document.addEventListener('collection-menu-change',event=>{if(event.detail&&event.detail.open){clearMoveEffects();settleClock();collectionMenuOpen=true;cancelAI();render();persist();}else{collectionMenuOpen=false;lastTick=performance.now();render();scheduleAI();}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){clearMoveEffects();settleClock(true);cancelAI();persist();}lastTick=performance.now();if(!document.hidden)scheduleAI();render();});
  window.addEventListener('pagehide',()=>{clearMoveEffects();settleClock();cancelAI();persist();});
  let ticks=0;setInterval(()=>{settleClock();renderClocks();renderPlayerClock();if(!thinking&&!aiBlocked&&running()&&config.mode==='ai'&&game.turn!==config.playerSide)scheduleAI();if(++ticks%100===0)persist();},100);scheduleAI();
})();







