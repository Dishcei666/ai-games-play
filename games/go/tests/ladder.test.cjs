'use strict';
const assert=require('node:assert/strict');
const E=require('../engine.js'),L=require('../local-solver.js'),S=require('../strategy.js'),A=require('../ai.js'),D=require('../benchmarks/ladder-v2.cjs');
const policy='target-liberties-atari-v1';
const options=scope=>({...scope,defenseScope:'full',attackPolicy:policy,budgetMs:10000,maxNodes:100000});
(async()=>{
  const development=D.cases('dev').filter(x=>x.record.category==='ladder'&&x.record.expectedStatus==='win');
  assert.equal(development.length,3);
  for(const item of development){
    const game=item.createGame(),before=E.serialize(game);
    assert(!S.objectives(game).some(x=>x.kind==='ladder'),'Default objective generation is unchanged');
    const plan=await S.planRoot(game,{budgetMs:4000,maxNodes:30000,maxGoals:1,ladderMaxPlies:7,ladderNodeLimit:12000});
    const record=plan.records.find(x=>x.kind==='ladder'&&x.verified);assert(record,item.id+' complete forcing proof');
    assert.equal(record.scope.attackPolicy,policy);assert.equal(record.scope.defenseScope,'full');assert.equal(record.goal.minPlies,undefined);
    assert.equal(record.scope.maxPlies,7);assert(record.maxPlies<=7,item.id+' respects the declared proof horizon');
    assert(record.scope.rootMoves.includes(record.move),item.id+' generated proof uses a declared root');
    // The generated attack region can reveal another sound capture. The exact
    // frozen root acceptance is checked below without weakening that answer key.
    const certificate=plan.extensions.get(record.move)?.certificate;assert(certificate);assert.equal(certificate.version,2);
    const verify={region:record.scope.region,rootMoves:record.scope.rootMoves,maxPlies:record.scope.maxPlies,defenseScope:'full',attackPolicy:policy,budgetMs:10000,maxNodes:100000};
    assert(await L.verify(game,record.goal,certificate,verify),item.id+' full-defense replay');
    // A wider generated region may expose a sound shorter capture. Separately
    // replay the frozen exact region to test the intended five/seven-ply line.
    const exactOptions=options({goal:item.record.goal,region:item.record.attackRegion,rootMoves:item.record.acceptedMoves,maxPlies:item.record.maxPlies});
    const exact=await L.solve(game,exactOptions);assert.equal(exact.status,'win',item.id+' exact-region long ladder');
    assert.equal(exact.line.length,item.record.maxPlies,item.id+' independently declared forcing length');
    assert(await L.verify(game,item.record.goal,exact.proof,exactOptions),item.id+' exact-region full-defense replay');
    assert.equal(await L.verify(game,record.goal,certificate,{...verify,attackPolicy:undefined}),false,'Forcing policy cannot be silently substituted for the general region proof');
    const omitted=JSON.parse(JSON.stringify(certificate));let removed=false;
    function omit(node){if(removed)return;if(node.type==='and'&&node.children?.length>1){node.children.pop();removed=true;return;}for(const edge of node.children||[])omit(edge.node);}
    omit(omitted.tree);assert(removed);assert.equal(await L.verify(game,record.goal,omitted,verify),false,item.id+' missing legal defense');
    const forged=JSON.parse(JSON.stringify(certificate));forged.scope.attackPolicy='unrestricted-pretend';assert.equal(await L.verify(game,record.goal,forged,verify),false);
    const wrongRoot=JSON.parse(JSON.stringify(certificate));wrongRoot.tree.children[0].move=wrongRoot.scope.rootMoves.find(x=>x!==record.move)??(record.move+1)%81;assert.equal(await L.verify(game,record.goal,wrongRoot,verify),false);
    assert.equal(E.serialize(game),before,'Solver, verification and certificate tampering never mutate the input');
  }
  const boundary=D.cases('dev').find(x=>x.id==='dev-boundary-refuted'),game=boundary.createGame(),record=boundary.record;
  const refuted=await L.solve(game,options({goal:record.goal,region:record.attackRegion,rootMoves:record.rejectedMoves,maxPlies:record.maxPlies}));
  assert.notEqual(refuted.status,'win','A different forcing continuation elsewhere must not certify the independently refuted root');
  if(refuted.proof)assert(await L.verify(game,record.goal,refuted.proof,options({region:record.attackRegion,rootMoves:record.rejectedMoves,maxPlies:record.maxPlies})));
  const board=Array(81).fill(0);for(const i of [31,39,41])board[i]=1;board[40]=2;
  const immediate=E.createPosition({size:9,board}),goal={type:'capture',targets:[40],color:1,minNetGain:1};
  const one=await L.solve(immediate,options({goal,region:[49],rootMoves:[49],maxPlies:1}));
  assert.equal(one.status,'win');assert.equal(one.line.length,1,'Actual short capture is not rejected to satisfy an artificial three-ply minimum');
  assert(await L.verify(immediate,goal,one.proof,options({region:[49],rootMoves:[49],maxPlies:1})));
  const prohibited=E.play(immediate,49).game.positions.at(-1),ko={...immediate,positions:immediate.positions.concat(prohibited)};
  assert.notEqual((await L.solve(ko,options({goal,region:[49],rootMoves:[49],maxPlies:1}))).status,'win','Actual repetition history cannot produce a forcing win');
  assert.equal((await L.solve(game,options({goal:record.goal,region:record.attackRegion,rootMoves:record.rejectedMoves,maxPlies:record.maxPlies,budgetMs:0}))).status,'unknown');
  assert.equal((await L.solve(game,options({goal:record.goal,region:record.attackRegion,rootMoves:record.rejectedMoves,maxPlies:record.maxPlies,maxNodes:1}))).status,'unknown');
  await assert.rejects(L.solve(game,options({goal:{type:'escape',targets:[19],color:1},region:[20],rootMoves:[20],maxPlies:3})),/仅支持提子目标/);
  const stopped=new AbortController();stopped.abort();await assert.rejects(L.solve(game,options({goal:record.goal,region:record.attackRegion,rootMoves:record.rejectedMoves,maxPlies:record.maxPlies,signal:stopped.signal})),{name:'AbortError'});
  const running=new AbortController(),pending=S.planRoot(game,{budgetMs:10000,maxNodes:30000,ladderMaxPlies:7,signal:running.signal});setTimeout(()=>running.abort(),0);await assert.rejects(pending,{name:'AbortError'});
  const ordinary=await A.chooseMove(game,{difficulty:'hard',budgetMs:50});assert.equal(ordinary.stats.strategy,'proof-guided-stable-v6');assert.equal(ordinary.stats.ladderMaxPlies,0);assert(!ordinary.stats.localProofs.some(x=>x.kind==='ladder'));
  console.log('Go ladder forcing v2: five/seven-ply full-defense proofs, root acceptance, missing/forged branch rejection, refuted roots, real capture horizon, ko/budget/cancel and stable default passed. HOLDOUT not run.');
})().catch(error=>{console.error(error);process.exitCode=1;});
