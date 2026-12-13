'use strict';
// Independent data audit only. No AI, candidate, evaluation or proof-solver import.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../engine.js'),O=require('../benchmarks/ladder-oracle-v2.cjs'),D=require('../benchmarks/ladder-v2.cjs');
const dir=path.resolve(__dirname,'../benchmarks'),hash=data=>crypto.createHash('sha256').update(data).digest('hex'),manifest=D.metadata;
assert.equal(hash(fs.readFileSync(path.join(dir,'ladder-v2.json'))),manifest.sha256);
for(const [file,key]of [['ladder-oracle-v2.cjs','oracleSha256'],['freeze-ladder-v2.cjs','generatorSha256']])assert.equal(hash(fs.readFileSync(path.join(dir,file))),manifest[key]);
assert.equal(hash(fs.readFileSync(path.resolve(__dirname,'../engine.js'))),manifest.rulesSha256);
const cases=D.cases(),boards=new Set();assert.equal(cases.length,9);assert.equal(D.cases('dev').length,5);assert.equal(D.cases('holdout').length,4);
for(const item of cases){
  const game=item.createGame(),record=item.record,before=E.serialize(game);assert(E.restore(before),item.id+' genuine replay and restoration');
  const result=O.answer(game,{...record.goal,region:record.attackRegion,rootMoves:record.rootMoves,maxPlies:record.maxPlies});
  assert.deepEqual(result.roots,record.oracle.roots,item.id);assert.deepEqual(result.acceptedMoves,record.acceptedMoves,item.id);assert.equal(result.nodes,record.oracle.nodes,item.id);assert.equal(result.koEdges,record.oracle.koEdges,item.id);
  assert.equal(E.serialize(game),before);const key=game.board.join('')+':'+game.turn;assert(!boards.has(key),'Duplicate or transformed positions are not independent cases');boards.add(key);
  if(record.expectedStatus==='win')assert(record.acceptedMoves.length&&record.maxPlies>=3);
  if(record.expectedStatus==='refuted')assert(record.rejectedMoves.length);
  if(record.expectedStatus==='unknown')assert(record.oracle.roots.some(x=>x.status==='ko'));
}
assert(cases.some(x=>x.record.maxPlies===7&&x.record.expectedStatus==='win'));
assert(cases.some(x=>x.record.category==='ladder-breaker'&&x.record.expectedStatus==='refuted'));
assert(cases.some(x=>x.record.category==='ko-history'&&x.record.expectedStatus==='unknown'));
console.log('Go ladder v2: 9 immutable legal cases, independent OR/AND oracle, five/seven-ply coverage, refutations, genuine ko history and source hashes passed. No AI called.');
