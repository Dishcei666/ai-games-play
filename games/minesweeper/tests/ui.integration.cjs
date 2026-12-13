const assert=require('node:assert/strict'), fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const Engine=require('../js/engine.js'),Solver=require('../js/solver.js');
const {fixture}=require('./ui-fixture.cjs');
const KEY='ai-collection.minesweeper.game.v1',STATS='ai-collection.minesweeper.stats.v1';
const difficultyButton=(f,key)=>f.document.querySelectorAll('[data-difficulty]').find(b=>b.dataset.difficulty===key);
const direct=fixture();
for(const [key,rows,cols,mines]of [['medium',16,16,40],['hard',16,30,99],['easy',9,9,10]]){
  const oldBoard=direct.api.state;
  difficultyButton(direct,key).fire('click');
  assert(direct.document.getElementById('confirmDialog').open);assert.equal(direct.api.state,oldBoard);
  direct.document.getElementById('confirmNewButton').fire('click');
  assert.equal(direct.api.state.rows,rows);assert.equal(direct.api.state.cols,cols);assert.equal(direct.api.state.mineCount,mines);
  assert.equal(direct.api.cellButtons.length,rows*cols);assert.equal(direct.api.state.status,'ready');assert.equal(direct.api.state.board,null);
  assert.equal(direct.api.meta.difficulty,key);assert.equal(direct.api.settings.difficulty,key);assert.equal(difficultyButton(direct,key).getAttribute('aria-pressed'),'true');
  assert.equal(direct.document.getElementById('confirmDialog').open,false,'confirmation closes after the untouched board changes');
  assert.equal(JSON.parse(direct.storage.get(KEY)).settings.difficulty,key);
  const id=direct.api.meta.id;difficultyButton(direct,key).fire('click');assert.equal(direct.api.meta.id,id,'reselecting the active difficulty must not restart');
}
direct.api.act(40,'reveal');direct.tick(1000);const activeId=direct.api.meta.id;difficultyButton(direct,'easy').fire('click');
assert.equal(direct.api.meta.id,activeId);assert.equal(direct.document.getElementById('confirmDialog').open,false);assert.equal(direct.api.meta.elapsed,1000);
for(const dismiss of ['continue','close-button','native-close']){
  const cancel=fixture(),cel=id=>cancel.document.getElementById(id);cancel.api.act(40,'reveal');cancel.tick(1300);cancel.api.save();
  const id=cancel.api.meta.id,state=cancel.api.state;difficultyButton(cancel,'hard').fire('click');
  assert.equal(cel('confirmDialog').open,true,'difficulty click itself must ask to replace an active game');assert.match(cel('confirmDescription').textContent,/困难，16 × 30，99/);
  assert.equal(cancel.api.state,state);assert.equal(cancel.api.settings.difficulty,'easy');assert.equal(difficultyButton(cancel,'easy').getAttribute('aria-pressed'),'true');
  assert.equal(JSON.parse(cancel.storage.get(KEY)).settings.difficulty,'easy','pending confirmation must not overwrite the saved active difficulty');
  const atPrompt=cancel.api.meta.elapsed;cancel.tick(4000);assert.equal(cancel.api.meta.elapsed,atPrompt);
  if(dismiss==='native-close')cel('confirmDialog').close();
  else cancel.document.querySelectorAll('[data-close]').find(b=>b.dataset.close==='confirmDialog'&&(dismiss==='continue'?!b.getAttribute('aria-label'):b.getAttribute('aria-label')==='关闭')).fire('click');
  assert.equal(cel('confirmDialog').open,false);assert.equal(cancel.api.meta.id,id);assert.equal(cancel.api.state,state);assert.equal(cancel.api.settings.difficulty,'easy');
  cel('confirmNewButton').fire('click');assert.equal(cancel.api.meta.id,id,'dismissal must clear the pending replacement');
  cancel.tick(1000);assert.equal(cancel.api.meta.elapsed,atPrompt+1000,'the original clock resumes after cancellation');cancel.api.save();
  const reload=fixture(new Map(cancel.storage));assert.equal(reload.api.meta.id,id);assert.equal(reload.api.settings.difficulty,'easy');assert.equal(reload.api.meta.elapsed,atPrompt+1000);assert.equal(reload.api.state.moves,state.moves);
}
const flaggedSwitch=fixture();flaggedSwitch.api.act(0,'flag');difficultyButton(flaggedSwitch,'medium').fire('click');
assert.equal(flaggedSwitch.document.getElementById('confirmDialog').open,true,'ready boards with flags still have progress');
flaggedSwitch.document.getElementById('confirmNewButton').fire('click');assert.equal(flaggedSwitch.api.meta.difficulty,'medium');assert.equal(flaggedSwitch.api.cellButtons.length,256);assert.equal(Engine.countFlags(flaggedSwitch.api.state),0);
const f=fixture(),{api,document}=f,el=id=>document.getElementById(id);
assert.equal(api.cellButtons.length,81);assert.equal(api.state.status,'ready');assert.equal(el('hintButton').disabled,true);f.tick(5000);assert.equal(api.meta.elapsed,0);
api.cellButtons[0].fire('contextmenu');assert.equal(api.state.flags[0],true);f.tick(5000);assert.equal(api.meta.elapsed,0);api.cellButtons[0].fire('click');assert.equal(api.state.board,null);api.cellButtons[0].fire('contextmenu');assert.equal(api.state.flags[0],false);
api.cellButtons[40].fire('click');assert.equal(api.state.status,'playing');assert.equal(api.state.firstIndex,40);assert.equal(api.state.board[40],0);assert(Engine.neighbors(9,9,40).every(i=>api.state.board[i]===0));f.tick(2200);assert.equal(el('timerCounter').textContent,'002');assert.equal(api.meta.elapsed,2200);
for(let i=0;i<81;i++)if(!api.state.revealed[i]&&!api.state.flags[i]){assert.equal(api.cellButtons[i].textContent,'');assert.equal(api.cellButtons[i].className,'mine-cell');assert.match(api.cellButtons[i].getAttribute('aria-label'),/列，未翻开$/);assert.deepEqual(Object.keys(api.cellButtons[i].dataset),['index']);}
const elapsed=api.meta.elapsed;el('rulesButton').fire('click');assert(el('rulesDialog').open);f.tick(6000);assert.equal(api.meta.elapsed,elapsed);document.querySelectorAll('[data-close]').find(b=>b.dataset.close==='rulesDialog').fire('click');f.tick(1000);assert.equal(api.meta.elapsed,elapsed+1000);
document.fire('collection-menu-change',{detail:{open:true}});const menuTime=api.meta.elapsed;f.tick(4000);assert.equal(api.meta.elapsed,menuTime);document.fire('collection-menu-change',{detail:{open:false}});f.tick(1000);assert.equal(api.meta.elapsed,menuTime+1000);
document.hidden=true;document.fire('visibilitychange');const hiddenTime=api.meta.elapsed;f.tick(9000);assert.equal(api.meta.elapsed,hiddenTime);document.hidden=false;document.fire('visibilitychange');f.tick(1000);assert.equal(api.meta.elapsed,hiddenTime+1000);
el('pauseButton').fire('click');assert.equal(api.meta.paused,true);assert.equal(el('pauseCover').hidden,false);assert(api.cellButtons.every(b=>b.disabled));const paused=api.meta.elapsed;const covered=api.state.revealed.findIndex(v=>!v);api.act(covered,'reveal');f.tick(5000);assert.equal(api.meta.elapsed,paused);assert.equal(api.state.revealed[covered],false);el('resumeButton').fire('click');f.tick(1000);assert.equal(api.meta.elapsed,paused+1000);
api.save();const restored=fixture(new Map(f.storage));assert.equal(restored.api.state.board.join(''),api.state.board.join(''));assert.equal(restored.api.meta.elapsed,api.meta.elapsed);assert.equal(restored.api.state.moves,api.state.moves);assert.equal(restored.document.getElementById('resultDialog').open,false);
const pendingId=api.meta.id;difficultyButton(f,'medium').fire('click');assert.equal(api.meta.id,pendingId);assert(el('confirmDialog').open);assert.equal(api.settings.difficulty,'easy');const confirmTime=api.meta.elapsed;f.tick(4000);assert.equal(api.meta.elapsed,confirmTime);el('confirmNewButton').fire('click');assert.equal(api.state.rows,16);assert.equal(api.state.mineCount,40);assert.equal(api.cellButtons.length,256);assert.equal(api.meta.elapsed,0);assert.equal(api.settings.difficulty,'medium');assert.equal(api.meta.difficulty,'medium');assert.equal(difficultyButton(f,'medium').getAttribute('aria-pressed'),'true');
api.startGame({rows:9,cols:9,mines:10,difficulty:'easy'});const touchCell=api.cellButtons[0];touchCell.fire('pointerdown',{pointerType:'touch',pointerId:1,clientX:0,clientY:0});f.tick(600);assert.equal(api.state.flags[0],true);touchCell.fire('contextmenu');assert.equal(api.state.flags[0],true,'native touch menu must not toggle long-press flag twice');touchCell.fire('pointerup',{pointerId:1});touchCell.fire('click');assert.equal(api.state.revealed[0],false);assert.equal(api.state.flags[0],true);
const drag=api.cellButtons[1];drag.fire('pointerdown',{pointerType:'touch',pointerId:2,clientX:0,clientY:0});drag.fire('pointermove',{pointerId:2,clientX:35,clientY:0});f.tick(700);drag.fire('pointerup',{pointerId:2});drag.fire('click');assert.equal(api.state.flags[1],false);assert.equal(api.state.revealed[1],false);
const cancelled=api.cellButtons[2];cancelled.fire('pointerdown',{pointerType:'touch',pointerId:3,clientX:0,clientY:0});cancelled.fire('pointercancel',{pointerId:3});f.tick(700);cancelled.fire('click');assert.equal(api.state.flags[2],false);assert.equal(api.state.revealed[2],false);
const pan=api.cellButtons[3];pan.fire('pointerdown',{pointerType:'touch',pointerId:4,clientX:0,clientY:0});el('boardScroll').fire('scroll');f.tick(700);pan.fire('pointerup',{pointerId:4});pan.fire('click');assert.equal(api.state.flags[3],false);assert.equal(api.state.revealed[3],false);
const early=api.cellButtons[6];early.fire('pointerdown',{pointerType:'touch',pointerId:5,clientX:0,clientY:0});f.tick(400);early.fire('contextmenu');assert.equal(api.state.flags[6],true,'native menu before long-press timer must flag exactly once');f.tick(300);document.fire('pointerup',{pointerId:5});early.fire('click');assert.equal(api.state.flags[6],true);assert.equal(api.state.revealed[6],false);
const exitBoard=api.cellButtons[7];exitBoard.fire('pointerdown',{pointerType:'pen',pointerId:6,clientX:0,clientY:0});document.fire('pointermove',{pointerId:6,clientX:80,clientY:0});document.fire('pointerup',{pointerId:6});f.tick(700);exitBoard.fire('click');assert.equal(api.state.flags[7],false);assert.equal(api.state.revealed[7],false);
const cancelOutside=api.cellButtons[8];cancelOutside.fire('pointerdown',{pointerType:'pen',pointerId:7,clientX:0,clientY:0});document.fire('pointercancel',{pointerId:7});f.tick(700);cancelOutside.fire('click');assert.equal(api.state.flags[8],false);assert.equal(api.state.revealed[8],false);
document.fire('keydown',{key:'ArrowRight',target:api.cellButtons[4]});assert.equal(document.activeElement,api.cellButtons[5]);document.fire('keydown',{key:'f',target:api.cellButtons[5]});assert.equal(api.state.flags[5],true);document.fire('keydown',{key:' ',target:api.cellButtons[5]});assert.equal(api.state.flags[5],false);
for(const modifier of ['ctrlKey','metaKey','altKey']){let prevented=false;const before=api.state.flags[5];document.fire('keydown',{key:'f',target:api.cellButtons[5],[modifier]:true,preventDefault(){prevented=true;}});assert.equal(prevented,false,'modified F must preserve browser shortcut');assert.equal(api.state.flags[5],before);}
for(const tag of ['button','input','select','a']){const external=document.createElement(tag);let prevented=false;document.fire('keydown',{key:'r',target:external,preventDefault(){prevented=true;}});assert.equal(prevented,false);}
document.querySelectorAll('[data-click-mode]').find(b=>b.dataset.clickMode==='flag').fire('click');api.cellButtons[4].fire('click');assert.equal(api.state.flags[4],true);assert.equal(api.state.board,null);
document.querySelectorAll('[data-cell-size]').find(b=>b.dataset.cellSize==='44').fire('click');assert.equal(el('mineFrame').style['--cell'],'44px');
const custom=fixture(),cu=id=>custom.document.getElementById(id);difficultyButton(custom,'custom').fire('click');cu('confirmNewButton').fire('click');
assert.equal(custom.api.state.rows,16);assert.equal(custom.api.state.cols,16);assert.equal(custom.api.state.mineCount,40);assert.equal(custom.api.meta.difficulty,'custom');assert.equal(custom.api.settings.difficulty,'custom');assert.equal(cu('customSettings').hidden,false);assert.equal(cu('confirmDialog').open,false);
const customId=custom.api.meta.id;cu('customRows').value='7';cu('customRows').fire('input');cu('customCols').value='30';cu('customMines').value='20';cu('applyCustomButton').fire('click');
assert.equal(custom.api.meta.id,customId);assert.equal(custom.api.state.rows,16);assert.equal(cu('customError').hidden,false);assert.equal(cu('confirmDialog').open,false);
for(const [id,value]of [['customRows','24'],['customCols','30'],['customMines','252']]){cu(id).value=value;cu(id).fire('input');assert.equal(custom.api.meta.id,customId,'typing custom parameters must not rebuild the board');}
assert.equal(cu('customError').hidden,true);assert.match(cu('pendingSettings').textContent,/应用自定义/);cu('applyCustomButton').fire('click');cu('confirmNewButton').fire('click');
assert.equal(custom.api.state.rows,24);assert.equal(custom.api.state.cols,30);assert.equal(custom.api.state.mineCount,252);assert.equal(custom.api.cellButtons.length,720);assert.equal(cu('confirmDialog').open,false);
custom.api.act(375,'reveal');assert.equal(custom.api.state.status,'playing');custom.tick(1500);const largeId=custom.api.meta.id,largeState=custom.api.state;
for(const [id,value]of [['customMines','20'],['customRows','8'],['customCols','8']]){cu(id).value=value;cu(id).fire('input');}
cu('applyCustomButton').fire('click');assert.equal(cu('confirmDialog').open,true);assert.equal(custom.api.state,largeState);assert.match(cu('confirmDescription').textContent,/自定义，8 × 8，20/);custom.tick(4000);assert.equal(custom.api.meta.elapsed,1500);
custom.document.querySelectorAll('[data-close]').find(b=>b.dataset.close==='confirmDialog'&&!b.getAttribute('aria-label')).fire('click');assert.equal(custom.api.meta.id,largeId);custom.tick(1000);assert.equal(custom.api.meta.elapsed,2500);
assert.equal(cu('customRows').value,'24');assert.equal(custom.api.settings.custom.rows,24);
for(const [id,value]of [['customMines','20'],['customRows','8'],['customCols','8']]){cu(id).value=value;cu(id).fire('input');}
cu('applyCustomButton').fire('click');cu('confirmNewButton').fire('click');assert.equal(custom.api.state.rows,8);assert.equal(custom.api.state.cols,8);assert.equal(custom.api.state.mineCount,20);assert.equal(custom.api.cellButtons.length,64);assert.equal(custom.api.meta.elapsed,0);assert.equal(custom.api.settings.difficulty,'custom');
difficultyButton(custom,'medium').fire('click');cu('confirmNewButton').fire('click');assert.equal(custom.api.cellButtons.length,256);difficultyButton(custom,'custom').fire('click');cu('confirmNewButton').fire('click');assert.equal(custom.api.cellButtons.length,64);assert.equal(custom.api.state.mineCount,20,'returning to custom uses the last valid custom parameters');
cu('customRows').value='7';cu('customRows').fire('input');assert.equal(cu('customError').hidden,false);
difficultyButton(custom,'easy').fire('click');cu('confirmNewButton').fire('click');assert.equal(custom.api.cellButtons.length,81);assert.equal(cu('customSettings').hidden,true);assert.equal(cu('customError').hidden,true);
difficultyButton(custom,'custom').fire('click');cu('confirmNewButton').fire('click');assert.equal(custom.api.cellButtons.length,64);assert.equal(custom.api.state.mineCount,20);assert.equal(cu('customSettings').hidden,false);assert.equal(cu('customError').hidden,true);
assert.equal(cu('customRows').value,'8');assert.equal(cu('customCols').value,'8');assert.equal(cu('customMines').value,'20','an invalid discarded draft must not prevent returning to the last valid custom board');
const oldPending=JSON.parse(custom.storage.get(KEY));oldPending.settings.difficulty='hard';const aligned=fixture(new Map([[KEY,JSON.stringify(oldPending)]]));assert.equal(aligned.api.settings.difficulty,'custom');assert.equal(difficultyButton(aligned,'custom').getAttribute('aria-pressed'),'true');assert.equal(aligned.api.cellButtons.length,64);

