'use strict';
// One frozen v4 opening, both colors, using the locked material candidate.
// Separate invocations keep a long paired run resumable without changing AI code.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../games/go/engine.js'),Local=require('../games/go/local-solver.js'),D=require('../games/go/benchmarks/ladder-v4.cjs');
const {baseline,sourceHashes,stopReason}=require('./benchmark-go.cjs');
const ROOT=path.resolve(__dirname,'..'),hash=data=>crypto.createHash('sha256').update(data).digest('hex');
function options(args){
  const config={opening:null,plies:24,output:null};
  for(let i=0;i<args.length;i+=2){const flag=args[i],value=args[i+1];if(value===undefined)throw Error('Missing option value');
    if(flag==='--opening'&&/^[0-3]$/.test(value))config.opening=+value;
    else if(flag==='--plies'&&/^\d+$/.test(value)&&+value>=2&&+value<=80)config.plies=+value;
    else if(flag==='--output'&&/^docs[/\\]go-material-pair-[a-z0-9-]+\.json$/i.test(value))config.output=path.resolve(ROOT,value);
    else throw Error('Invalid locked pair option '+flag);
  }
  if(config.opening===null||!config.output)throw Error('Required: --opening 0..3 --plies 2..80 --output docs/go-material-pair-name.json');
  return config;
}
async function run(config){
  const lock=JSON.parse(fs.readFileSync(path.join(ROOT,'docs/go-material-candidate-lock-20261111.json'),'utf8')),currentHashes=sourceHashes();
  if(JSON.stringify(currentHashes)!==JSON.stringify(lock.sources))throw Error('Current Go sources differ from the material candidate lock');
  if(hash(fs.readFileSync(path.join(ROOT,'scripts/benchmark-go.cjs')))!==lock.benchmarkSha256)throw Error('Qualification harness differs from the candidate lock');
  const opening=D.openings[config.opening],previous=baseline(lock.baseline),current=require('../games/go/ai.js'),samples=[];
  const {budgetMs,maxDepth,nodeLimit,enumerateLadderRoots,...experiment}=lock.experiment;
  const limits={difficulty:'hard',budgetMs,maxDepth,nodeLimit,includeProofs:true};
  for(const currentSide of [1,2]){
    let game=opening.createGame(),plies=0;const trace=[],startPosition=E.serialize(game);
    while(game.phase==='playing'&&plies<config.plies){
      const variant=game.turn===currentSide?'current':'baseline',api=variant==='current'?current:previous.api;
      const result=await api.chooseMove(game,{...limits,...(variant==='current'?experiment:{})});
      const transition=result.move===null?E.pass(game):E.play(game,result.move);if(!transition.ok)throw Error('Illegal locked pair action');
      trace.push({ply:plies,player:game.turn,variant,move:result.move,depth:result.stats.depth,nodes:result.stats.nodes,elapsedMs:result.stats.elapsedMs,reason:result.stats.reason,stopReason:stopReason(result.stats),strategy:result.stats.strategy,materialPriority:result.stats.materialPriority===true,priorityReason:result.stats.priorityPolicy?.reason||null,materialGuarantees:result.stats.priorityPolicy?.materialGuarantees||null,localProofs:result.stats.localProofs.map(p=>({kind:p.kind||'local',move:p.move,verified:p.verified,maxPlies:p.maxPlies,minNetCaptureDelta:p.minNetCaptureDelta,scope:p.scope}))});
      console.log(opening.id,'currentSide',currentSide,'ply',plies+1,variant,'move',result.move,'reason',result.stats.reason,'ms',result.stats.elapsedMs);
      game=transition.game;plies++;
    }
    const score=E.score(game),review=Local.inspectSettlement(game),settled=game.phase==='scoring'&&review.canFinish;
    samples.push({opening:opening.id,currentSide,startPosition,plies,phase:game.phase,outcome:!settled?'unresolved':score.winner===0?'draw':score.winner===currentSide?'win':'loss',reason:game.phase==='playing'?'ply-limit':settled?'independently-settled-area':'double-pass-unresolved',provisionalArea:{black:score.black,white:score.white},unknownGroups:review.unknownGroups.length,unsettledPoints:review.unsettledPoints.length,trace});
  }
  const moves=samples.flatMap(x=>x.trace),currentMoves=moves.filter(x=>x.variant==='current');
  return{format:1,createdAt:new Date().toISOString(),node:process.version,cpu:require('node:os').cpus()[0]?.model,baseline:lock.baseline,candidate:lock.candidate,opening:opening.id,config,sources:{baseline:previous.hash,current:currentHashes,harness:hash(fs.readFileSync(__filename)),qualificationHarness:lock.benchmarkSha256,candidateLock:hash(fs.readFileSync(path.join(ROOT,'docs/go-material-candidate-lock-20261111.json')))},dataset:{id:D.metadata.id,sha256:D.metadata.sha256},samples,summary:{games:samples.length,wins:samples.filter(x=>x.outcome==='win').length,losses:samples.filter(x=>x.outcome==='loss').length,draws:samples.filter(x=>x.outcome==='draw').length,unresolved:samples.filter(x=>x.outcome==='unresolved').length,totalPlies:moves.length,materialPriorities:currentMoves.filter(x=>x.priorityReason==='verified-material-priority').length,verifiedLongProofs:currentMoves.reduce((n,x)=>n+x.localProofs.filter(p=>p.verified&&p.maxPlies>3).length,0),meanMs:+(moves.reduce((n,x)=>n+x.elapsedMs,0)/moves.length).toFixed(2)},note:'Locked per-move ten-second cap, seven nominal plies and 45,000-node cap. Both colors are played from one frozen opening. Separate opening invocations avoid wall-clock runner limits; no AI source changes are allowed. Unresolved positions are never wins or draws. Local capture certificates are not full-board WDL.'};
}
if(require.main===module){let config;try{config=options(process.argv.slice(2));}catch(error){console.error(error.message);process.exitCode=1;}if(config)run(config).then(report=>{fs.writeFileSync(config.output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({output:config.output,summary:report.summary},null,2));}).catch(error=>{console.error(error);process.exitCode=1;});}
module.exports={options,run};
