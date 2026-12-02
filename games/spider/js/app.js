(function () {
  'use strict';
  const E = window.SpiderEngine, H = window.SpiderHints, $ = id => document.getElementById(id);
  const KEY = 'ai-collection.spider.game.v1', STATS_KEY = 'ai-collection.spider.stats.v1';
  const SUITS = [1, 2, 4], symbols = {spades:'♠',hearts:'♥',clubs:'♣',diamonds:'♦'}, names = {spades:'黑桃',hearts:'红桃',clubs:'梅花',diamonds:'方块'};
  const ranks = rank => ({1:'A',11:'J',12:'Q',13:'K'}[rank] || String(rank));
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const count = value => Number.isSafeInteger(value) && value >= 0 && value <= 1e9;
  const time = value => Number.isFinite(value) && value >= 0 && value < 1e12;
  const makeId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  const freshMeta = () => ({id:makeId(),elapsed:0,started:false,paused:false,assisted:false,recorded:false});
  const freshStats = () => ({version:1,levels:{1:{wins:0,bestMoves:null,bestElapsed:null},2:{wins:0,bestMoves:null,bestElapsed:null},4:{wins:0,bestMoves:null,bestElapsed:null}},records:[]});
  const suitLabel = value => ({1:'一门花色',2:'两门花色',4:'四门花色'}[value]);
  const timeText = ms => {const sec=Math.floor(ms/1000);return Math.floor(sec/60).toString().padStart(2,'0')+':'+(sec%60).toString().padStart(2,'0');};
  const PIPS = {2:[[50,18],[50,82]],3:[[50,18],[50,50],[50,82]],4:[[25,18],[75,18],[25,82],[75,82]],5:[[25,18],[75,18],[50,50],[25,82],[75,82]],6:[[25,18],[75,18],[25,50],[75,50],[25,82],[75,82]],7:[[25,18],[75,18],[50,34],[25,50],[75,50],[25,82],[75,82]],8:[[25,18],[75,18],[50,34],[25,50],[75,50],[50,66],[25,82],[75,82]],9:[[25,13],[75,13],[25,37],[75,37],[50,50],[25,63],[75,63],[25,87],[75,87]],10:[[25,13],[75,13],[50,25],[25,37],[75,37],[25,63],[75,63],[50,75],[25,87],[75,87]]};
  let game = E.createGame({suits:1}), meta = freshMeta(), stats = freshStats(), settings = {autoMove:true,animation:true};
  let selection = null, hintMove = null, cursor = {col:0,index:0}, pointer = null, ghost = null, hoverCol = -1, dragScrollFrame = null;
  let menuOpen = false, pending = null, message = '移动一组牌或发牌，开始这一局。', statsWarning = '', saveAvailable = true;
  let clockActive = false, lastTick = performance.now(), ticks = 0, suppressClickUntil = 0;
  let renderedGame = null, renderedWidth = 0;
  const dialogOwners = new Map();
  const hasDialog = () => !!document.querySelector('dialog[open]');
  const available = () => !meta.paused && !menuOpen && !document.hidden && !hasDialog();
  const running = () => meta.started && game.status === 'playing' && available();
  function settleClock() {const now=performance.now();if(clockActive)meta.elapsed+=Math.max(0,now-lastTick);lastTick=now;clockActive=running();}
  function syncClock() {lastTick=performance.now();clockActive=running();}
  function read(key,max) {const raw=localStorage.getItem(key);if(!raw)return null;if(raw.length>max)throw Error('large');return JSON.parse(raw);}
  function validMeta(value,g) {return object(value)&&typeof value.id==='string'&&value.id.length>0&&value.id.length<=100&&time(value.elapsed)&&['started','paused','assisted','recorded'].every(k=>typeof value[k]==='boolean')&&(!g.moves||value.started)&&(value.started||value.elapsed===0)&&(!value.paused||value.started&&g.status==='playing');}
  function restore() {
    try {
      const s=read(STATS_KEY,200000);
      if(s) {
        if(!object(s)||s.version!==1||!object(s.levels)||Object.keys(s.levels).length!==3||!Array.isArray(s.records)||s.records.length>20)throw Error('stats');
        for(const level of SUITS){const b=s.levels[level];if(!object(b)||!count(b.wins)||(b.bestMoves!==null&&!count(b.bestMoves))||(b.bestElapsed!==null&&!time(b.bestElapsed))||(b.bestMoves===null)!==(b.bestElapsed===null))throw Error('level');}
        const ids=new Set();for(const r of s.records){if(!object(r)||typeof r.id!=='string'||!r.id||r.id.length>100||ids.has(r.id)||!SUITS.includes(r.suits)||!count(r.moves)||!time(r.elapsed)||!count(r.score)||typeof r.assisted!=='boolean'||!['won','abandoned'].includes(r.outcome))throw Error('record');ids.add(r.id);}
        stats=s;
      }
    } catch (_) {stats=freshStats();statsWarning='本机成绩记录无法读取，已重置；牌局进度会单独恢复。';}
    try {
      const s=read(KEY,2000000);if(!s)return;
      if(!object(s)||s.version!==1||typeof s.game!=='string'||!object(s.settings)||typeof s.settings.autoMove!=='boolean'||typeof s.settings.animation!=='boolean')throw Error('save');
      const restored=E.deserializeState(s.game);if(!restored||!validMeta(s.meta,restored))throw Error('game');
      game=restored;meta=s.meta;settings=s.settings;message='已恢复上次牌局，接着整理吧。';
    } catch (_) {game=E.createGame({suits:1});meta=freshMeta();message='存档不兼容或完整性检查未通过，已开启新牌局。';}
  }
  function save() {
    try {
      const serialized=E.serializeState(game);if(typeof serialized!=='string')throw Error('serialize');
      localStorage.setItem(KEY,JSON.stringify({version:1,game:serialized,meta,settings}));localStorage.setItem(STATS_KEY,JSON.stringify(stats));saveAvailable=true;
    } catch (_) {saveAvailable=false;}
    $('saveStatus').textContent=saveAvailable?'进度和记录只保存在当前浏览器。':'浏览器未允许保存，本局仍可继续。';
  }
  function recordAttempt(outcome) {
    if(meta.recorded||!meta.started)return;
    const r={id:meta.id,suits:game.suits,moves:game.moves,elapsed:meta.elapsed,score:E.score(game),assisted:meta.assisted,outcome};
    stats.records=stats.records.filter(item=>item.id!==meta.id);stats.records.unshift(r);stats.records=stats.records.slice(0,20);
    if(outcome==='won') {
      const b=stats.levels[game.suits];b.wins++;
      if(!meta.assisted){b.bestMoves=b.bestMoves===null?game.moves:Math.min(b.bestMoves,game.moves);b.bestElapsed=b.bestElapsed===null?meta.elapsed:Math.min(b.bestElapsed,meta.elapsed);}
      meta.recorded=true;
    }
  }
  function renderTime() {$('elapsedValue').textContent=timeText(meta.elapsed);}
  function renderRecords() {
    const b=stats.levels[game.suits];$('winsValue').textContent=String(b.wins);$('bestMovesValue').textContent=b.bestMoves===null?'—':String(b.bestMoves);$('bestTimeValue').textContent=b.bestElapsed===null?'—':timeText(b.bestElapsed);
    $('statsNotice').textContent=statsWarning||'提示、撤销和双击自动移牌会标为辅助，不计独立最佳。';
    const host=$('recordsList');host.textContent='';
    if(!stats.records.length){const empty=document.createElement('p');empty.className='empty-record';empty.textContent='最近二十局会留在这里。';host.appendChild(empty);}
    for(const r of stats.records){const row=document.createElement('div');row.className='record-entry';const label=document.createElement('span');label.textContent=suitLabel(r.suits)+' · '+(r.outcome==='won'?'八组归位':'已换局');const moves=document.createElement('b');moves.textContent=r.moves+' 步';const detail=document.createElement('small');detail.textContent=timeText(r.elapsed)+' · '+r.score+' 分 · '+(r.assisted?'使用辅助':'独立');row.append(label,moves,detail);host.appendChild(row);}
  }
  function makeCard(info,col,index) {
    const el=document.createElement('button');el.type='button';el.className='spider-card';el.dataset.column=String(col);el.dataset.index=String(index);el.setAttribute('data-column',col);el.setAttribute('data-index',index);
    if(info===null){el.className+=' card-back';el.disabled=true;el.tabIndex=-1;el.setAttribute('aria-label','第 '+(col+1)+' 列，未翻开的牌');return el;}
    el.className+=' face-up'+(info.suit==='hearts'||info.suit==='diamonds'?' red':'');el.setAttribute('aria-label','第 '+(col+1)+' 列，'+names[info.suit]+ranks(info.rank));
    for(const position of ['top','bottom']){const corner=document.createElement('span');corner.className='card-corner '+position;corner.setAttribute('aria-hidden','true');const rank=document.createElement('span');rank.textContent=ranks(info.rank);const suit=document.createElement('small');suit.textContent=symbols[info.suit];corner.append(rank,suit);el.appendChild(corner);}
    const center=document.createElement('span');center.className='card-center'+(info.rank>10?' face':info.rank===1?' ace':'');center.setAttribute('aria-hidden','true');
    if(PIPS[info.rank]){center.className+=' pip-grid';for(const [x,y]of PIPS[info.rank]){const pip=document.createElement('span');pip.className='card-pip'+(y>50?' turned':'');pip.style.left=x+'%';pip.style.top=y+'%';pip.textContent=symbols[info.suit];center.appendChild(pip);}}
    else center.textContent=info.rank>10?({11:'♙',12:'♛',13:'♚'}[info.rank]):symbols[info.suit];
    el.appendChild(center);return el;
  }
  function movableStart(col,index) {
    const list=E.getPublicState(game).columns[col];if(!list||!Number.isInteger(index)||index<0||index>=list.length||!list[index])return false;
    for(let i=index;i<list.length-1;i++)if(!list[i+1]||list[i].suit!==list[i+1].suit||list[i].rank!==list[i+1].rank+1)return false;
    return true;
  }
  function normalizeCursor() {cursor.col=Math.max(0,Math.min(9,cursor.col));const cards=E.getPublicState(game).columns[cursor.col],first=cards.findIndex(Boolean);cursor.index=cards.length?Math.max(first,Math.min(cards.length-1,cursor.index)):0;}
  function layout() {
    const width=$('tableau').getBoundingClientRect?$('tableau').getBoundingClientRect().width:0;
    const cardWidth=Math.max(69,((width||900)-81)/10),cardHeight=Math.round(cardWidth*1.42),step=Math.max(25,Math.min(31,cardWidth*.32)),back=Math.max(14,Math.min(20,cardWidth*.22));
    $('tableSurface').style.setProperty('--card-width',cardWidth+'px');$('tableSurface').style.setProperty('--card-height',cardHeight+'px');
    return {cardWidth,cardHeight,step,back};
  }
  function syncDragOrigin(el,col,index) {
    const lifted=!!pointer&&pointer.dragging&&pointer.from===col&&index>=pointer.index;
    el.classList.toggle('drag-source',lifted);el.setAttribute('aria-hidden',String(lifted));
    if(lifted)el.tabIndex=-1;
  }
  function renderBoard() {
    const view=E.getPublicState(game),host=$('tableau'),metrics=layout();normalizeCursor();
    // Selection and focus updates retain the original button, so native double-click
    // and an active Pointer Capture are not interrupted by rebuilding the tableau.
    if(renderedGame===game&&renderedWidth===metrics.cardWidth) {
      for(const el of document.querySelectorAll('.spider-card')) {
        if(el.closest('.drag-ghost'))continue;const col=Number(el.dataset.column),index=Number(el.dataset.index),selected=!!selection&&selection.from===col&&index>=selection.index;
        el.classList.toggle('selected',selected);el.classList.toggle('hint-card',!!hintMove&&hintMove.type==='move'&&hintMove.from===col&&index>=hintMove.index);el.setAttribute('aria-pressed',String(selected));el.tabIndex=!el.disabled&&cursor.col===col&&cursor.index===index?0:-1;syncDragOrigin(el,col,index);
      }
      for(const column of document.querySelectorAll('.tableau-column')){const col=Number(column.dataset.column);column.classList.toggle('drop-target',!!selection&&E.canMove(game,selection.from,selection.index,col));column.classList.toggle('hint-target',!!hintMove&&hintMove.type==='move'&&hintMove.to===col);}
      for(const slot of document.querySelectorAll('.column-slot')){const col=Number(slot.dataset.column);slot.tabIndex=!view.columns[col].length&&cursor.col===col?0:-1;}
      return;
    }
    host.textContent='';let largest=metrics.cardHeight;
    for(let col=0;col<10;col++) {
      const column=document.createElement('div');column.className='tableau-column';column.setAttribute('data-column',col);column.setAttribute('role','group');column.setAttribute('aria-label','第 '+(col+1)+' 列');
      const slot=document.createElement('button');slot.type='button';slot.className='column-slot';slot.setAttribute('data-column',col);slot.setAttribute('aria-label','第 '+(col+1)+' 列'+(view.columns[col].length?'，选择此列为落点':'空列'));slot.textContent='♠';slot.tabIndex=view.columns[col].length?-1:cursor.col===col?0:-1;column.appendChild(slot);
      let top=0;
      view.columns[col].forEach((info,index)=>{const el=makeCard(info,col,index);el.style.top=top+'px';el.style.zIndex=String(index+1);el.tabIndex=info&&cursor.col===col&&cursor.index===index?0:-1;el.classList.toggle('selected',!!selection&&selection.from===col&&index>=selection.index);el.classList.toggle('hint-card',!!hintMove&&hintMove.type==='move'&&hintMove.from===col&&index>=hintMove.index);el.setAttribute('aria-pressed',String(!!selection&&selection.from===col&&index>=selection.index));syncDragOrigin(el,col,index);column.appendChild(el);top+=info?metrics.step:metrics.back;});
      const last=view.columns[col].at(-1),height=view.columns[col].length?top-(last?metrics.step:metrics.back)+metrics.cardHeight:metrics.cardHeight;
      column.style.height=height+'px';largest=Math.max(largest,height);column.classList.toggle('drop-target',!!selection&&E.canMove(game,selection.from,selection.index,col));column.classList.toggle('hint-target',!!hintMove&&hintMove.type==='move'&&hintMove.to===col);host.appendChild(column);
    }
    host.style.minHeight=Math.max(375,largest)+'px';
    const foundation=$('foundations');foundation.textContent='';
    for(let i=0;i<8;i++){const slot=document.createElement('div'),suit=view.completed[i];slot.className='foundation-slot'+(suit?' complete':'')+(suit==='hearts'||suit==='diamonds'?' red':'');slot.setAttribute('aria-label',suit?'已完成第 '+(i+1)+' 组'+names[suit]+' K 到 A':'第 '+(i+1)+' 组等待归位');slot.textContent=suit?symbols[suit]:'♠';if(suit){const small=document.createElement('small');small.textContent='K → A';slot.appendChild(small);}foundation.appendChild(slot);}
    $('stockCount').textContent=String(view.stockCount);$('stockButton').classList.toggle('stock-empty',view.stockCount===0);$('stockButton').setAttribute('aria-label','牌库剩 '+view.stockCount+' 张，点击向十列各发一张');$('completedValue').textContent='已收集 '+view.completed.length+' / 8 组';
    renderedGame=game;renderedWidth=metrics.cardWidth;
  }
  function render() {
    document.body.classList.toggle('motion-off',!settings.animation);$('autoMoveSetting').checked=settings.autoMove;$('animationSetting').checked=settings.animation;
    renderBoard();renderTime();renderRecords();const blocked=!available(),won=game.status==='won';
    $('movesValue').textContent=String(game.moves);$('scoreValue').textContent=String(E.score(game));$('legalValue').textContent=String(E.getLegalMoves(game).length);$('seedValue').textContent='#'+game.seed;$('suitsBadge').textContent=suitLabel(game.suits);$('assistedBadge').hidden=!meta.assisted;
    $('dealButton').disabled=blocked||!E.canDeal(game);$('stockButton').disabled=blocked||!E.canDeal(game);$('undoButton').disabled=blocked||game.actions.length===0;$('hintButton').disabled=blocked||won;
    $('pauseButton').disabled=!meta.started||won;$('pauseButton').textContent=meta.paused?'▷ 继续':'Ⅱ 暂停';$('pauseButton').setAttribute('aria-pressed',String(meta.paused));$('pauseCover').hidden=!meta.paused;
    for(const b of document.querySelectorAll('[data-suits]'))b.setAttribute('aria-pressed',String(Number(b.dataset.suits)===game.suits));
    $('gameMessage').textContent=message;
  }
  function focusCursor() {
    const cards=[...($('tableau').querySelectorAll?$('tableau').querySelectorAll('.spider-card'):document.querySelectorAll('.spider-card'))];
    const target=cards.find(el=>Number(el.dataset.column)===cursor.col&&Number(el.dataset.index)===cursor.index&&!el.disabled)||document.querySelectorAll('.column-slot')[cursor.col];if(target)target.focus();
  }
  function clearSelection() {selection=null;hintMove=null;}
  function clearDrag() {
    // Clear the active pointer before releasing capture: lostpointercapture may
    // synchronously re-enter its handler. Source buttons stay connected throughout.
    const previous=pointer;pointer=null;hoverCol=-1;
    if(dragScrollFrame!==null&&window.cancelAnimationFrame)window.cancelAnimationFrame(dragScrollFrame);dragScrollFrame=null;
    if(ghost){if(ghost.remove)ghost.remove();else if(ghost.parentElement)ghost.parentElement.removeChild(ghost);ghost=null;}
    for(const el of document.querySelectorAll('.drag-source')){syncDragOrigin(el,Number(el.dataset.column),Number(el.dataset.index));el.tabIndex=!el.disabled&&cursor.col===Number(el.dataset.column)&&cursor.index===Number(el.dataset.index)?0:-1;}
    for(const col of document.querySelectorAll('.tableau-column'))col.classList.remove('drag-over');
    if(previous&&previous.captured&&previous.target&&previous.target.releasePointerCapture)try{previous.target.releasePointerCapture(previous.id);}catch(_){}
  }
  function openDialog(id) {settleClock();clearDrag();clearSelection();dialogOwners.set(id,meta.id);$(id).showModal();syncClock();render();}
  function closeDialog(id) {if(id==='confirmDialog')pending=null;$(id).close();syncClock();render();}
  function closeAllDialogs() {for(const d of document.querySelectorAll('dialog')){dialogOwners.delete(d.getAttribute('id'));if(d.open)d.close();}}
  function conclude() {
    if(game.status!=='won')return;meta.paused=false;recordAttempt('won');
    $('resultMoves').textContent=String(game.moves);$('resultTime').textContent=timeText(meta.elapsed);$('resultScore').textContent=String(E.score(game));$('winDescription').textContent=meta.assisted?'本局使用了辅助，已保存完成记录；独立最佳留待下一次挑战。':'已保存本难度的完成记录，独立步数和用时分别取最佳。';openDialog('winDialog');
  }
  function commit(next,text,assisted=false) {
    if(next===game)return false;settleClock();game=next;meta.started=true;meta.assisted=meta.assisted||assisted;clearDrag();clearSelection();message=text;syncClock();render();conclude();save();return true;
  }
  function move(from,index,to,assisted=false) {
    if(!available()||game.status==='won')return false;
    if(!E.canMove(game,from,index,to)){message='这组牌不能放到这里：需接到大一点的明牌，或移入空列。';render();return false;}
    cursor={col:to,index:game.columns[to].length};return commit(E.move(game,from,index,to),'已把牌组移到第 '+(to+1)+' 列。',assisted);
  }
  function deal() {
    if(!available()||game.status==='won')return;
    if(!E.canDeal(game)){message=game.actions.length>=E.MAX_ACTIONS?'本局达到 10000 步记录上限，可撤销或重开。':game.stock.length===0?'牌库已发完，可继续整理牌面。':'有空列时不能发牌，请先把每列填好。';render();return;}
    commit(E.deal(game),'向十列各发了一张新牌。');
  }
  function undo() {
    if(!available())return;const next=E.undo(game);if(next===game)return;
    settleClock();game=next;meta.assisted=true;meta.paused=false;clearDrag();clearSelection();message='已撤销上一个动作，翻牌、收组和发牌一并恢复；用时保留。';syncClock();render();save();focusCursor();
  }
  function selectCard(col,index) {
    if(!available()||game.status==='won')return;
    hintMove=null;
    if(selection&&selection.from!==col){if(move(selection.from,selection.index,col)){focusCursor();return;}}
    if(selection&&selection.from===col&&selection.index===index){clearSelection();message='已取消选择。';render();return;}
    if(!movableStart(col,index)){message='请从一张明牌开始，选择同花色降序的连续牌组。';render();return;}
    selection={from:col,index};cursor={col,index};message='已选第 '+(col+1)+' 列的 '+(game.columns[col].length-index)+' 张牌，再点高亮目标列。';render();focusCursor();
  }
  function activateColumn(col,index) {
    if(selection&&selection.from!==col){if(move(selection.from,selection.index,col))focusCursor();return;}
    if(index===null){message='先选择一张明牌或同花降序牌组，再点空列。';render();return;}
    selectCard(col,index);
  }
  function hint() {
    if(!available()||game.status==='won')return;clearDrag();clearSelection();const suggestion=H.choose(E.getPublicState(game));
    if(suggestion.type==='move'&&E.canMove(game,suggestion.from,suggestion.index,suggestion.to)){hintMove=suggestion;cursor={col:suggestion.from,index:suggestion.index};meta.assisted=true;message='提示：'+suggestion.reason;}
    else if(suggestion.type==='deal'&&E.canDeal(game)){hintMove=suggestion;meta.assisted=true;message='提示：'+suggestion.reason;}
    else message=game.actions.length>=E.MAX_ACTIONS?'本局达到 10000 步记录上限，可撤销或重开。':suggestion.reason||'暂未发现合适动作，可撤销或重开；这不代表已证明无解。';
    render();save();focusCursor();
  }
  function autoMove(col,index) {
    if(!settings.autoMove||!available()||game.status==='won'||!movableStart(col,index))return;
    const list=H.listMoves(E.getPublicState(game)).filter(action=>action.from===col&&action.index===index);
    if(!list.length){message='这组牌暂时没有可自动移动的目标。';render();return;}
    const selectedSuit=game.columns[col][index].suit;
    list.sort((a,b)=>{const ac=game.columns[a.to].at(-1),bc=game.columns[b.to].at(-1);return Number(!!bc&&bc.suit===selectedSuit)-Number(!!ac&&ac.suit===selectedSuit)||Number(!ac)-Number(!bc)||a.to-b.to;});
    move(col,index,list[0].to,true);focusCursor();
  }
  function requestNew(suits=game.suits,restart=false) {
    if(hasDialog()||!SUITS.includes(suits))return;pending={suits,restart};
    $('confirmTitle').textContent=restart?'重开这副牌？':'换一副新牌？';$('confirmDescription').textContent=restart?'回到相同编号的初始牌局，当前步数和用时清零。':'当前进度将被替换，准备一副'+suitLabel(suits)+'的新牌。';openDialog('confirmDialog');
  }
  function startGame(suits,restart=false) {
    if(!SUITS.includes(suits))return;settleClock();recordAttempt('abandoned');const seed=restart?game.seed:undefined;clearDrag();clearSelection();closeAllDialogs();
    game=E.createGame({suits,seed});meta=freshMeta();pending=null;cursor={col:0,index:game.columns[0].length-1};message=restart?'已重开相同编号的牌局，换一种整理顺序吧。':'新牌局已准备好；随机发牌，不保证每局可解。';syncClock();render();save();focusCursor();
  }
  function setPaused(paused) {
    if(!meta.started||game.status==='won')return;settleClock();clearDrag();clearSelection();meta.paused=paused;message=paused?'已暂停，计时不会增加。':'继续整理这副牌吧。';syncClock();render();save();if(paused)$('resumeButton').focus();else focusCursor();
  }
  function pointerDown(event) {
    if(!available()||game.status==='won'||event.isPrimary===false||event.button!==undefined&&event.button!==0)return;
    const target=event.target.closest&&event.target.closest('.spider-card');if(!target||target.disabled)return;const from=Number(target.dataset.column),index=Number(target.dataset.index);if(!movableStart(from,index))return;
    const rect=target.getBoundingClientRect?target.getBoundingClientRect():{left:event.clientX-28,top:event.clientY-18};
    pointer={id:event.pointerId,x:event.clientX,y:event.clientY,currentX:event.clientX,currentY:event.clientY,offsetX:event.clientX-rect.left,offsetY:event.clientY-rect.top,from,index,target,dragging:false,captured:false};
  }
  function dropColumn(event) {const hit=document.elementFromPoint&&document.elementFromPoint(event.clientX,event.clientY),col=hit&&hit.closest&&hit.closest('[data-column]');return col?Number(col.dataset.column):-1;}
  function markDragTarget() {
    if(!pointer||!pointer.dragging)return;hoverCol=dropColumn({clientX:pointer.currentX,clientY:pointer.currentY});
    for(const column of document.querySelectorAll('.tableau-column'))column.classList.toggle('drag-over',Number(column.dataset.column)===hoverCol&&E.canMove(game,pointer.from,pointer.index,hoverCol));
  }
  function scrollDuringDrag() {
    dragScrollFrame=null;if(!pointer||!pointer.dragging||!available())return;
    const surface=$('tableScroll'),rect=surface.getBoundingClientRect(),x=pointer.currentX,y=pointer.currentY,edge=42;
    if(x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom){
      const speed=(point,low,high)=>point<low+edge?-Math.ceil((low+edge-point)/edge*13):point>high-edge?Math.ceil((point-high+edge)/edge*13):0;
      const dx=speed(x,rect.left,rect.right),dy=speed(y,rect.top,rect.bottom);
      if(dx||dy){surface.scrollLeft+=dx;surface.scrollTop+=dy;markDragTarget();}
    }
    if(window.requestAnimationFrame)dragScrollFrame=window.requestAnimationFrame(scrollDuringDrag);
  }
  function pointerMove(event) {
    if(!pointer||pointer.id!==event.pointerId)return;
    const threshold=event.pointerType==='touch'?12:8;if(!pointer.dragging&&Math.max(Math.abs(event.clientX-pointer.x),Math.abs(event.clientY-pointer.y))<threshold)return;
    if(!pointer.dragging) {
      pointer.dragging=true;selection={from:pointer.from,index:pointer.index};hintMove=null;
      if(pointer.target.setPointerCapture)try{pointer.target.setPointerCapture(pointer.id);pointer.captured=true;}catch(_){}
      ghost=document.createElement('div');ghost.className='drag-ghost';ghost.setAttribute('aria-hidden','true');const rect=pointer.target.getBoundingClientRect?pointer.target.getBoundingClientRect():{width:82,height:117};ghost.style.width=(rect.width||82)+'px';ghost.style.setProperty('--card-height',(rect.height||117)+'px');
      const metrics=layout(),group=E.getPublicState(game).columns[pointer.from].slice(pointer.index);ghost.style.height=(metrics.cardHeight+(group.length-1)*metrics.step)+'px';group.forEach((info,i)=>{const el=makeCard(info,pointer.from,pointer.index+i);el.style.top=(i*metrics.step)+'px';ghost.appendChild(el);});document.body.appendChild(ghost);render();
      for(const column of document.querySelectorAll('.tableau-column'))column.classList.toggle('drop-target',E.canMove(game,pointer.from,pointer.index,Number(column.dataset.column)));
      if(window.requestAnimationFrame)dragScrollFrame=window.requestAnimationFrame(scrollDuringDrag);
    }
    pointer.currentX=event.clientX;pointer.currentY=event.clientY;ghost.style.left=(event.clientX-pointer.offsetX)+'px';ghost.style.top=(event.clientY-pointer.offsetY)+'px';markDragTarget();event.preventDefault();
  }
  function pointerUp(event) {
    if(!pointer||pointer.id!==event.pointerId)return;const p=pointer,col=dropColumn(event);clearDrag();if(!p.dragging)return;
    suppressClickUntil=performance.now()+500;event.preventDefault();if(col>=0&&move(p.from,p.index,col)){focusCursor();return;}
    clearSelection();message='未放到合法目标，牌组已留在原位。';render();
  }
  function cancelDrag(event) {
    if(!pointer||event.pointerId!==undefined&&event.pointerId!==pointer.id)return;
    clearDrag();clearSelection();render();
  }
  restore();cursor={col:0,index:game.columns[0].length-1};syncClock();render();save();
  $('tableau').addEventListener('click',event=>{if(event.detail!==0&&performance.now()<suppressClickUntil){event.preventDefault();return;}const target=event.target.closest&&event.target.closest('[data-column]');if(!target)return;const index=target.dataset.index===undefined?null:Number(target.dataset.index);activateColumn(Number(target.dataset.column),index);});
  $('tableau').addEventListener('dblclick',event=>{const target=event.target.closest&&event.target.closest('.spider-card');if(target){event.preventDefault();autoMove(Number(target.dataset.column),Number(target.dataset.index));}});
  $('tableau').addEventListener('pointerdown',pointerDown);document.addEventListener('pointermove',pointerMove);document.addEventListener('pointerup',pointerUp);document.addEventListener('pointercancel',cancelDrag);document.addEventListener('lostpointercapture',cancelDrag);
  $('stockButton').addEventListener('click',deal);$('dealButton').addEventListener('click',deal);$('undoButton').addEventListener('click',undo);$('hintButton').addEventListener('click',hint);
  $('newGameButton').addEventListener('click',()=>requestNew());$('restartButton').addEventListener('click',()=>requestNew(game.suits,true));$('confirmButton').addEventListener('click',()=>{if($('confirmDialog').open&&pending)startGame(pending.suits,pending.restart);});$('winNewButton').addEventListener('click',()=>startGame(game.suits));
  $('pauseButton').addEventListener('click',()=>setPaused(!meta.paused));$('resumeButton').addEventListener('click',()=>setPaused(false));$('rulesButton').addEventListener('click',()=>openDialog('rulesDialog'));
  for(const b of document.querySelectorAll('[data-suits]'))b.addEventListener('click',()=>{const suits=Number(b.dataset.suits);if(suits!==game.suits)requestNew(suits);});
  $('autoMoveSetting').addEventListener('change',()=>{settings.autoMove=$('autoMoveSetting').checked;save();});$('animationSetting').addEventListener('change',()=>{settings.animation=$('animationSetting').checked;render();save();});
  for(const b of document.querySelectorAll('[data-close]'))b.addEventListener('click',()=>closeDialog(b.dataset.close));
  for(const d of document.querySelectorAll('dialog'))d.addEventListener('close',()=>{const id=d.getAttribute('id');if(d.open||dialogOwners.get(id)!==meta.id)return;dialogOwners.delete(id);if(id==='confirmDialog')pending=null;syncClock();render();save();});
  document.addEventListener('keydown',event=>{
    const target=event.target,control=target&&target.closest&&target.closest('input,textarea,select,[contenteditable="true"]');if(control||hasDialog()||menuOpen||document.hidden||event.altKey||event.ctrlKey||event.metaKey)return;
    if(target&&target.closest&&target.closest('a,button,summary')&&!target.closest('.spider-card')&&!target.closest('.column-slot'))return;
    const key=event.key.toLowerCase();if(key==='p'&&!event.repeat){event.preventDefault();setPaused(!meta.paused);return;}if(meta.paused)return;
    if(key==='escape'){event.preventDefault();clearDrag();clearSelection();message='已取消选牌或提示。';render();return;}
    if(['arrowleft','arrowright','arrowup','arrowdown'].includes(key)) {
      event.preventDefault();const targetCard=target&&target.closest&&target.closest('[data-column]');if(targetCard){cursor.col=Number(targetCard.dataset.column);if(targetCard.dataset.index!==undefined)cursor.index=Number(targetCard.dataset.index);}
      if(key==='arrowleft'||key==='arrowright'){cursor.col=(cursor.col+(key==='arrowleft'?9:1))%10;cursor.index=game.columns[cursor.col].length-1;}else cursor.index+=key==='arrowup'?-1:1;normalizeCursor();render();focusCursor();
    } else if((key==='enter'||key===' ')&&!event.repeat){event.preventDefault();const col=cursor.col,index=game.columns[col].length?cursor.index:null;activateColumn(col,index);}
    else if(!event.repeat&&key==='u'){event.preventDefault();undo();}else if(!event.repeat&&key==='h'){event.preventDefault();hint();}else if(!event.repeat&&key==='d'){event.preventDefault();deal();}else if(!event.repeat&&key==='n'){event.preventDefault();requestNew();}
  });
  document.addEventListener('collection-menu-change',event=>{settleClock();clearDrag();clearSelection();menuOpen=!!(event.detail&&event.detail.open);syncClock();render();});
  document.addEventListener('visibilitychange',()=>{settleClock();clearDrag();clearSelection();syncClock();render();save();});
  window.addEventListener('resize',()=>{clearDrag();clearSelection();render();});window.addEventListener('pagehide',()=>{settleClock();clearDrag();clearSelection();clockActive=false;save();});window.addEventListener('pageshow',()=>{clearDrag();clearSelection();syncClock();render();});
  setInterval(()=>{settleClock();renderTime();if(++ticks%10===0)save();},250);
})();