const chord=fixture();chord.api.act(40,'reveal');const chordIndex=chord.api.state.revealed.findIndex((open,i)=>open&&chord.api.state.counts[i]>0&&Engine.neighbors(9,9,i).some(j=>!chord.api.state.revealed[j]&&!chord.api.state.board[j]));assert(chordIndex>=0);
for(const i of Engine.neighbors(9,9,chordIndex))if(chord.api.state.board[i])chord.api.act(i,'flag');chord.document.querySelectorAll('[data-click-mode]').find(b=>b.dataset.clickMode==='flag').fire('click');const beforeChord=Engine.countRevealed(chord.api.state);chord.api.cellButtons[chordIndex].fire('click');assert(Engine.countRevealed(chord.api.state)>beforeChord,'clicking revealed number expands safely even in flag click mode');assert.notEqual(chord.api.state.status,'lost');

const h=fixture(new Map(),{getHint:publicState=>{assert.equal('board'in publicState,false);return Solver.getHint(publicState);}});h.api.cellButtons[40].fire('click');let hint=Solver.getHint(Engine.getPublicState(h.api.state));assert(hint);h.api.showHint();assert(h.api.hint);assert.equal(h.api.meta.assisted,true);assert.equal(h.document.getElementById('hintPanel').hidden,false);const hintIndex=h.api.hint.index,hintAction=h.api.hint.action;assert.deepEqual(Object.keys(h.api.cellButtons[hintIndex].scrollOptions).sort(),['block','inline']);h.api.applyHint();assert.equal(h.api.hint,null);if(hintAction==='reveal')assert(h.api.state.revealed[hintIndex]);else assert.equal(h.api.state.flags[hintIndex],hintAction==='flag');
const none=fixture(new Map(),{getHint:()=>null});none.api.act(40,'reveal');none.api.showHint();assert.match(none.document.getElementById('gameMessage').textContent,/不代表一定需要猜测/);assert.equal(none.api.meta.assisted,false);
const lose=fixture();lose.api.act(40,'reveal');const mine=lose.api.state.board.findIndex(Boolean),safeCovered=lose.api.state.board.findIndex((v,i)=>!v&&!lose.api.state.revealed[i]);lose.api.act(safeCovered,'flag');lose.tick(4100);lose.api.act(mine,'reveal');assert.equal(lose.api.state.status,'lost');assert.equal(lose.api.stats.losses,1);assert.equal(lose.document.getElementById('resultDialog').open,true);assert.equal(lose.document.getElementById('resultMark').textContent,'负');assert(lose.api.cellButtons[safeCovered].className.includes('wrong-flag'));assert.equal(lose.document.getElementById('resultBV').textContent,String(Engine.threeBV(lose.api.state)));lose.tick(8000);assert.equal(lose.api.meta.elapsed,4100);const loseRestore=fixture(lose.storage);assert.equal(loseRestore.api.stats.losses,1);
const win=fixture();win.api.act(40,'reveal');win.tick(5200);for(let i=0;i<81;i++)if(!win.api.state.board[i]&&!win.api.state.revealed[i])win.api.act(i,'reveal');assert.equal(win.api.state.status,'won');assert.equal(win.api.stats.wins,1);assert.equal(win.document.getElementById('mineCounter').textContent,'000');assert.equal(win.api.stats.best.easy,5200);assert.equal(win.document.getElementById('currentBestTime').textContent,'00:05','a new winning record is immediately visible in the first panel');assert.equal(win.document.getElementById('resultMark').textContent,'胜');assert.equal(fixture(win.storage).api.stats.wins,1);
const assisted=fixture();assisted.api.act(40,'reveal');assisted.api.showHint();assert(assisted.api.meta.assisted);for(let i=0;i<81;i++)if(!assisted.api.state.board[i]&&!assisted.api.state.revealed[i])assisted.api.act(i,'reveal');assert.equal(assisted.api.stats.wins,1);assert.equal(assisted.api.stats.best.easy,null);
for(const bad of ['{"broken":',JSON.stringify({...JSON.parse(win.storage.get(KEY)),version:99}),JSON.stringify({...JSON.parse(win.storage.get(KEY)),settings:{...win.api.settings,difficulty:'__proto__'}})]){const corrupted=fixture(new Map([[KEY,bad]]));assert.equal(corrupted.api.state.status,'ready');assert.match(corrupted.document.getElementById('gameMessage').textContent,/不兼容|完整性/);}
const poisoned=JSON.parse(win.storage.get(KEY));poisoned.state.counts[0]=9;const repaired=fixture(new Map([[KEY,JSON.stringify(poisoned)]]));assert.equal(repaired.api.state.status,'ready');assert(Engine.validateState(repaired.api.state));
const longpressChord=fixture();longpressChord.api.cellButtons[40].fire('click');
const numberedTarget=longpressChord.api.state.revealed.findIndex((open,i)=>open&&longpressChord.api.state.counts[i]>0&&Engine.neighbors(9,9,i).some(j=>!longpressChord.api.state.revealed[j]&&!longpressChord.api.state.board[j]));assert(numberedTarget>=0);
for(const i of Engine.neighbors(9,9,numberedTarget))if(longpressChord.api.state.board[i])longpressChord.api.act(i,'flag');
const beforeLongpress=Engine.countRevealed(longpressChord.api.state),movesBefore=longpressChord.api.state.moves;
longpressChord.api.cellButtons[numberedTarget].fire('pointerdown',{pointerType:'touch',pointerId:21,clientX:0,clientY:0});longpressChord.tick(600);
assert.equal(Engine.countRevealed(longpressChord.api.state),beforeLongpress,'holding a number previews without executing');
assert(longpressChord.api.cellButtons.some(cell=>cell.className.includes('chord-preview')));
longpressChord.api.cellButtons[numberedTarget].fire('pointerup',{pointerId:21});
assert(Engine.countRevealed(longpressChord.api.state)>beforeLongpress,'release executes the previewed chord');
assert.equal(longpressChord.api.state.moves,movesBefore+1);assert.notEqual(longpressChord.api.state.status,'lost');
assert(!longpressChord.api.cellButtons.some(cell=>cell.className.includes('chord-preview')));
longpressChord.api.cellButtons[numberedTarget].fire('click');
assert.equal(longpressChord.api.state.moves,movesBefore+1,'the trailing click right after a long-press chord stays suppressed');
const otherCell=longpressChord.api.state.revealed.findIndex((open,i)=>!open&&!longpressChord.api.state.board[i]&&i!==numberedTarget);assert(otherCell>=0);
longpressChord.api.cellButtons[otherCell].fire('click');
assert.equal(longpressChord.api.state.revealed[otherCell],true,'a normal tap on another cell inside the old 1.2s window is no longer swallowed');
assert.notEqual(longpressChord.api.state.status,'lost');
const blankTarget=longpressChord.api.state.revealed.findIndex((open,i)=>open&&longpressChord.api.state.counts[i]===0);assert(blankTarget>=0);
const blankMoves=longpressChord.api.state.moves;
longpressChord.api.cellButtons[blankTarget].fire('pointerdown',{pointerType:'touch',pointerId:22,clientX:0,clientY:0});longpressChord.tick(600);longpressChord.api.cellButtons[blankTarget].fire('pointerup',{pointerId:22});
assert.equal(longpressChord.api.state.moves,blankMoves,'long-press on a revealed blank neither flags nor counts a move');
assert.equal(longpressChord.api.state.flags[blankTarget],false);

