'use strict';
// Independent data audit only. No AI, candidate, evaluation or proof-solver import.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../engine.js'),O=require('../benchmarks/ladder-oracle-v2.cjs'),D=require('../benchmarks/ladder-v3.cjs'),Previous=require('../benchmarks/ladder-v2.cjs');
const dir=path.resolve(__dirname,'../benchmarks'),hash=data=>crypto.createHash('sha256').update(data).digest('hex'),manifest=D.metadata;
assert.equal(hash(fs.readFileSync(path.join(dir,'ladder-v3.json'))),manifest.sha256);
for(const [file,key]of [['ladder-oracle-v2.cjs','oracleSha256'],['freeze-ladder-v3.cjs','generatorSha256']])assert.equal(hash(fs.readFileSync(path.join(dir,file))),manifest[key]);
assert.equal(hash(fs.readFileSync(path.resolve(__dirname,'../engine.js'))),manifest.rulesSha256);
function canonical(game){
  const n=game.size,keys=[];
  for(let swap=0;swap<2;swap++)for(let transform=0;transform<8;transform++){
    const board=Array(n*n).fill(0);
    for(let r=0;r<n;r++)for(let c=0;c<n;c++){
      let row=transform&4?n-1-r:r,col=transform&2?n-1-c:c;if(transform&1)[row,col]=[col,row];
      const color=game.board[r*n+c];board[row*n+col]=swap&&color?3-color:color;
    }
    keys.push(board.join('')+':'+(swap?3-game.turn:game.turn));
  }
  return keys.sort()[0];
}
const cases=D.cases(),boards=new Set(),previous=new Set(Previous.cases().map(x=>canonical(x.createGame())));assert.equal(cases.length,9);assert.equal(D.cases('dev').length,5);assert.equal(D.cases('holdout').length,4);
for(const item of cases){
  const game=item.createGame(),record=item.record,before=E.serialize(game);assert(E.restore(before),item.id+' genuine replay and restoration');
  const result=O.answer(game,{...record.goal,region:record.attackRegion,rootMoves:record.rootMoves,maxPlies:record.maxPlies});
  assert.deepEqual(result.roots,record.oracle.roots,item.id);assert.deepEqual(result.acceptedMoves,record.acceptedMoves,item.id);assert.equal(result.nodes,record.oracle.nodes,item.id);assert.equal(result.koEdges,record.oracle.koEdges,item.id);
  assert.equal(E.serialize(game),before);const raw=game.board.join('')+':'+game.turn;assert(!boards.has(raw),item.id+' duplicate position');boards.add(raw);
  const key=canonical(game);assert(!previous.has(key),item.id+' is a transformed v2 position, not independent data');previous.add(key);
  if(record.expectedStatus==='win')assert(record.acceptedMoves.length&&record.maxPlies>=1);
  if(record.expectedStatus==='refuted')assert(record.rejectedMoves.length);
  if(record.expectedStatus==='unknown')assert(record.oracle.roots.some(x=>x.status==='ko'));
}
assert(cases.some(x=>x.record.maxPlies===9&&x.record.expectedStatus==='win'));
assert(cases.some(x=>x.record.initial.size===13&&x.record.expectedStatus==='win'));
assert(cases.some(x=>x.record.category==='ladder-breaker'&&x.record.expectedStatus==='refuted'));
assert(cases.some(x=>x.record.category==='ko-history'&&x.record.expectedStatus==='unknown'&&x.record.initial.size===13));
console.log('Go ladder v3: 9 immutable legal cases, independent OR/AND answers, nine-ply and 13-line coverage, transformed-v2 rejection, refutations and genuine ko history passed. No AI called.');
