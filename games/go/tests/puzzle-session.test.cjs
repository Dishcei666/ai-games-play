'use strict';
const assert=require('node:assert/strict');
const E=require('../engine.js'),P=require('../puzzles.js'),S=require('../puzzle-session.js');
const puzzle=id=>P.list.find(p=>p.id===id);
function complete(p,s=S.create(E,p)){
  for(let turn=0;turn<32&&['playing','opponent'].includes(s.phase);turn++){
    const result=s.phase==='opponent'?S.advanceOpponent(E,p,s):S.attempt(E,p,s,S.hint(p,s,3).points[0]);assert(result.ok,p.id);s=result.session;
  }
  assert.equal(s.phase,'solved',p.id);assert(P.evaluate(E,p,s.game));return s;
}
for(const p of P.list){
  const initial=S.create(E,p),before=JSON.stringify(initial),done=complete(p);
  assert.equal(done.stars,3);assert.equal(JSON.stringify(initial),before);
  const restored=S.restore(E,p,S.serialize(done));assert(restored);assert.deepEqual(restored.game,done.game);assert.equal(restored.stars,3);
  assert.equal(S.attempt(E,p,done,0).ok,false);
}
const p=puzzle('snapback');let s=S.create(E,p);
assert.equal(S.hint(p,s,1).points.length,0);assert(S.hint(p,s,2).points.length>=3);assert.deepEqual(S.hint(p,s,3).line,[10,11,10]);
s=S.attempt(E,p,s,10).session;assert.equal(s.phase,'opponent');assert.equal(s.path.length,1);
assert.equal(S.attempt(E,p,s,11).ok,false,'Cannot play for the defender');
s=S.advanceOpponent(E,p,s).session;assert.equal(s.phase,'playing');assert.equal(s.game.board[10],0,'The sacrificed stone was actually captured');
const saved=S.restore(E,p,S.serialize(s));assert.deepEqual(saved.path,[10,11]);
assert.equal(S.undo(E,p,s).path.length,0);s=S.attempt(E,p,s,10).session;assert.equal(s.phase,'solved');assert(s.game.captures[1]>=7);
const unknown=S.attempt(E,puzzle('one-liberty'),S.create(E,puzzle('one-liberty')),79).session;assert.equal(unknown.phase,'unknown');assert.equal(unknown.errors,0);assert.equal(unknown.stars,0);
const escape=puzzle('escape'),failed=S.attempt(E,escape,S.create(E,escape),80).session;
assert.equal(failed.phase,'failed');assert.equal(failed.errors,1);assert.deepEqual(failed.refutation,[41]);
let preview=failed.game;for(const i of failed.refutation)preview=E.play(preview,i).game;assert.equal(preview.board[40],0,'The explanation has a real capture');
let retry=S.undo(E,escape,failed);assert.equal(retry.errors,1);assert.equal(complete(escape,retry).stars,2);
retry=S.attempt(E,escape,retry,80).session;assert.equal(complete(escape,S.undo(E,escape,retry)).stars,1);
assert.equal(complete(escape,S.useHint(S.create(E,escape),1)).stars,3);assert.equal(complete(escape,S.useHint(S.create(E,escape),2)).stars,2);assert.equal(complete(escape,S.useHint(S.create(E,escape),3)).stars,1);
const longer=puzzle('eye-orders');let alt=S.create(E,longer);for(const i of [2,80,11])alt=alt.phase==='opponent'?S.advanceOpponent(E,longer,alt).session:S.attempt(E,longer,alt,i).session;assert.equal(alt.phase,'solved');assert.equal(alt.grade,'valid');
const raw=JSON.parse(S.serialize(s));
for(const patch of [{puzzleId:'escape'},{puzzleVersion:999},{path:[10,10]},{path:[10,11,10,80]},{path:Array(33).fill(0)},{errors:-1},{hintLevel:4}])assert.equal(S.restore(E,p,{...raw,...patch}),null);
const fake={...JSON.parse(S.serialize(S.create(E,p))),phase:'solved',stars:3,game:s.game};assert.equal(S.restore(E,p,fake).phase,'playing','Stored wins and boards are not trusted, only legal replay is');
const oldUnknown={version:1,puzzleId:'one-liberty',puzzleVersion:2,path:[80],errors:0,hintLevel:0};
const upgraded=S.restore(E,puzzle('one-liberty'),oldUnknown);assert(upgraded);assert.equal(upgraded.phase,'failed');assert.equal(upgraded.errors,1);assert.equal(upgraded.migratedErrors,1);assert.deepEqual(upgraded.path,[80]);
const again=S.restore(E,puzzle('one-liberty'),S.serialize(upgraded));assert.equal(again.errors,1);assert.equal(again.migratedErrors,0,'Reclassification is not counted again after refresh');
assert.equal(S.restore(E,puzzle('one-liberty'),{...oldUnknown,version:2}),null,'New-format error counters still require exact legal replay');
console.log('Go puzzle session: real replies, snapback, staged hints, valid alternate order, verified refutation, unknown boundary, error-preserving undo, stars and strict replay restoration passed.');
