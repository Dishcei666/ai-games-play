'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const E=require('../games/go/engine.js');
const suite=require('../games/go/benchmarks/suite.cjs');
const goalSuite=require('../games/go/benchmarks/goal-cases.cjs');
const ladder2Suite=require('../games/go/benchmarks/ladder-v2.cjs');
const ladder3Suite=require('../games/go/benchmarks/ladder-v3.cjs');
const ladder4Suite=require('../games/go/benchmarks/ladder-v4.cjs');
const frozenData=dataset=>require('../games/go/benchmarks/frozen-'+dataset+'.cjs');
const ROOT=path.resolve(__dirname,'..'),BASELINE='db98e0e';
const hash=source=>crypto.createHash('sha256').update(source).digest('hex');
function baseline(revision=BASELINE){
  const loaded=new Map(),hashes={},allowed=new Set(['engine.js','ai.js','evaluation.js','tactics.js','candidates.js','life-death.js','local-solver.js','strategy.js']);
  function load(file){
    if(!allowed.has(file))throw Error('Unexpected baseline dependency: '+file);
    if(loaded.has(file))return loaded.get(file);
    const source=execFileSync('git',['show',revision+':games/go/'+file],{cwd:ROOT,encoding:'utf8',windowsHide:true});
    const module={exports:{}};loaded.set(file,module.exports);hashes[file]=hash(source);
    vm.compileFunction(source,['module','require'],{filename:'baseline-go-'+file})(module,id=>{if(!/^\.\/[a-z-]+\.js$/.test(id))throw Error('Unexpected old dependency');return load(id.slice(2));});
    loaded.set(file,module.exports);return module.exports;
  }
  return {api:load('ai.js'),hash:hashes};
}
function sourceHashes(){return Object.fromEntries(['engine.js','ai.js','candidates.js','evaluation.js','tactics.js','life-death.js','local-solver.js','strategy.js'].filter(f=>fs.existsSync(path.join(ROOT,'games/go',f))).map(f=>[f,hash(fs.readFileSync(path.join(ROOT,'games/go',f)))]));}
function options(args){
  const config={mode:'cases',dataset:'v1',compare:BASELINE,budgetMs:120,rounds:2,pairs:4,pairRounds:1,maxPlies:120,output:null};
  for(let i=0;i<args.length;i+=2){const flag=args[i],value=args[i+1];if(value===undefined)throw Error('Missing option value');
    if(flag==='--mode'&&['cases','holdout','pairs','frozen','frozen-pairs','ladder-dev','ladder-holdout','ladder3-dev','ladder3-holdout','ladder4-dev','ladder4-holdout','ladder4-pairs'].includes(value))config.mode=value;
    else if(flag==='--dataset'&&['v1','v2'].includes(value))config.dataset=value;
    else if(['--global','--proofs','--priority','--profile','--rollout','--short-forcing'].includes(flag)&&['on','off'].includes(value)){config.currentOptions||={};config.currentOptions[{'--global':'global','--proofs':'localProofs','--priority':'priorityPolicy','--profile':'profile','--rollout':'proofRollout','--short-forcing':'shortForcing'}[flag]]=value==='on';}
    else if(flag==='--ladder'&&['on','off'].includes(value)){config.currentOptions||={};config.currentOptions.ladderMaxPlies=value==='on'?7:0;}
    else if(flag==='--ladder-plies'&&/^[579]$/.test(value)){config.currentOptions||={};config.currentOptions.ladderMaxPlies=+value;}
    else if(flag==='--ladder-nodes'&&/^\d+$/.test(value)&&+value>=1&&+value<=50000){config.currentOptions||={};config.currentOptions.ladderNodeLimit=+value;}
    else if(flag==='--rollout-nodes'&&/^\d+$/.test(value)&&+value>=100&&+value<=50000){config.currentOptions||={};config.currentOptions.proofRolloutNodeLimit=+value;}
    else if(flag==='--leaf-extension'&&/^[0-4]$/.test(value)){config.currentOptions||={};config.currentOptions.tacticalExtension=+value;}
    else if(flag==='--material-priority'&&['on','off'].includes(value)){config.currentOptions||={};config.currentOptions.materialPriority=value==='on';}
    else if(flag==='--compare'&&/^[a-f0-9]{7,40}$/.test(value))config.compare=value;
    else if(flag==='--budget'&&/^\d+$/.test(value)&&+value>=1&&+value<=10000)config.budgetMs=+value;
    else if(flag==='--node-limit'&&/^\d+$/.test(value)&&+value>=1&&+value<=200000)config.nodeLimit=+value;
    else if(flag==='--depth'&&/^[1-9]$/.test(value))config.maxDepth=+value;
    else if(flag==='--rounds'&&/^[1-5]$/.test(value))config.rounds=+value;
    else if(flag==='--pairs'&&/^\d+$/.test(value)&&+value>=1&&+value<=32)config.pairs=+value;
    else if(flag==='--pair-rounds'&&/^[1-3]$/.test(value))config.pairRounds=+value;
    else if(flag==='--plies'&&/^\d+$/.test(value)&&+value>=2&&+value<=600)config.maxPlies=+value;
    else if(flag==='--output'&&/^docs[/\\]go-[a-z0-9-]+\.json$/i.test(value))config.output=path.resolve(ROOT,value);
    else throw Error('Invalid benchmark option '+flag);
  }
  return config;
}
function stopReason(stats){return stats.stopReason??(stats.nodeReached?'node-limit':stats.budgetReached?'time-limit':stats.reason??'unreported');}
async function ladderQualification(item,game,result){
  const Local=require('../games/go/local-solver.js'),record=item.record,claims=[];
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  for(const proof of result.proofs||[]){
    const certificate=proof?.certificate,scope=certificate?.scope,goal=scope?.goal;
    if(!certificate||!scope||!goal||goal.type!=='capture'||goal.color!==record.goal.color||!same((goal.targets||[]).slice().sort((a,b)=>a-b),record.goal.targets.slice().sort((a,b)=>a-b))||(goal.mode||'all')!==(record.goal.mode||'all')||goal.minNetGain!==record.goal.minNetGain)continue;
    if(scope.defenseScope!=='full'||scope.maxPlies<1||!Array.isArray(scope.region)||!scope.region.includes(proof.move)||!Array.isArray(scope.rootMoves)||!record.rootMoves.includes(proof.move)||!scope.rootMoves.includes(proof.move)||scope.attackPolicy!==undefined&&scope.attackPolicy!=='target-liberties-atari-v1'||certificate.version!==(scope.attackPolicy?2:1))continue;
    // The solver horizon may be wider than the frozen question. Qualification
    // uses the deepest actual certificate leaf, not that configured upper bound.
    let minPlies=Infinity,maxPlies=0,leaves=0;
    function depth(node,plies){if(node?.type==='goal'){leaves++;minPlies=Math.min(minPlies,plies);maxPlies=Math.max(maxPlies,plies);}for(const edge of node?.children||[])depth(edge.node,plies+1);}
    depth(certificate.tree,0);
    if(!leaves||maxPlies>record.maxPlies)continue;
    const verified=await Local.verify(game,goal,certificate,{region:scope.region,rootMoves:scope.rootMoves,defenseScope:'full',maxPlies:scope.maxPlies,attackPolicy:scope.attackPolicy,budgetMs:10000,maxNodes:100000});
    const exactScope=same(scope.region.slice().sort((a,b)=>a-b),record.attackRegion)&&same(scope.rootMoves.slice().sort((a,b)=>a-b),record.rootMoves.slice().sort((a,b)=>a-b));
    claims.push({move:proof.move,verified,minPlies,maxPlies,exactScope});
  }
  const selected=claims.some(x=>x.verified&&x.move===result.move),accepted=item.accept(game,result);
  // A broader generated attack region is a different question. Its sound proof
  // cannot falsify the frozen narrow-region refutation or ko control.
  const contradicted=claims.some(x=>x.verified&&x.exactScope&&record.rejectedMoves.includes(x.move));
  const pass=record.expectedStatus==='win'?accepted&&selected:record.expectedStatus==='refuted'?accepted&&!contradicted:!claims.some(x=>x.verified&&x.exactScope);
  return{pass,acceptedMove:accepted,verifiedSelected:selected,verifiedClaims:claims.filter(x=>x.verified).length,certificateClaims:claims.length,exactScopeVerifiedClaims:claims.filter(x=>x.verified&&x.exactScope).length,broaderScopeVerifiedClaims:claims.filter(x=>x.verified&&!x.exactScope).length};
}
function forks(samples){
  const out=[];
  for(const a of samples)for(const b of samples)if(a.pair===b.pair&&a.currentSide===b.currentSide&&a.round<b.round){
    for(let ply=0;ply<Math.min(a.trace.length,b.trace.length);ply++)if(a.trace[ply].move!==b.trace[ply].move){out.push({pair:a.pair,opening:a.opening,currentSide:a.currentSide,rounds:[a.round,b.round],ply,turn:a.trace[ply].player,moves:{[a.round]:a.trace[ply].move,[b.round]:b.trace[ply].move}});break;}
  }
  return out;
}
async function run(config={}){
  config={...options([]),...config};
  const previous=baseline(config.compare),current=require('../games/go/ai.js'),samples=[];
  const frozenSuite=frozenData(config.dataset),ladderVersion=config.mode.startsWith('ladder4-')?4:config.mode.startsWith('ladder3-')?3:config.mode.startsWith('ladder-')?2:0,isLadder=ladderVersion>0;
  const ladderSuite=ladderVersion===4?ladder4Suite:ladderVersion===3?ladder3Suite:ladder2Suite,ladderPartition=ladderVersion>=3?config.mode.slice(8):config.mode.slice(7);
  const limits={difficulty:'hard',budgetMs:config.budgetMs,nodeLimit:config.nodeLimit,maxDepth:config.maxDepth,...(isLadder?{includeProofs:true}:{})};
  const source=file=>hash(fs.readFileSync(path.join(ROOT,'games/go/benchmarks',file)));
  const report={format:1,createdAt:new Date().toISOString(),node:process.version,cpu:null,baseline:config.compare,config:{...config,output:config.output?path.basename(config.output):null},sources:{baseline:previous.hash,current:sourceHashes(),suite:source('suite.cjs'),goals:source('goal-cases.cjs'),course:hash(fs.readFileSync(path.join(ROOT,'games/go/puzzles.js'))),frozen:source('frozen-'+config.dataset+'.json'),frozenOracle:source('frozen-oracle.cjs'),ladder:source('ladder-v2.json'),ladderOracle:source('ladder-oracle-v2.cjs'),ladderGenerator:source('freeze-ladder-v2.cjs'),ladder3:source('ladder-v3.json'),ladder3Generator:source('freeze-ladder-v3.cjs'),ladder4:source('ladder-v4.json'),ladder4Generator:source('freeze-ladder-v4.cjs'),ladder4Source:source('ladder-v4-source.json'),harness:hash(fs.readFileSync(__filename))},frozen:config.mode.startsWith('frozen')?frozenSuite.metadata:undefined,ladder:isLadder?ladderSuite.metadata:undefined,samples};
  if(['cases','holdout','frozen','ladder-dev','ladder-holdout','ladder3-dev','ladder3-holdout','ladder4-dev','ladder4-holdout'].includes(config.mode)){
    const cases=config.mode==='frozen'?frozenSuite.cases:config.mode==='holdout'?goalSuite.cases:isLadder?ladderSuite.cases(ladderPartition):suite.cases;
    for(const item of cases)for(let round=0;round<config.rounds;round++){
      const game=item.createGame(),plans=[['baseline',previous.api],['current',current]];
      for(const [variant,api]of round%2?plans.slice().reverse():plans){
        const result=await api.chooseMove(game,{...limits,...(variant==='current'?config.currentOptions||{}:{})});
        const transition=result.move===null?E.pass(game):E.play(game,result.move);
        if(!transition.ok)throw Error('Illegal action '+item.id+' '+variant);
        const qualification=isLadder?await ladderQualification(item,game,result):{pass:!!item.accept(game,result)};
        samples.push({id:item.id,category:item.category,scope:item.scope||'local-diagnostic',round,variant,...qualification,move:result.move,...result.stats,stopReason:stopReason(result.stats)});
      }
      console.log(`${config.mode} ${item.id}, round ${round+1}: ${samples.slice(-2).map(s=>s.variant+' '+(s.pass?'met':'missed')+' '+s.elapsedMs+'ms').join(', ')}`);
    }
    report.summary=Object.fromEntries(['baseline','current'].map(id=>{const rows=samples.filter(r=>r.variant===id);return[id,{passed:rows.filter(r=>r.pass).length,total:rows.length,meanMs:+(rows.reduce((s,r)=>s+r.elapsedMs,0)/rows.length).toFixed(2),...(isLadder?{verifiedSelected:rows.filter(r=>r.verifiedSelected).length}:{}),categories:Object.fromEntries([...new Set(rows.map(r=>r.category))].map(c=>{const group=rows.filter(r=>r.category===c);return[c,{passed:group.filter(r=>r.pass).length,total:group.length}];}))}];}));
  }else{
    const Local=require('../games/go/local-solver.js');
    for(let pair=0;pair<config.pairs;pair++)for(let round=0;round<config.pairRounds;round++)for(const currentSide of (pair+round)%2?[2,1]:[1,2]){
      const openingSet=config.mode==='ladder4-pairs'?ladder4Suite.openings:config.mode==='frozen-pairs'?frozenSuite.openings:suite.openings;
      const opening=openingSet[pair%openingSet.length];let game=opening.createGame(),plies=0;
      const times={current:[],baseline:[]},trace=[],startPosition=E.serialize(game);
      while(game.phase==='playing'&&plies<config.maxPlies){
        const variant=game.turn===currentSide?'current':'baseline',api=variant==='current'?current:previous.api;
        const result=await api.chooseMove(game,{...limits,...(variant==='current'?config.currentOptions||{}:{})});
        const transition=result.move===null?E.pass(game):E.play(game,result.move);if(!transition.ok)throw Error('Illegal match action');
        trace.push({player:game.turn,variant,move:result.move,depth:result.stats.depth,nodes:result.stats.nodes,ordinaryVisits:result.stats.ordinaryVisits,extensions:result.stats.extensions,tacticalExtension:result.stats.tacticalExtension,proofRolloutAttempts:result.stats.proofRolloutAttempts,proofRolloutCompleted:result.stats.proofRolloutCompleted,elapsedMs:result.stats.elapsedMs,reason:result.stats.reason,stopReason:stopReason(result.stats),profile:result.stats.profile,localProofs:result.stats.localProofs?.map(p=>({kind:p.kind||'local',move:p.move,status:p.status,verified:p.verified,scope:p.scope,plies:p.plies,maxPlies:p.maxPlies,solveNodes:p.solveNodes,verifyNodes:p.verifyNodes,rollout:p.rollout}))});times[variant].push(result.stats.elapsedMs);game=transition.game;plies++;
      }
      const score=E.score(game),review=Local.inspectSettlement(game),settled=game.phase==='scoring'&&review.canFinish;
      samples.push({pair,round,opening:opening.id,currentSide,startPosition,plies,phase:game.phase,outcome:!settled?'unresolved':score.winner===0?'draw':score.winner===currentSide?'win':'loss',reason:game.phase==='playing'?'ply-limit':settled?'independently-settled-area':'double-pass-unresolved',provisionalArea:{black:score.black,white:score.white},unknownGroups:review.unknownGroups.length,unsettledPoints:review.unsettledPoints.length,times,trace});
      console.log(`pair ${pair+1}/${config.pairs} round ${round+1} side ${currentSide}: ${samples.at(-1).outcome}, ${plies} plies`);
    }
    report.forks=forks(samples);
    const variantCount=(variant,predicate)=>samples.flatMap(s=>s.trace).filter(t=>t.variant===variant).reduce((n,t)=>n+t.localProofs.filter(predicate).length,0),extensionCount=variant=>samples.flatMap(s=>s.trace).filter(t=>t.variant===variant).reduce((n,t)=>n+(t.extensions||0),0);
    report.summary={games:samples.length,wins:samples.filter(r=>r.outcome==='win').length,losses:samples.filter(r=>r.outcome==='loss').length,draws:samples.filter(r=>r.outcome==='draw').length,unresolved:samples.filter(r=>r.outcome==='unresolved').length,forks:report.forks.length,configuredLongTargets:Object.fromEntries(['baseline','current'].map(v=>[v,variantCount(v,p=>p.scope?.maxPlies>=5)])),verifiedLongProofs:Object.fromEntries(['baseline','current'].map(v=>[v,variantCount(v,p=>p.verified&&p.scope?.maxPlies>=5&&p.maxPlies>3)])),leafExtensions:Object.fromEntries(['baseline','current'].map(v=>[v,extensionCount(v)]))};
  }
  report.note='Same computer and requested limits, colors paired, cases alternate execution order. Baseline search and its rules load from the named revision; current rules arbitrate returned moves. A node cap coexists with the time guard. Actual clamped budgets are logged per case. Local tactical goals/opening expectations are not full-board WDL. Ladder pass requires an accepted declared root and a complete same-scope verified certificate; negative/ko cases reject false verified capture claims. Match area is provisional unless both passed and shared settlement review certifies remaining life and no useful open points; unresolved games are never wins or draws.';
  return report;
}
if(require.main===module){let config;try{config=options(process.argv.slice(2));}catch(e){console.error(e.message);process.exitCode=1;}
 if(config)run(config).then(report=>{if(config.output)fs.writeFileSync(config.output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(report.summary,null,2));}).catch(error=>{console.error(error);process.exitCode=1;});}
module.exports={options,run,baseline,sourceHashes,stopReason,ladderQualification};
