'use strict';
const assert=require('node:assert/strict'),E=require('../js/engine.js'),L=require('../js/levels.js');
const key=([x,y])=>x+','+y;
// Independent geometry oracle: use every live body cell, then trace the head
// direction to the edge. It does not call the engine's blocker/path methods.
function oracle(board,removed,id){const p=board.paths[id],owners=new Map();for(const other of board.paths)if(other.id!==id&&!removed.includes(other.id))for(const c of other.cells)owners.set(key(c),other.id);const [dx,dy]=p.direction,[hx,hy]=p.cells.at(-1),hits=new Set();for(let x=hx+dx,y=hy+dy;x>=0&&x<board.spec.cols&&y>=0&&y<board.spec.rows;x+=dx,y+=dy)if(owners.has(key([x,y])))hits.add(owners.get(key([x,y])));return[...hits];}
assert.equal(L.levels.length,12);let arrows=0;
for(const spec of [...L.levels,...Array.from({length:24},(_,i)=>E.specOf(1000+i*104729))]){const board=E.level(spec.id),used=new Set();assert(board.paths.length>=2);assert.equal(board.solution.length,board.paths.length);assert.equal(new Set(board.solution).size,board.paths.length);for(const p of board.paths){assert(p.cells.length>=2);for(const [i,c]of p.cells.entries()){assert(c[0]>=0&&c[0]<spec.cols&&c[1]>=0&&c[1]<spec.rows);assert(!used.has(key(c)),'Bodies never overlap');used.add(key(c));if(i)assert.equal(Math.abs(c[0]-p.cells[i-1][0])+Math.abs(c[1]-p.cells[i-1][1]),1);}const a=p.cells.at(-2),b=p.cells.at(-1);assert.deepEqual(p.direction,[b[0]-a[0],b[1]-a[1]]);}arrows+=board.paths.length;
  let game=E.createGame({level:spec.id});
  for(const id of board.solution){assert.deepEqual(E.blockers(game,id),oracle(board,game.removed,id));assert.equal(oracle(board,game.removed,id).length,0,'Full generated solution is independently clear');game=E.act(game,id).game;assert(game.hearts===3);}
  assert.equal(game.status,'won');
  // Removing any clear arrow cannot create blockers. Greedy legal choices
  // must therefore still clear the board, even in a different order.
  game=E.createGame({level:spec.id});while(game.status!=='won'){const legal=board.paths.filter(p=>!game.removed.includes(p.id)&&oracle(board,game.removed,p.id).length===0).map(p=>p.id);assert(legal.length);assert.deepEqual(E.legalMoves(game),legal);game=E.act(game,legal[0]).game;}
}
console.log(`Arrow levels passed: 12 legacy/tutorial + 24 dense random seeded boards, ${arrows} disjoint arrows, contiguous geometry, independent full exit certificates and alternate clearing orders.`);

const random=E.createGame({level:1234567}),board=E.level(random.level),shape=JSON.stringify(board);let game=random;for(const id of board.solution.slice(0,8))game=E.act(game,id).game;const meta={id:'random-save',elapsedMs:12345,paused:false,assisted:false,hints:0};assert.deepEqual(E.deserializeState(E.serializeState(game,meta)).game,game);assert.deepEqual(E.undo(game),E.replay(random.level,'relaxed',game.actions.slice(0,-1)));for(let i=0;i<40;i++)E.level(100000+i);assert.equal(JSON.stringify(E.level(random.level)),shape,'Cache eviction cannot change a saved random board');assert.notEqual(JSON.stringify(E.level(1234568).paths),JSON.stringify(board.paths));for(const id of [999,2147483648,1000.5,-1])assert.throws(()=>E.createGame({level:id}));

for(const seed of [5000,1350769,2696538]){
  const level=E.selectChallenge(seed),selected=E.level(level),spec=selected.spec;
  const openingShare=b=>b.paths.filter(p=>oracle(b,[],p.id).length===0).length/b.paths.length;
  const candidates=Array.from({length:6},(_,i)=>E.level(seed+i*104729));
  const cutoff=candidates.map(openingShare).sort((a,b)=>a-b)[2];
  assert(openingShare(selected)<=cutoff,'Only the lower-opening half may be selected');
  assert.deepEqual(selected.paths,E.level(spec.seed).paths,'Challenge ID preserves its selected geometry');
  assert.equal(E.specOf(spec.seed).seconds,600,'Legacy random timers remain readable');
  assert.equal(E.selectChallenge(seed),level);
  assert.notEqual(E.selectChallenge(seed,level),level);
  assert.throws(()=>E.createGame({level,mode:'relaxed'}));
  let run=E.createGame({level});
  assert.equal(run.mode,'timed');assert.equal(run.hearts,3);assert.equal(spec.seconds,300);
  const blocked=selected.paths.find(p=>oracle(selected,[],p.id).length).id;
  for(let i=0;i<3;i++)run=E.act(run,blocked).game;
  assert.equal(run.endReason,'hearts');assert.equal(E.undo(run),run);
  run=E.createGame({level});
  for(const id of selected.solution){
    assert.equal(oracle(selected,run.removed,id).length,0);
    run=E.act(run,id).game;
    assert.equal(E.undo(run),run);
  }
  assert.equal(run.status,'won');
  assert.deepEqual(E.deserializeState(E.serializeState(run,meta)).game,run);
  assert.throws(()=>E.serializeState(run,{...meta,hints:1,assisted:true}));
}
console.log('Arrow challenge passed: lower-opening selection, solvable boards, legacy seeds, fixed five minutes and irreversible moves.');
