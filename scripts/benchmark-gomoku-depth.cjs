'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {runtime}=require('./benchmark-ai.cjs');
const {solveDepth}=require('../games/gomoku/benchmarks/depth-oracle.cjs');
const deep=require('../games/gomoku/benchmarks/deep-forcing-20261103.cjs');
const strength=require('../games/gomoku/benchmarks/strength-20261102.cjs');
const forcing=require('../games/gomoku/benchmarks/forcing-20261102.cjs');
const controlled=require('../games/gomoku/benchmarks/controlled-forcing-20261103.cjs');
const T=require('../games/gomoku/threats.js'),E=require('../games/gomoku/engine.js');

async function attackCoverage(game,answer){
  if(!answer)return null;
  const board=game.grid.map(row=>row.slice());
  const threats=T.createThreatGenerator({board,
    legal:(r,c,p)=>E.isLegalMove(board,r,c,p,game.rule),
    place:(r,c,p)=>{board[r][c]=p;},winAt:(r,c,p)=>!!E.winningLine(board,r,c,p,game.rule),checkpoint:async()=>{}});
  return (await threats.generateAttacks(game.turn)).some(m=>m.r===answer.r&&m.c===answer.c);
}

async function run({rounds=1,budget=5000,selection='all'}={}){
  const old=runtime('gomoku','db98e0e'),current=runtime('gomoku');
  const plans=[
    {name:'previous',rt:old},
    {name:'current',rt:current,forcingOptions:{leafVcf:false}},
    {name:'leaf-vcf',rt:current,forcingOptions:{leafVcf:true}},
    {name:'vct4',rt:current,forcingOptions:{leafVcf:false,vctMaxDepth:4}}
  ];
  let items=[...deep.cases,...controlled.cases,...forcing.cases,...strength.cases,...strength.searchPositions];
  if(selection==='locked'){
    items=controlled.cases.filter(item=>item.id.startsWith('controlled-locked-'));
  }
  const samples=[],answers=[];
  for(const item of items){
    const game=item.createGame(),isDeep=deep.cases.includes(item)||controlled.cases.includes(item),exact=strength.cases.includes(item);
    // Large-board global minimum is not implied by the restricted VCF minimum.
    const oracle=isDeep?solveDepth(game.grid,game.turn,{rule:game.rule,maxDepth:8,maxNodes:5000000}):null;
    const global=isDeep?solveDepth(game.grid,game.turn,{rule:game.rule,model:'all',maxDepth:item.id.startsWith('controlled-locked-')?6:item.id.startsWith('controlled-race-')?3:2,maxNodes:50000000,timeMs:10000}):null;
    const wdl=exact?strength.solveExact(game):null;
    const proof=oracle?.proof;
    answers.push({id:item.id,partition:item.partition||item.category||'quiet-throughput',
      oracle:oracle?{...oracle,proof:undefined}:null,globalShortAlternative:global?{...global,proof:undefined}:null,
      independentDefenseVerified:proof?deep.verifyImmutable(game,game.turn,proof):null,
      globalDefenseVerified:global?.proof?deep.verifyImmutable(game,game.turn,global.proof):null,
      shorterThanVcf:global?.status==='proved'&&oracle?.status==='proved'?global.minAttackDepth<oracle.minAttackDepth:null,
      geometricAttackContainsAnswer:await attackCoverage(game,proof?.move),wdl});
    for(let round=0;round<rounds;round++)for(const plan of round%2?plans.slice().reverse():plans){
      plan.rt.reset();const {decision:d,wallMs}=await plan.rt.search(game,budget,{forcingOptions:plan.forcingOptions});
      const legal=!!plan.rt.apply(game,d);
      const verified=!!d.forcedLine&&deep.verifyImmutable(game,game.turn,d.forcedLine);
      const pass=isDeep?verified:item.accept?legal&&!!await item.accept(game,d):null;
      samples.push({id:item.id,variant:plan.name,round,budgetMs:budget,pass,legal,wallMs,
        move:d.move?{r:d.move.r,c:d.move.c}:null,depth:d.depth,source:d.source,
        certificate:verified,tacticalDepth:d.tacticalDepth??null,leafVcf:d.leafVcf??null,
        knownOracleAnswerInOrdinaryCandidates:proof&&d.candidateMoves?d.candidateMoves.some(m=>m.r===proof.move.r&&m.c===proof.move.c):null,
        knownOracleAnswerInAttackCandidates:proof&&d.tacticalCandidates?d.tacticalCandidates.some(m=>m.r===proof.move.r&&m.c===proof.move.c):null,
        stages:d.forcingStages??null});
    }
  }
  const fingerprint=file=>crypto.createHash('sha256').update(fs.readFileSync(path.resolve(__dirname,file))).digest('hex');
  return {format:1,generatedAt:new Date().toISOString(),selection,baseline:'db98e0e',historicalBaseline:null,node:process.version,cpu:null,budget,rounds,
    note:'VCF 最短深度仅限连续冲四模型。全着法短线另行穷举，未完成为 unknown。深 VCF 的 pass 要求完整证书，缺证书不等于所选着法必错。单个独立正解的候选覆盖不等于完整答案集。派生题不算新留出题。',
    fingerprints:{previous:old.fingerprints,current:current.fingerprints,oracle:fingerprint('../games/gomoku/benchmarks/depth-oracle.cjs'),fixtures:fingerprint('../games/gomoku/benchmarks/controlled-forcing-20261103.cjs'),harness:fingerprint('benchmark-gomoku-depth.cjs')},answers,samples};
}
if(require.main===module){
  const args=process.argv.slice(2),options={};let output;
  for(let i=0;i<args.length;i+=2){
    const value=args[i+1];if(value===undefined)throw Error('Missing argument');
    if(args[i]==='--rounds')options.rounds=Number(value);
    else if(args[i]==='--budget')options.budget=Number(value);
    else if(args[i]==='--selection'){if(!['all','locked'].includes(value))throw Error('Invalid selection');options.selection=value;}
    else if(args[i]==='--output')output=path.resolve(__dirname,'..',value);
    else throw Error('Unknown argument');
  }
  if(options.rounds!==undefined&&(!Number.isInteger(options.rounds)||options.rounds<1||options.rounds>5)||options.budget!==undefined&&(!Number.isInteger(options.budget)||options.budget<1||options.budget>15000))throw Error('Invalid limits');
  if(output&&!output.startsWith(path.resolve(__dirname,'../docs')+path.sep))throw Error('Output must be in docs');
  run(options).then(report=>{
    if(output)fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
    const summary={};
    for(const row of report.samples){const s=summary[row.variant]??={pass:0,measured:0,wallMs:0,leafProofs:0};if(row.pass!==null){s.measured++;s.pass+=Number(row.pass);}s.wallMs+=row.wallMs;s.leafProofs+=row.leafVcf?.proved||0;}
    console.log(JSON.stringify(summary,null,2));
  }).catch(error=>{console.error(error);process.exitCode=1;});
}
module.exports={run};