const flagNotice=fixture();flagNotice.api.cellButtons[40].fire('click');
const coveredCell=flagNotice.api.state.revealed.findIndex(open=>!open);assert(coveredCell>=0);
flagNotice.api.cellButtons[coveredCell].fire('contextmenu');assert.equal(flagNotice.api.state.flags[coveredCell],true);
flagNotice.api.cellButtons[coveredCell].fire('click');
assert.equal(flagNotice.api.state.revealed[coveredCell],false);assert.equal(flagNotice.api.state.flags[coveredCell],true);
assert.match(flagNotice.document.getElementById('gameMessage').textContent,/已插旗/,'clicking a flagged cell in reveal mode must explain instead of staying silent');

const nativeChord=fixture();nativeChord.api.act(40,'reveal');
const nativeNumber=nativeChord.api.state.revealed.findIndex((open,i)=>open&&nativeChord.api.state.counts[i]>0&&Engine.neighbors(9,9,i).some(j=>!nativeChord.api.state.revealed[j]&&!nativeChord.api.state.board[j]));
assert(nativeNumber>=0);for(const i of Engine.neighbors(9,9,nativeNumber))if(nativeChord.api.state.board[i])nativeChord.api.act(i,'flag');
const nativeBefore=Engine.countRevealed(nativeChord.api.state),nativeMoves=nativeChord.api.state.moves,nativeCell=nativeChord.api.cellButtons[nativeNumber];
nativeCell.fire('pointerdown',{pointerType:'touch',pointerId:23,clientX:0,clientY:0});nativeChord.tick(400);nativeCell.fire('contextmenu');
assert.equal(Engine.countRevealed(nativeChord.api.state),nativeBefore,'the native touch menu must not execute before release');
nativeChord.tick(300);nativeCell.fire('pointerup',{pointerId:23});
assert(Engine.countRevealed(nativeChord.api.state)>nativeBefore);
assert.equal(nativeChord.api.state.moves,nativeMoves+1);nativeCell.fire('click');assert.equal(nativeChord.api.state.moves,nativeMoves+1,'the timer and synthetic click must not chord twice');

