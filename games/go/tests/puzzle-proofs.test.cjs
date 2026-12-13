'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const E=require('../engine.js'),P=require('../puzzles.js'),L=require('../local-solver.js');
(async()=>{
  let certified=0,refutations=0;
  for(const p of P.list){
    const game=P.makeGame(E,p),plan=p.proof;assert(P.proofLevels[plan.level]);
    if(plan.level!=='authored'){
      assert.equal(plan.defenseScope,'full');assert.equal(plan.includePass,true);assert.deepEqual(plan.firstMoves.slice().sort((a,b)=>a-b),p.acceptedFirsts.slice().sort((a,b)=>a-b));
      for(const first of plan.firstMoves){
        const options={goal:p.goalSpec,rootMoves:[first],defenseScope:'full',maxPlies:plan.maxPlies,maxNodes:10000,budgetMs:2000,...(plan.region?{region:plan.region}:{})};
        const result=await L.solve(game,options);assert.equal(result.status,'win',p.id);assert(result.proof);assert(await L.verify(game,p.goalSpec,result.proof,options),p.id);
        assert.equal(crypto.createHash('sha256').update(JSON.stringify(result.proof)).digest('hex'),plan.certificates[first],p.id+' certificate fingerprint');certified++;
        if(plan.region){assert.equal(await L.verify(game,p.goalSpec,result.proof,{rootMoves:[first]}),false,'A regional certificate must never default to a full-board claim');}
      }
    }
    for(const [wrong,ref]of Object.entries(p.refutations||{})){
      const played=E.play(game,+wrong);assert(played.ok);assert(!P.evaluate(E,p,played.game));const initialBoard=played.game.board.slice(),capturedTargets=[];let response=played.game;
      for(const move of ref.moves){const next=move===null?E.pass(response):E.play(response,move);assert(next.ok,p.id+' legal refutation');capturedTargets.push(...next.captured);response=next.game;}
      assert.equal(L.evaluateGoal(response,ref.goal,{initialBoard,capturedTargets}).status,'win',p.id+' actual stated refutation objective');refutations++;
    }
  }
  assert.equal(certified,5);assert(refutations>=8);
  console.log('Go practice proof levels: five root certificates across four representative exercises, full legal defenses/pass, scope/digest verification and eight genuine first-move refutations passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
