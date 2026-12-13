'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {performance}=require('node:perf_hooks');
const {runtime}=require('./benchmark-ai.cjs');
const {baseline,sourceHashes,stopReason:goStop}=require('./benchmark-go.cjs');
const F=require('./chess-fixtures.cjs');
const {verifyImmutable}=require('../games/gomoku/benchmarks/deep-forcing-20261103.cjs');
const {verifyMateProof}=require('../games/xiangqi/benchmarks/mate-oracle.cjs');
const Go=require('../games/go/engine.js');
const GoLocal=require('../games/go/local-solver.js');
const root=path.resolve(__dirname,'..');
const games=['go','xiangqi','gomoku'];

function parse(args){
  const config={game:'all',mode:'time',compare:'db98e0e',budget:1000,depth:3,nodes:3000,rounds:1,pairs:1,plies:40,profile:false,components:{}};
  const integers={budget:[1,10000],depth:[1,8],nodes:[1,200000],rounds:[1,5],pairs:[1,6],plies:[2,300],positions:[1,12]};
  for(let i=0;i<args.length;i+=2){
    const key=args[i].slice(2),value=args[i+1],range=integers[key];
    if(!args[i].startsWith('--')||value===undefined)throw Error('Missing option '+args[i]);
    if(range&&/^\d+$/.test(value)&&+value>=range[0]&&+value<=range[1])config[key]=+value;
    else if(key==='game'&&['all',...games].includes(value))config.game=value;
    else if(key==='mode'&&['time','depth','nodes','pairs'].includes(value))config.mode=value;
    else if(key==='compare'&&/^[a-f0-9]{7,40}$/.test(value))config.compare=value;
    else if(key==='output'&&/^docs[/\\]chess-[a-z0-9-]+\.json$/i.test(value))config.output=value;
    else if(key==='profile'&&['on','off'].includes(value))config.profile=value==='on';
    else if(key==='go-summary'&&['on','off'].includes(value))config.components.go={useCandidateSummary:value==='on'};
    else if(key==='xiangqi-tt'&&['map','two-slot'].includes(value))config.components.xiangqi={...config.components.xiangqi,ttPolicy:value==='map'?'legacy':value};
    else if(key==='xiangqi-root-pvs'&&['on','off'].includes(value))config.components.xiangqi={...config.components.xiangqi,useRootPvs:value==='on'};
    else if(key==='gomoku-variant'&&['stable','leaf','vct4','opponent4'].includes(value)){
      const forcingOptions={stable:{},leaf:{leafVcf:true},vct4:{vctMaxDepth:4},opponent4:{opponentVctMaxDepth:4}}[value];
      config.components.gomoku={forcingOptions};
    }else throw Error('Invalid option '+args[i]);
  }
  return config;
}
function rootControls(game,config){
  const bounded=config.mode==='depth'||config.mode==='nodes';
  if(game==='go')return {difficulty:'hard',budgetMs:config.budget,
    ...(bounded?{maxDepth:config.depth,localProofs:false,priorityPolicy:false}:{}),
    ...(config.mode==='nodes'?{nodeLimit:config.nodes}:{}),...(config.profile?{profile:true}:{})};
  if(game==='xiangqi')return {cooperative:false,...(bounded?{maxDepth:config.depth,forcingSearch:false}:{}),
    ...(config.mode==='nodes'?{nodeLimit:config.nodes}:{})};
  return {...(bounded?{maxDepth:config.depth}:{}),...(config.mode==='nodes'?{maxNodes:config.nodes}:{})};
}
function runner(game,revision,config){
  const controls={...rootControls(game,config),...(!revision?config.components[game]:{})};
  if(game==='go'){
    const old=revision?baseline(revision):null,ai=old?.api??require('../games/go/ai.js');
    return {controls,sources:old?.hash??sourceHashes(),async search(state){
      const started=performance.now(),result=await ai.chooseMove(state,controls);
      const stats=result.stats;
      const stop=goStop(stats);
      return {move:result.move,elapsedMs:performance.now()-started,depth:stats.depth,nodes:stats.nodes,score:stats.score,
        ordinaryVisits:stats.ordinaryVisits??null,iterations:stats.iterations??null,reason:stats.reason,
        stop,nodeCapApplied:controls.nodeLimit!==undefined&&stop!=='opening',profile:stats.profile,
        proof:stats.localProofs?.map(p=>({status:p.status,verified:p.verified,scope:p.scope}))};
    }};
  }
  const rt=runtime(game,revision);
  return {controls,sources:rt.fingerprints,async search(state,verify=true){
    rt.reset();
    const {decision:r,wallMs,depth,nodes}=await rt.search(state,config.budget,controls);
    let proof=null;
    if(verify&&game==='xiangqi'&&r.forcedWin)proof=verifyMateProof(state,r)?'verified':'failed';
    if(verify&&game==='gomoku'&&r.forcedLine)proof=verifyImmutable(state,state.turn,r.forcedLine,{maxNodes:1000000})?'verified':'unverified-by-bounded-oracle';
    const move=game==='xiangqi'?(r.move?{from:r.move.from,to:r.move.to}:null):r.move?{r:r.move.r,c:r.move.c}:null;
    return {move,elapsedMs:wallMs,depth,nodes,score:r.score??null,
      stop:r.stopReason??(r.budgetReached?'budget-unspecified':r.elapsed>=config.budget?'time-limit':r.source??'unreported'),
      nodeCapApplied:game==='xiangqi'?controls.nodeLimit!==undefined:Number.isInteger(r.nodeLimit),
      proof,profile:r.forcingStages??null,components:r.components??null};
  }};
}
function outcome(game,state,candidateSide){
  let winner,reason;
  if(game==='go'){
    if(state.phase!=='scoring')return {outcome:'unresolved',reason:'ply-cap'};
    if(!GoLocal.inspectSettlement(state).canFinish)return {outcome:'unresolved',reason:'settlement-not-certified'};
    winner=Go.score(state).winner;reason='certified-area';
  }else if(F.terminal(game,state)){
    winner=state.winner;reason=state.reason??'five-or-full';
  }else return {outcome:'unresolved',reason:'ply-cap'};
  return {outcome:!winner?'draw':winner===candidateSide?'win':'loss',reason};
}
async function run(config=parse([])){
  const data=F.read(),report={format:1,date:new Date().toISOString(),node:process.version,cpu:os.cpus()[0]?.model,
    platform:process.platform,config,fixtures:{id:data.id,sha256:data.positionsSha256,policy:data.policy,rules:data.ruleSha256},
    harnessSha256:F.fingerprint(__filename),games:{}};
  for(const game of games.filter(id=>config.game==='all'||config.game===id)){
    const old=runner(game,config.compare,config),current=runner(game,null,config),fixtures=data.fixtures.filter(f=>f.game===game),rows=[];
    const opening=fixtures.filter(f=>f.phase==='opening'),middle=fixtures.filter(f=>f.phase!=='opening');
    const interleaved=opening.flatMap((f,i)=>middle[i]?[f,middle[i]]:[f]).concat(middle.slice(opening.length));
    report.games[game]={sources:{baseline:old.sources,current:current.sources},options:{baseline:old.controls,current:current.controls},
      nodeDefinition:game==='go'?'Ordinary visits plus reported proof and root comparison work. Opening fast return counts candidates, is excluded from node-cap and depth-completion comparisons. Scores rounded to 0.1 points.':game==='gomoku'?'Ordinary and tactical visits; independent certificate verification tracked separately':'Negamax, quiescence and proof visits',rows};
    if(config.mode==='pairs'){
      for(const [i,item]of interleaved.slice(0,config.pairs).entries())for(let round=0;round<config.rounds;round++){
        const start=F.replay(item),sides=game==='xiangqi'?['red','black']:[1,2];
        for(const candidateSide of (i+round)%2?sides.slice().reverse():sides){
          let state=start;const trace=[];let invalid=false;
          while(!F.terminal(game,state)&&trace.length<config.plies){
            const variant=state.turn===candidateSide?'current':'baseline';
            const r=await (variant==='current'?current:old).search(state,false);
            const next=F.advance(game,state,r.move);
            trace.push({turn:state.turn,variant,move:r.move,legal:!!next,ms:+r.elapsedMs.toFixed(2),depth:r.depth,nodes:r.nodes,stop:r.stop});
            if(!next){invalid=true;break;}
            state=next;
          }
          rows.push({id:item.id,round,candidateSide,plies:trace.length,...(invalid?{outcome:'invalid',reason:'illegal-action'}:outcome(game,state,candidateSide)),trace});
        }
      }
    }else{
      const selected=config.positions?interleaved.slice(0,config.positions):fixtures;
      for(const [i,item]of selected.entries())for(let round=0;round<config.rounds;round++){
        const position=F.replay(item),plans=[['baseline',old],['current',current]];
        for(const [variant,ai]of (i+round)%2?plans.reverse():plans){
          const result=await ai.search(position);
          const legal=!!F.advance(game,position,result.move);
          rows.push({id:item.id,size:item.size,rule:item.rule,phase:item.phase,variant,round,legal,
            ...result,elapsedMs:+result.elapsedMs.toFixed(2),targetCompleted:config.mode==='time'?null:
              game==='go'?(result.iterations??0)>=config.depth:result.depth===config.depth});
        }
      }
    }
    const results=report.games[game];
    if(config.mode==='pairs'){
      results.summary=Object.fromEntries(['win','loss','draw','unresolved','invalid'].map(x=>[x,rows.filter(r=>r.outcome===x).length]));
    }else{
      const baselines=rows.filter(r=>r.variant==='baseline');
      const pairs=baselines.map(a=>[a,rows.find(b=>b.id===a.id&&b.round===a.round&&b.variant==='current')]);
      const comparable=pairs.filter(([a,b])=>a.targetCompleted&&b.targetCompleted&&(config.mode!=='nodes'||a.nodeCapApplied&&b.nodeCapApplied));
      results.summary={positions:new Set(rows.map(r=>r.id)).size,rows:rows.length,illegal:rows.filter(r=>!r.legal).length,
        unverified:rows.filter(r=>['failed','unverified-by-bounded-oracle'].includes(r.proof)).length,
        nodeCapMissing:config.mode==='nodes'?rows.filter(r=>!r.nodeCapApplied).length:null,
        completedDepthPairs:comparable.length,scoreMismatches:comparable.filter(([a,b])=>a.score!==b.score).length,
        differentMoves:comparable.filter(([a,b])=>JSON.stringify(a.move)!==JSON.stringify(b.move)).length,
        meanMs:Object.fromEntries(['baseline','current'].map(variant=>{const subset=rows.filter(r=>r.variant===variant);return [variant,+(subset.reduce((sum,r)=>sum+r.elapsedMs,0)/subset.length).toFixed(2)];})),
        stops:Object.fromEntries(['baseline','current'].map(variant=>{const counts={};for(const r of rows.filter(x=>x.variant===variant))counts[r.stop]=(counts[r.stop]||0)+1;return [variant,counts];}))};
    }
    console.log(game,JSON.stringify(results.summary));
  }
  return report;
}
if(require.main===module){
  let config;try{config=parse(process.argv.slice(2));}catch(error){console.error(error.message);process.exitCode=1;}
  if(config)run(config).then(report=>{
    if(config.output)fs.writeFileSync(path.resolve(root,config.output),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
    if(Object.values(report.games).some(g=>g.summary.illegal||g.summary.invalid||g.rows.some(r=>r.proof==='failed')))process.exitCode=1;
  }).catch(error=>{console.error(error);process.exitCode=1;});
}
module.exports={parse,rootControls,run};