for(const cancellation of ['pointercancel','pointerleave','drag','scroll','blur','menu','pause']){
  const preview=fixture();preview.api.act(40,'reveal');const number=preview.api.state.revealed.findIndex((open,i)=>open&&preview.api.state.counts[i]>0&&Engine.neighbors(9,9,i).some(j=>!preview.api.state.revealed[j]));
  const cell=preview.api.cellButtons[number],before=JSON.stringify(preview.api.state);
  const targets=Engine.neighbors(9,9,number).filter(i=>!preview.api.state.revealed[i]&&!preview.api.state.flags[i]);
  cell.fire('pointerdown',{pointerType:'mouse',button:0,pointerId:34,clientX:20,clientY:20});
  assert.deepEqual(Array.from(preview.api.cellButtons.flatMap((b,i)=>b.className.includes('chord-preview')?[i]:[])),targets,'preview includes every unflagged covered neighbor, regardless of private contents');
  if(cancellation==='drag')preview.document.fire('pointermove',{pointerId:34,clientX:40,clientY:20});
  else if(cancellation==='scroll')preview.document.getElementById('boardScroll').fire('scroll');
  else if(cancellation==='blur')preview.fireWindow('blur');
  else if(cancellation==='menu')preview.document.fire('collection-menu-change',{detail:{open:true}});
  else if(cancellation==='pause')preview.api.setPaused(true);
  else cell.fire(cancellation,{pointerId:34});
  preview.document.fire('pointerup',{pointerId:34,clientX:20,clientY:20});cell.fire('click');
  assert(!preview.api.cellButtons.some(b=>b.className.includes('chord-preview')),'cancel clears all preview squares: '+cancellation);
  assert.equal(JSON.stringify(preview.api.state),before,'cancel cannot execute a chord: '+cancellation);
}

