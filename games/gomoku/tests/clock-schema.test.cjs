'use strict';
const assert=require('node:assert/strict');
const E=require('../engine.js');
const game=E.play(E.play(E.createGame(),7,7),7,8);
const meta={mode:'ai',difficulty:'sharp',playerSide:'black'};
const raw=E.serializeState(game,meta),decoded=E.deserializeState(raw);
assert.equal(decoded.meta.playerClockVersion,2);
assert.equal(decoded.meta.playerTimeouts,0);
assert.equal(decoded.meta.playerTimeRemainingMs,15000);
assert.equal(decoded.meta.paused,false);
const pausedRaw=E.serializeState(game,{...meta,paused:true,playerTimeRemainingMs:8134});
assert.equal(E.deserializeState(pausedRaw).meta.paused,true);
assert.equal(E.deserializeState(pausedRaw).meta.playerTimeRemainingMs,8134);
const beforePauseField=JSON.parse(raw);delete beforePauseField.paused;
assert.equal(E.deserializeState(JSON.stringify(beforePauseField)).meta.paused,false);
for(const paused of [null,'true',0,1,{},[]]){
  assert.throws(()=>E.serializeState(game,{...meta,paused}));
  const data=JSON.parse(raw);data.paused=paused;assert.throws(()=>E.deserializeState(JSON.stringify(data)));
}
const warned=E.serializeState(game,{...meta,playerTimeouts:1,playerTimeRemainingMs:8134});
assert.deepEqual(E.deserializeState(warned).game,game);
assert.equal(E.deserializeState(warned).meta.playerTimeouts,1);
assert.equal(E.deserializeState(warned).meta.playerTimeRemainingMs,8134);
for(const mutate of [
  d=>d.playerTimeouts=-1,d=>d.playerTimeouts=1.5,d=>d.playerTimeouts='1',d=>d.playerTimeouts=null,d=>d.playerTimeouts=3,
  d=>d.playerTimeouts=2,d=>d.playerTimeRemainingMs=15001,d=>d.playerClockVersion=0,d=>d.playerClockVersion='2',
  d=>d.playerClockVersion=null,d=>delete d.playerTimeouts,d=>delete d.playerTimeRemainingMs,
  d=>delete d.playerClockVersion,d=>d.mode='local',d=>d.difficulty='standard',d=>d.difficulty='casual',
  d=>d.playerClockVersion=1
]){const data=JSON.parse(warned);mutate(data);assert.throws(()=>E.deserializeState(JSON.stringify(data)));}
for(const playerTimeouts of [0,1,3])assert.throws(()=>E.serializeState(E.forfeit(game,1),{...meta,playerTimeouts,playerTimeRemainingMs:0}));
const ended=E.forfeit(game,1),endedRaw=E.serializeState(ended,{...meta,playerTimeouts:2,playerTimeRemainingMs:0});
assert.deepEqual(E.deserializeState(endedRaw).game,ended);
for(const mutate of [d=>d.playerTimeouts=1,d=>d.playerTimeRemainingMs=1,d=>d.endReason=null]){
  const data=JSON.parse(endedRaw);mutate(data);assert.throws(()=>E.deserializeState(JSON.stringify(data)));
}
// v1 saves omitted clock metadata. Old remaining time is capped, never renewed.
for(const remaining of [0,4321,15000,22000,30000,undefined]){
  const old=JSON.parse(raw);delete old.playerClockVersion;delete old.playerTimeouts;
  if(remaining===undefined)delete old.playerTimeRemainingMs;else old.playerTimeRemainingMs=remaining;
  const restored=E.deserializeState(JSON.stringify(old));
  assert.equal(restored.meta.playerClockVersion,2);assert.equal(restored.meta.playerTimeouts,0);
  assert.equal(restored.meta.playerTimeRemainingMs,Math.min(remaining??30000,15000));
  assert.deepEqual(E.deserializeState(E.serializeState(restored.game,restored.meta)),restored);
}
for(const remaining of [-1,30001,1.1,null,'100']){
  const old=JSON.parse(raw);delete old.playerClockVersion;delete old.playerTimeouts;old.playerTimeRemainingMs=remaining;
  assert.throws(()=>E.deserializeState(JSON.stringify(old)));
}
// A settled old single-timeout loss remains settled, including a subsequent save.
const legacyLoss=JSON.parse(endedRaw);delete legacyLoss.playerClockVersion;delete legacyLoss.playerTimeouts;
const oldLoss=E.deserializeState(JSON.stringify(legacyLoss));
assert.deepEqual(oldLoss.game,ended);assert.equal(oldLoss.meta.playerClockVersion,1);assert.equal(oldLoss.meta.playerTimeouts,1);
assert.deepEqual(E.deserializeState(E.serializeState(oldLoss.game,oldLoss.meta)),oldLoss);
assert.throws(()=>E.serializeState(game,{...meta,playerClockVersion:1,playerTimeouts:0,playerTimeRemainingMs:10000}));
const resumed=E.undo(oldLoss.game,2);
assert.equal(E.deserializeState(E.serializeState(resumed,{...meta,playerClockVersion:2,playerTimeouts:1})).meta.playerTimeouts,1);
// A warning may remain when the player wins by five; it is not a second loss.
let won=E.createGame();for(const move of [[7,3],[0,0],[7,4],[0,2],[7,5],[0,4],[7,6],[0,6],[7,7]])won=E.play(won,...move);
assert.equal(won.winner,1);
assert.deepEqual(E.deserializeState(E.serializeState(won,{...meta,playerTimeouts:1,playerTimeRemainingMs:5000})).game,won);
assert.throws(()=>E.serializeState(won,{...meta,playerTimeouts:2}));
console.log('Gomoku clock schema passed: strict v2 15s/two timeouts, warning persistence, natural wins, v1 migration/capping, settled legacy loss retention and undo metadata.');
