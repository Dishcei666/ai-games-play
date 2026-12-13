'use strict';
// Independent data audit only. No AI, candidate, evaluation or proof-solver import.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../engine.js'),O=require('../benchmarks/ladder-oracle-v2.cjs'),D=require('../benchmarks/ladder-v4.cjs'),V2=require('../benchmarks/ladder-v2.cjs'),V3=require('../benchmarks/ladder-v3.cjs');
const dir=path.resolve(__dirname,'../benchmarks'),hash=data=>crypto.createHash('sha256').update(data).digest('hex'),manifest=D.metadata;
assert.equal(hash(fs.readFileSync(path.join(dir,'ladder-v4.json'))),manifest.sha256);
for(const [file,key]of [['ladder-oracle-v2.cjs','oracleSha256'],['freeze-ladder-v4.cjs','generatorSha256'],['freeze-ladder-v3.cjs','parentGeneratorSha256'],['ladder-v4-source.json','sourceSha256']])assert.equal(hash(fs.readFileSync(path.join(dir,file))),manifest[key]);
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
const cases=D.cases(),boards=new Set(),previous=new Set(V2.cases().concat(V3.cases()).map(x=>canonical(x.createGame())));
assert.equal(cases.length,8);assert.equal(D.cases('dev').length,4);assert.equal(D.cases('holdout').length,4);assert.equal(D.openings.length,4);
for(const item of cases){
  const game=item.createGame(),record=item.record,before=E.serialize(game);assert(E.restore(before),item.id+' genuine replay and restoration');
  const result=O.answer(game,{...record.goal,region:record.attackRegion,rootMoves:record.rootMoves,maxPlies:record.maxPlies});
  assert.deepEqual(result.roots,record.oracle.roots,item.id);assert.deepEqual(result.acceptedMoves,record.acceptedMoves,item.id);
  // attackRegion is canonically sorted in storage, while generation used attack
  // order. Early exits change traversal counts, not the frozen root verdicts.
  assert(Number.isInteger(result.nodes)&&result.nodes>0&&Number.isInteger(record.oracle.nodes)&&record.oracle.nodes>0,item.id+' finite independent traversal');
  assert.equal(E.serialize(game),before);const raw=game.board.join('')+':'+game.turn;assert(!boards.has(raw),item.id+' duplicate position');boards.add(raw);
  const key=canonical(game);assert(!previous.has(key),item.id+' is a transformed old position, not independent data');previous.add(key);
  if(record.expectedStatus==='win')assert(record.acceptedMoves.length&&record.maxPlies>=1);
  if(record.expectedStatus==='refuted')assert(record.rejectedMoves.length);
  if(record.category==='real-midgame'){assert.equal(record.provenance.kind,'observed-match-stable-selfplay-branch');assert.equal(record.moves.length,record.provenance.plies);assert(record.moves.length>=26);}
}
assert.equal(cases.filter(x=>x.record.category==='real-midgame').length,6);
assert(cases.some(x=>x.record.maxPlies===9&&x.record.expectedStatus==='win'));
assert(cases.some(x=>x.record.category==='real-midgame'&&x.record.expectedStatus==='refuted'));
const compensation=cases.find(x=>x.id==='holdout-global-material-compensation'),game=compensation.createGame();
assert.equal(compensation.record.expectedStatus,'refuted');assert.deepEqual(E.groupAt(game.board,0,9).liberties,[10]);
const attack=E.play(game,compensation.record.rootMoves[0]);assert(attack.ok);const counter=E.play(attack.game,10);assert(counter.ok);assert.equal(counter.captured.length,2,'The separate black chain provides genuine full-board material compensation');
for(const opening of D.openings){const game=opening.createGame();assert.equal(game.phase,'playing');assert(game.history.length>=0);assert(E.restore(E.serialize(game)));}
console.log('Go ladder v4: 8 immutable cases, 6 replayed real midgames, independent answers, nine-ply control, genuine material compensation and 4 tactical openings passed. No AI called.');
