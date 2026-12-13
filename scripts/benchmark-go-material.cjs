'use strict';
// DEV-only material-preference comparison. This script has no HOLDOUT mode.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../games/go/engine.js'),Local=require('../games/go/local-solver.js'),D=require('../games/go/benchmarks/material-v1.cjs'),{baseline,sourceHashes,stopReason}=require('./benchmark-go.cjs');
const ROOT=path.resolve(__dirname,'..'),hash=data=>crypto.createHash('sha256').update(data).digest('hex');
function options(args){
  const config={dataset:'v1',budgetMs:10000,maxDepth:7,nodeLimit:45000,rounds:1,compare:'db98e0e',output:null,currentOptions:{ladderMaxPlies:9,ladderNodeLimit:30000,proofRollout:true,proofRolloutNodeLimit:4000,shortForcing:false,tacticalExtension:2}};
  for(let i=0;i<args.length;i+=2){const flag=args[i],value=args[i+1];if(value===undefined)throw Error('Missing option value');
    if(flag==='--dataset'&&['v1','real-v2'].includes(value))config.dataset=value;
    else if(flag==='--budget'&&/^\d+$/.test(value)&&+value>=1&&+value<=10000)config.budgetMs=+value;
    else if(flag==='--depth'&&/^[1-9]$/.test(value))config.maxDepth=+value;
    else if(flag==='--node-limit'&&/^\d+$/.test(value)&&+value>=1&&+value<=200000)config.nodeLimit=+value;
    else if(flag==='--rounds'&&/^[1-5]$/.test(value))config.rounds=+value;
    else if(flag==='--compare'&&/^[a-f0-9]{7,40}$/.test(value))config.compare=value;
    else if(flag==='--rollout'&&['on','off'].includes(value))config.currentOptions.proofRollout=value==='on';
    else if(flag==='--leaf-extension'&&/^[0-4]$/.test(value))config.currentOptions.tacticalExtension=+value;
    else if(flag==='--ladder-nodes'&&/^\d+$/.test(value)&&+value>=1600&&+value<=50000)config.currentOptions.ladderNodeLimit=+value;
    else if(flag==='--rollout-nodes'&&/^\d+$/.test(value)&&+value>=100&&+value<=50000)config.currentOptions.proofRolloutNodeLimit=+value;
    else if(flag==='--priority'&&['on','off'].includes(value))config.currentOptions.priorityPolicy=value==='on';
    else if(flag==='--material-priority'&&['on','off'].includes(value))config.currentOptions.materialPriority=value==='on';
    else if(flag==='--output'&&/^docs[/\\]go-material-[a-z0-9-]+\.json$/i.test(value))config.output=path.resolve(ROOT,value);
    else throw Error('Invalid material benchmark option '+flag);
  }
  return config;
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),sorted=a=>a.slice().sort((x,y)=>x-y);
function materialLeaves(game,tree,goal){
  let leaves=0,minNetCaptureDelta=Infinity,maxOwnCaptured=0,maxPlies=0,valid=true;
  function walk(position,node,plies){
    if(!node||!valid)return;
    if(node.type==='goal'){
      if(node.verdict!=='win'){valid=false;return;}
      const own=position.captures[goal.color]-game.captures[goal.color],loss=position.captures[3-goal.color]-game.captures[3-goal.color];
      leaves++;maxPlies=Math.max(maxPlies,plies);minNetCaptureDelta=Math.min(minNetCaptureDelta,own-loss);maxOwnCaptured=Math.max(maxOwnCaptured,loss);return;
    }
    for(const edge of node.children||[]){const next=edge.move===null?E.pass(position):E.play(position,edge.move);if(!next.ok){valid=false;return;}walk(next.game,edge.node,plies+1);}
  }
  walk(game,tree,0);return{valid,leaves,minNetCaptureDelta,maxOwnCaptured,maxPlies};
}
async function qualify(item,game,result){
  const record=item.record,claims=[];
  for(const proof of result.proofs||[]){
    const certificate=proof?.certificate,scope=certificate?.scope,goal=scope?.goal;
    if(!certificate||!scope||!goal||goal.type!=='capture'||goal.color!==record.goal.color||(goal.mode||'all')!==(record.goal.mode||'all')||!same(sorted(goal.targets||[]),sorted(record.goal.targets))||scope.defenseScope!=='full'||scope.attackPolicy!=='target-liberties-atari-v1'||certificate.version!==2||!scope.rootMoves.includes(proof.move))continue;
    if(scope.maxPlies!==record.maxPlies)continue;
    const exactScope=same(sorted(scope.region),sorted(record.attackRegion))&&same(sorted(scope.rootMoves),sorted(record.rootMoves));
    const verified=await Local.verify(game,goal,certificate,{region:scope.region,rootMoves:scope.rootMoves,defenseScope:'full',maxPlies:scope.maxPlies,attackPolicy:scope.attackPolicy,budgetMs:10000,maxNodes:100000}),material=materialLeaves(game,certificate.tree,record.goal);
    // A wider attack region is a stronger sound proof for a declared winning
    // root, not a reason to discard it. Narrow-scope negative answers remain
    // frozen separately; this DEV never treats such a proof as a refutation.
    const exact=verified&&record.rootMoves.includes(proof.move)&&material.valid&&material.leaves>0&&material.maxPlies<=record.maxPlies&&material.minNetCaptureDelta>=record.goal.minNetGain;
    claims.push({move:proof.move,verified,exact,exactScope,...material});
  }
  const selected=claims.find(x=>x.move===result.move&&x.exact),preferred=record.preferredMoves.includes(result.move),scopeConflict=item.proofRequired&&!preferred&&!!selected&&!selected.exactScope;
  const fullLengthMaterialProof=!!selected&&selected.maxPlies>=(record.proofPlies||record.maxPlies);
  return{pass:preferred&&(!item.proofRequired||!!selected),preferred,proofRequired:item.proofRequired,selectedMaterialProof:!!selected,selectedProofPlies:selected?.maxPlies??null,fullLengthMaterialProof,scopeConflict,verifiedMaterialProofs:claims.filter(x=>x.exact).length,materialClaims:claims};
}
async function run(config={}){
  config={...options([]),...config,currentOptions:{...options([]).currentOptions,...config.currentOptions}};
  const dataset=config.dataset==='real-v2'?require('../games/go/benchmarks/material-real-v2.cjs'):D,previous=baseline(config.compare),current=require('../games/go/ai.js'),samples=[];
  const report={format:1,createdAt:new Date().toISOString(),node:process.version,cpu:null,baseline:config.compare,config:{...config,output:config.output?path.basename(config.output):null},dataset:dataset.metadata,sources:{baseline:previous.hash,current:sourceHashes(),benchmark:hash(fs.readFileSync(__filename))},samples};
  for(const item of dataset.cases)for(let round=0;round<config.rounds;round++){
    const game=item.createGame(),plans=[['baseline',previous.api],['current',current]];
    for(const [variant,api]of round%2?plans.slice().reverse():plans){
      const result=await api.chooseMove(game,{difficulty:'hard',budgetMs:config.budgetMs,maxDepth:config.maxDepth,nodeLimit:config.nodeLimit,includeProofs:true,...(variant==='current'?config.currentOptions:{})});
      const transition=result.move===null?E.pass(game):E.play(game,result.move);if(!transition.ok)throw Error('Illegal material DEV action '+item.id);
      const qualification=await qualify(item,game,result);
      samples.push({id:item.id,round,variant,...qualification,move:result.move,...result.stats,stopReason:stopReason(result.stats)});
      console.log(item.id,variant,qualification.pass?'met':'missed','move',result.move,'proof',qualification.selectedMaterialProof,'plies',qualification.selectedProofPlies,'scopeConflict',qualification.scopeConflict,'depth',result.stats.depth,'nodes',result.stats.nodes);
    }
  }
  report.summary=Object.fromEntries(['baseline','current'].map(variant=>{const rows=samples.filter(x=>x.variant===variant);return[variant,{passed:rows.filter(x=>x.pass).length,total:rows.length,longWins:rows.filter(x=>x.pass&&x.fullLengthMaterialProof).length,shortControls:rows.filter(x=>x.pass&&!x.proofRequired).length,selectedMaterialProofs:rows.filter(x=>x.selectedMaterialProof).length,shorterMaterialProofs:rows.filter(x=>x.selectedMaterialProof&&!x.fullLengthMaterialProof).length,scopeConflicts:rows.filter(x=>x.scopeConflict).length,meanMs:+(rows.reduce((n,x)=>n+x.elapsedMs,0)/rows.length).toFixed(2)}];}));
  report.note='DEV only. A positive pass requires the frozen preferred long root and a verified certificate meeting its declared actual-net threshold. proofPlies is the minimum required five/seven/nine-ply depth, not the solver cap; a sound longer certificate still qualifies. The attack region may be wider; an off-answer wider proof is reported as scopeConflict, not reclassified as a pass. shorterMaterialProofs are separate. A control pass requires the independently preferred immediate capture. This bounded comparison is not full-board WDL. No HOLDOUT is read or run.';
  return report;
}
if(require.main===module){let config;try{config=options(process.argv.slice(2));}catch(error){console.error(error.message);process.exitCode=1;}if(config)run(config).then(report=>{const output=config.output||path.join(ROOT,'docs','go-material-dev-'+Date.now()+'.json');fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({output,summary:report.summary},null,2));}).catch(error=>{console.error(error);process.exitCode=1;});}
module.exports={options,run,qualify,materialLeaves};
