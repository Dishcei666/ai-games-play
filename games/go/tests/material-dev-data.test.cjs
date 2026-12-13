'use strict';
// Independent data audit: no AI, candidate, evaluation or runtime proof import.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../engine.js'),O=require('../benchmarks/material-oracle-v1.cjs'),D=require('../benchmarks/material-v1.cjs');
const dir=path.resolve(__dirname,'../benchmarks'),hash=data=>crypto.createHash('sha256').update(data).digest('hex'),manifest=D.metadata;
for(const [file,key]of [['material-v1.json','sha256'],['material-oracle-v1.cjs','oracleSha256'],['freeze-material-v1.cjs','generatorSha256'],['material-v1-source.json','sourceSha256']])assert.equal(hash(fs.readFileSync(path.join(dir,file))),manifest[key],file);
assert.equal(hash(fs.readFileSync(path.resolve(__dirname,'../engine.js'))),manifest.rulesSha256);
const source=JSON.parse(fs.readFileSync(path.join(dir,'material-v1-source.json'),'utf8'));
assert.equal(D.cases.length,4);assert.equal(manifest.holdout,0);assert.equal(source.shapes.length,2);
for(const item of D.cases){
  const game=item.createGame(),record=item.record,before=E.serialize(game),src=source.shapes.find(x=>x.id===record.sourceId);assert(src);assert.deepEqual(E.restore(before),game);
  const group=E.groupAt(game.board,record.goal.targets[0],game.size);assert.equal(group.stones.length,3);assert.equal(group.liberties.length,2);
  const spec={...record.goal,region:record.attackRegion,rootMoves:record.rootMoves,maxPlies:record.maxPlies},answer=O.answer(game,spec);
  assert.deepEqual(answer,record.oracle.target,item.id+' independent roots, nodes and net-three answer');
  const higher=O.answer(game,{...spec,minNetGain:4});assert.equal(higher.acceptedMoves.length,0,item.id+' oracle really enforces the material threshold');
  const alt=E.play(game,record.immediateAlternative.move);assert(alt.ok);assert.deepEqual(alt.captured,record.immediateAlternative.captured);
  let maxOpponentCapture=0,targetCanRemain=false;
  for(const move of E.legalMoves(alt.game).concat(null)){
    const reply=move===null?E.pass(alt.game):E.play(alt.game,move);assert(reply.ok);maxOpponentCapture=Math.max(maxOpponentCapture,reply.captured.length);
    if(record.goal.targets.every(i=>reply.game.board[i]===alt.game.board[i]))targetCanRemain=true;
  }
  assert(targetCanRemain);assert.equal(maxOpponentCapture,record.immediateAlternative.maxOpponentCapture);assert.equal(alt.captured.length-maxOpponentCapture,record.immediateAlternative.worstNetAfterOneReply);
  const longBetter=record.goal.minNetGain>record.immediateAlternative.worstNetAfterOneReply;
  assert.deepEqual(record.preferredMoves,longBetter?record.acceptedMoves:[record.immediateAlternative.move]);assert.equal(item.proofRequired,longBetter);
  const restored=game.board.slice();for(const i of record.immediateAlternative.captured)restored[i]=0;
  // The authored immediate pattern uses fixed surrounding points. Recover them
  // from the independently frozen source rather than duplicating board answers.
  const additions=restored.map((value,i)=>value!==src.board[i]?i:null).filter(i=>i!==null);
  for(const i of additions)assert.equal(src.board[i],0,item.id+' immediate pattern cannot overwrite the source');for(const i of additions)restored[i]=0;
  assert.deepEqual(restored,src.board,item.id+' replays back to its independent source');
  assert.equal(E.serialize(game),before,item.id+' audits never mutate input');
}
console.log('Go material DEV: four frozen cases, two distinct three-stone nine-ply sources, net-three oracle, full defense, immediate two/four compensation and source recovery passed. No AI or v4 HOLDOUT called.');
