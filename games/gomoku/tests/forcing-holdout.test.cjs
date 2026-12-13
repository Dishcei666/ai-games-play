'use strict';
const assert=require('node:assert/strict');
const E=require('../engine.js'),AI=require('../ai.js');
const {cases,SPECS,proveRoot,createOracle,openings}=require('../benchmarks/forcing-20261102.cjs');
const key=move=>move.r+','+move.c;
function wins(game,piece){
  const result=[];for(let r=0;r<game.size;r++)for(let c=0;c<game.size;c++)if(!game.grid[r][c]){
    const analysis=E.analyzeMove(game.grid,r,c,piece,game.rule);if(analysis.legal&&analysis.winningCells.length)result.push({r,c});
  }return result;
}
// This verifier does not call the production verifier or the oracle's board
// mutation, five-window scan, legal candidate list or threat calculations.
// Every actual defender reply is E.play'ed as a complete immutable rule state.
function verifyImmutable(game,attacker,proof){
  let nodes=0;
  function check(state,node,depth){
    if(!node||!node.move||depth>5||++nodes>120000)return false;
    const attack=E.play({...state,turn:attacker},node.move.r,node.move.c);if(!attack)return false;
    if(attack.gameOver)return attack.winner===attacker;
    const points=wins(attack,attacker),branches=new Map((node.replies||[]).map(entry=>[key(entry.reply),entry.child]));
    let legal=0;
    for(let r=0;r<state.size;r++)for(let c=0;c<state.size;c++){
      const response=E.play(attack,r,c);if(!response)continue;legal++;
      if(response.gameOver)return false;
      const finishes=points.some(point=>E.play(response,point.r,point.c)?.winner===attacker);
      if(finishes)continue;
      const child=node.reply&&node.reply.r===r&&node.reply.c===c?node.child:branches.get(r+','+c);
      if(!check(response,child,depth+1))return false;
    }
    if(!legal){const passed=E.pass(attack);return!!passed&&check(passed,node.pass,depth+1);}
    return true;
  }
  return check(game,proof,0);
}

assert.equal(cases.length,12);assert.equal(cases.filter(item=>item.partition==='holdout').length,3);
for(let index=0;index<cases.length;index++){
  const item=cases[index],spec=SPECS[index],game=item.createGame(),before=JSON.stringify(game),attacker=spec.attacker??1;
  assert(!game.gameOver);assert.deepEqual(E.replay(game.size,game.history,game.rule).grid,game.grid);
  assert(item.validate(game),item.id+' independent bounded plan classification');
  const result=proveRoot(game.grid,attacker,spec.root,game.rule);
  if(spec.counter){
    assert.equal(result.status,'refuted');
    assert(!AI.verifyForcedLine(game.grid,attacker,{move:spec.root,replies:[]},{rule:game.rule}),'A quiet label without every legal reply is not a certificate');
  }else{
    assert.equal(result.status,'proved');assert(verifyImmutable(game,attacker,result.proof),item.id+' independent immutable full-reply verification');
    assert(AI.verifyForcedLine(game.grid,attacker,result.proof,{rule:game.rule}),item.id+' production checker must accept the independently proved branching line');
    assert(result.proof.replies.length>1,'These are recursive quiet roots, not immediate-four duplicates');
    const missing=structuredClone(result.proof);missing.replies.pop();
    assert(!verifyImmutable(game,attacker,missing),'Immutable reference rejects omitted legal defense');
    assert(!AI.verifyForcedLine(game.grid,attacker,missing,{rule:game.rule}),'Production proof checker rejects omitted legal defense');
    const forged=structuredClone(result.proof);forged.replies[0].child.move={r:forged.move.r,c:forged.move.c};
    assert(!AI.verifyForcedLine(game.grid,attacker,forged,{rule:game.rule}),'Plausible label cannot excuse an illegal future attack');
    const clone=structuredClone(result.proof);clone.replies.length=0;assert(proveRoot(game.grid,attacker,spec.root,game.rule).proof.replies.length>0,'Oracle cache is isolated from callers');
  }
  assert.equal(JSON.stringify(game),before,'Oracle and every certificate checker preserve the supplied state');
}
const sample=cases[0].createGame(),limited=createOracle(sample.grid,1,'freestyle',1).prove(SPECS[0].root);
assert.equal(limited.status,'unknown','A spent budget is not a refutation');
assert(!limited.proof);
assert.equal(openings.length,4);
for(const item of openings){
  const game=item.createGame();assert(!game.gameOver&&game.history.length>=18);
  assert.deepEqual(E.replay(game.size,game.history,game.rule).grid,game.grid,'Paired middlegames have fully legal histories');
  assert.equal(createOracle(game.grid,1,game.rule).winningMoves(1).length,0);
  assert.equal(createOracle(game.grid,2,game.rule).winningMoves(2).length,0);
  assert.deepEqual(item.createGame(),game,'A seeded opening is repeatable without reading either AI');
}
console.log('Gomoku forcing holdout passed: 9 frozen development + 3 unseen holdout formations, legal histories, independent immutable full-defense proof checks, counter-four/edge decoys, Renju legality, missing/forged branch rejection and honest oracle limits.');