const defaultSize=fixture();assert.equal(defaultSize.api.settings.cellSize,0);assert.equal(defaultSize.document.getElementById('mineFrame').style['--cell'],'48px');
const legacySize=JSON.parse(defaultSize.storage.get(KEY));legacySize.settings.cellSize=36;
const legacyView=fixture(new Map([[KEY,JSON.stringify(legacySize)]]));assert.equal(legacyView.document.getElementById('mineFrame').style['--cell'],'36px','an explicit old size choice remains honored');

const wrongChord=fixture();wrongChord.api.act(40,'reveal');
const wrongNumber=wrongChord.api.state.revealed.findIndex((open,i)=>open&&wrongChord.api.state.counts[i]>0&&Engine.neighbors(9,9,i).filter(j=>!wrongChord.api.state.revealed[j]&&!wrongChord.api.state.board[j]).length>=wrongChord.api.state.counts[i]);
assert(wrongNumber>=0);
const falseFlags=Engine.neighbors(9,9,wrongNumber).filter(i=>!wrongChord.api.state.revealed[i]&&!wrongChord.api.state.board[i]).slice(0,wrongChord.api.state.counts[wrongNumber]);
for(const i of falseFlags)wrongChord.api.act(i,'flag');
const wrongCell=wrongChord.api.cellButtons[wrongNumber];wrongCell.fire('pointerdown',{pointerType:'mouse',button:0,pointerId:35,clientX:10,clientY:10});
assert.equal(wrongChord.api.state.status,'playing','a preview never inspects mines or executes early');
wrongCell.fire('pointerup',{pointerId:35,clientX:10,clientY:10});assert.equal(wrongChord.api.state.status,'lost','matching flag count with wrong positions still detonates on release');

