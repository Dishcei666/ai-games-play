'use strict';
const assert=require('node:assert/strict'),E=require('../js/engine.js');
const meta={id:'round-test',elapsedMs:0,paused:false,assisted:false,hints:0};
const fresh=E.createGame();assert.equal(fresh.status,'ready');assert.equal(fresh.hearts,3);
const freeze=o=>{Object.freeze(o);for(const v of Object.values(o))if(v&&typeof v==='object'&&!Object.isFrozen(v))freeze(v);return o;};
const first=E.legalMoves(fresh)[0],before=JSON.stringify(fresh),cleared=E.act(freeze(fresh),first);
assert.equal(JSON.stringify(fresh),before);assert.equal(cleared.event.type,'clear');assert.equal(cleared.game.score,100);assert.equal(cleared.game.combo,1);assert.equal(E.act(cleared.game,first),null);
const second=E.act(cleared.game,E.legalMoves(cleared.game)[0]);assert.equal(second.game.score,220);assert.equal(second.game.bestCombo,2);assert.deepEqual(E.undo(second.game),cleared.game);
for(const id of [-1,1.5,NaN,'1',999,null])assert.equal(E.act(E.createGame(),id),null);
let blockedGame=E.createGame({level:8});const blockedId=E.level(8).paths.find(p=>E.blockers(blockedGame,p.id).length>0).id;
for(let n=1;n<=3;n++){const result=E.act(blockedGame,blockedId);assert.equal(result.event.type,'blocked');assert.equal(result.game.hearts,3-n);assert.equal(result.game.score,0);assert.equal(result.game.removed.length,0);blockedGame=result.game;}
assert.equal(blockedGame.status,'lost');assert.equal(blockedGame.endReason,'hearts');assert.equal(E.act(blockedGame,blockedId),null);assert.equal(E.undo(blockedGame).hearts,1);
const stored=E.serializeState(second.game,{...meta,elapsedMs:1324,assisted:true,hints:1});assert.deepEqual(E.deserializeState(stored),{game:second.game,meta:{...meta,elapsedMs:1324,assisted:true,hints:1}});
for(const change of [d=>d.version=2,d=>d.ruleVersion='other',d=>d.levelVersion='other',d=>d.game.score++,d=>d.game.hearts=2,d=>d.game.actions.push(first),d=>d.game.removed.push(first),d=>d.meta.elapsedMs=-1,d=>d.meta.elapsedMs=1.5,d=>d.meta.paused='yes',d=>d.meta.hints=1,d=>d.game.status='won']){const data=JSON.parse(E.serializeState(cleared.game,meta));change(data);assert.throws(()=>E.deserializeState(JSON.stringify(data)));}
assert.throws(()=>E.deserializeState('{bad'));assert.throws(()=>E.createGame({level:13}));assert.throws(()=>E.createGame({mode:'unknown'}));
let timed=E.start(E.createGame({mode:'timed'}));timed=E.timeout(timed);assert.equal(timed.endReason,'timeout');assert.equal(E.undo(timed),timed);assert.equal(E.timeout(E.createGame()).status,'ready');
const limit=E.specOf(1).seconds*1000;assert.deepEqual(E.deserializeState(E.serializeState(timed,{...meta,elapsedMs:limit})).game,timed);assert.throws(()=>E.serializeState(timed,{...meta,elapsedMs:limit-1}));
let won=E.createGame();for(const id of E.level(1).solution)won=E.act(won,id).game;
assert.equal(won.status,'won');assert.equal(E.undo(won),won);assert.equal(E.act(won,first),null);assert.deepEqual(E.deserializeState(E.serializeState(won,{...meta,elapsedMs:2000})).game,won);
assert.throws(()=>E.serializeState(won,{...meta,paused:true,elapsedMs:2000}),'A completed board cannot restore an unresumable pause cover');
console.log('Arrow rules passed: immutable actions, score/combo, blocked lives, third-miss loss, undo, strict replay saves, timeouts and wins.');