// The first-screen record follows the actual board, including pending/cancelled
// replacements; ordinary independent records never leak into no-guess/custom.
const recordStats={wins:5,losses:3,best:{easy:12345,medium:67654,hard:null},recorded:['legacy']};
const records=fixture(new Map([[STATS,JSON.stringify(recordStats)]])),recordEl=id=>records.document.getElementById(id);
assert.equal(recordEl('currentBestTime').textContent,'00:12');assert.equal(recordEl('currentBestContext').textContent,'简单 · 普通随机');
difficultyButton(records,'medium').fire('click');recordEl('confirmNewButton').fire('click');assert.equal(recordEl('currentBestTime').textContent,'01:07');assert.equal(recordEl('currentBestContext').textContent,'中等 · 普通随机');
difficultyButton(records,'hard').fire('click');recordEl('confirmNewButton').fire('click');assert.equal(recordEl('currentBestTime').textContent,'—');assert.match(recordEl('currentBestNote').textContent,/首个纪录/);
difficultyButton(records,'easy').fire('click');recordEl('confirmNewButton').fire('click');records.api.act(40,'reveal');difficultyButton(records,'medium').fire('click');
assert.equal(recordEl('currentBestTime').textContent,'00:12','a pending replacement must keep the actual board record');
records.document.querySelectorAll('[data-close]').find(b=>b.dataset.close==='confirmDialog'&&!b.getAttribute('aria-label')).fire('click');assert.equal(recordEl('currentBestContext').textContent,'简单 · 普通随机');
records.api.showHint();assert.equal(recordEl('currentBestTime').textContent,'00:12');assert.match(recordEl('currentBestNote').textContent,/本局已使用提示/);
records.api.startGame({rows:9,cols:9,mines:10,difficulty:'easy',generationMode:'noguess'});assert.equal(recordEl('currentBestTime').textContent,'—');assert.match(recordEl('currentBestContext').textContent,/简单 · 尝试无猜/);assert.match(recordEl('currentBestNote').textContent,/不计普通随机纪录/);
const noGuessFallback=JSON.parse(records.storage.get(KEY));noGuessFallback.state=Engine.reveal(noGuessFallback.state,40);noGuessFallback.meta.generationStatus='fallback';const fallbackRecord=fixture(new Map([[KEY,JSON.stringify(noGuessFallback)],[STATS,JSON.stringify(recordStats)]]));
assert.match(fallbackRecord.document.getElementById('currentBestContext').textContent,/已回退/);assert.match(fallbackRecord.document.getElementById('currentBestNote').textContent,/仍不计普通随机纪录/);
records.api.startGame({rows:16,cols:16,mines:40,difficulty:'custom',generationMode:'normal'});assert.equal(recordEl('currentBestTime').textContent,'—');assert.equal(recordEl('currentBestContext').textContent,'自定义 · 普通随机');assert.match(recordEl('currentBestNote').textContent,/不计标准最快纪录/);
records.api.startGame({rows:16,cols:16,mines:40,difficulty:'medium',generationMode:'normal'});const restoredRecord=fixture(records.storage);assert.equal(restoredRecord.document.getElementById('currentBestTime').textContent,'01:07');assert.deepEqual(JSON.parse(records.storage.get(STATS)),recordStats,'surfacing old records must not alter the statistics schema or values');
console.log('Minesweeper UI integration passed: confirmed difficulty switching, active-difficulty no-op, confirmation/cancel/close/native-close and restored selection, first reveal/flag timer, no covered DOM leaks, dialogs/menu/hidden/pause clocks, validated restore, right-click/touch long-press/pan/cancel, keyboard scopes, click mode, cell sizes, custom confirmed selection/draft/explicit apply/bounds/confirmation, public-only hint preview/apply, win/loss/3BV, first-screen record buckets and update/restore, best exclusion, counted-once results, corrupt-save rejection.');
