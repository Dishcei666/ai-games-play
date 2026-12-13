'use strict';
// Sequential measurements, alternating order, fresh engines. No runtime deps.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {runtime,summary}=require('./benchmark-ai.cjs');
const {cases,verifyImmutable}=require('../games/gomoku/benchmarks/deep-forcing-20261103.cjs');
const {searchPositions}=require('../games/gomoku/benchmarks/strength-20261102.cjs');
const {cases:forcingCases}=require('../games/gomoku/benchmarks/forcing-20261102.cjs');
const ROOT=path.resolve(__dirname,'..');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const componentCases=['forcing-offcenter-attack','forcing-renju-quiet-defense','forcing-counter-four-decoy'];
// The independent verifier enumerates replies even after a double winning point.
const verificationLimits={maxNodes:1000000};
async function run({matrix='legacy',baseline='db98e0e',rounds=3,includeQuiet=true,budget=1000,maxDepth,maxNodes}={}){
  if(!['legacy','components'].includes(matrix)||!Number.isInteger(budget)||budget<10||budget>15000||
    maxDepth!==undefined&&(!Number.isInteger(maxDepth)||maxDepth<1||maxDepth>19)||
    maxNodes!==undefined&&(!Number.isSafeInteger(maxNodes)||maxNodes<0)||
    matrix==='legacy'&&(maxDepth!==undefined||maxNodes!==undefined))throw Error('基准配置无效');
  const old=runtime('gomoku',baseline),current=runtime('gomoku'),samples=[];
  const positions=[...cases,
    ...(matrix==='components'?forcingCases.filter(item=>componentCases.includes(item.id)):[]),
    ...(includeQuiet?(matrix==='components'?searchPositions:searchPositions.slice(0,2)).map(item=>({...item,partition:'quiet-throughput'})):[])
  ].map(item=>({...item,game:item.createGame()}));
  const plans=matrix==='components'?[
    // Compare the budget change to the Git baseline as well as one switch at a time.
    ...((maxNodes===undefined)?[{name:'baseline-stable',rt:old,budget}]:[]),
    {name:'stable',rt:current,budget},
    {name:'full-threat-updates',rt:current,budget,forcingOptions:{geometryOnly:false}},
    {name:'leaf-vcf',rt:current,budget,forcingOptions:{leafVcf:true}},
    {name:'vct-4',rt:current,budget,forcingOptions:{vctMaxDepth:4}},
    {name:'opponent-vct-4',rt:current,budget,forcingOptions:{opponentVctMaxDepth:4}}
  ]:[{name:'old-5s',rt:old,budget:5000},{name:'new-5s',rt:current,budget:5000},{name:'new-10s',rt:current,budget:10000},{name:'new-5s-vcf4',rt:current,budget:5000,forcingOptions:{vcfMaxDepth:4}},{name:'new-5s-no-cache',rt:current,budget:5000,forcingOptions:{cache:false}}];
  for(const item of positions)for(let round=0;round<rounds;round++)for(const plan of round%2?plans.slice().reverse():plans){
    const {game}=item;plan.rt.reset();const result=await plan.rt.search(game,plan.budget,{forcingOptions:plan.forcingOptions,maxDepth,maxNodes}),d=result.decision;
    const legal=!!plan.rt.apply(game,d),verified=d.forcedLine?verifyImmutable(game,game.turn,d.forcedLine,verificationLimits):false;
    const pass=item.accept?legal&&(!d.forcedLine||verified)&&(item.category==='deep-vcf'?verified:await item.accept(game,d)):null;
    const opposite=d.opponentThreat,opponentCertificates=opposite?[opposite.proof,...opposite.additionalProofs??[]].map(proof=>({move:proof.move,verified:verifyImmutable(game,opposite.attacker,proof,verificationLimits)})):[];
    samples.push({id:item.id,partition:item.partition,rule:game.rule,size:game.size,round,variant:plan.name,budgetMs:plan.budget,legal,pass,
      certificate:verified,verification:d.forcedLine?(verified?'verified':'invalid-or-verifier-bound'):'absent',opponentCertificates,
      source:d.source,move:d.move?{r:d.move.r,c:d.move.c}:null,score:d.score??null,depth:d.depth,targetDepth:d.targetDepth??null,tacticalDepth:d.tacticalDepth??null,
      nodes:d.nodes,searchNodes:d.searchNodes??null,tacticalNodes:d.tacticalNodes??null,vctNodes:d.vctNodes??null,wallMs:result.wallMs,nodeLimit:d.nodeLimit??null,
      stopReason:d.stopReason??null,forcingStages:d.forcingStages??null,leafVcf:d.leafVcf??null,opponentSearch:d.opponentSearch??null,defenseSearch:d.defenseSearch??null,
      forcingCacheHits:d.forcingCacheHits??null,ordinaryRootContainsKnown:item.knownAnswers?.length?item.knownAnswers.some(m=>d.candidateMoves?.some(c=>c.r===m.r&&c.c===m.c)):null});
  }
  const grouped={};for(const row of samples)(grouped[row.partition+'/'+row.variant]??=[]).push(row);
  const fixtures=Object.fromEntries(['deep-forcing-20261103.cjs','forcing-20261102.cjs','strength-20261102.cjs'].map(file=>[file,hash(fs.readFileSync(path.join(ROOT,'games/gomoku/benchmarks',file)))]));
  return{format:2,date:new Date().toISOString(),matrix,baseline,node:process.version,platform:process.platform,cpu:require('node:os').cpus()[0]?.model,rounds,verificationLimits,
    note:'既有题库用于回归和消融，历史 holdout 标签不代表本次仍未接触。重复轮次不是新题。安静局面只测吞吐。串行同机并交替执行顺序。固定节点模式仍有安全时间上限，旧基线不支持节点模式而省略。独立验证未通过可能是无效或超出验证器界限。',
    nodeDefinition:'minimax 调用、战术求解节点与防守重验节点计入总额。独立证书验证节点在各阶段 verification.nodes 单列。',
    sources:{baseline:old.fingerprints,current:current.fingerprints,harness:hash(fs.readFileSync(__filename)),runtimeHarness:hash(fs.readFileSync(require.resolve('./benchmark-ai.cjs'))),fixtures},
    positions:positions.map(({id,partition,game})=>({id,partition,size:game.size,rule:game.rule,turn:game.turn,hash:hash(JSON.stringify(game.grid))})),
    plans:plans.map(plan=>({name:plan.name,revision:plan.rt===old?baseline:'working-tree',budgetMs:plan.budget,maxDepth:maxDepth??null,maxNodes:maxNodes??null,useBook:false,forcingOptions:plan.forcingOptions??{}})),
    summary:Object.fromEntries(Object.entries(grouped).map(([name,rows])=>[name,{
      ...summary(rows),
      passed:rows.every(row=>row.pass===null)?null:rows.filter(row=>row.pass).length,
      legal:rows.every(row=>row.legal),
      certificates:rows.filter(row=>row.certificate).length,
      unverifiedOpponentCertificates:rows.reduce((count,row)=>count+row.opponentCertificates.filter(proof=>!proof.verified).length,0)
    }])),samples};
}
if(require.main===module){
  const args=process.argv.slice(2),options={};let output;
  for(let i=0;i<args.length;i+=2){const value=args[i+1];if(value===undefined)throw Error('参数缺少值');switch(args[i]){case'--compare':options.baseline=value;break;case'--rounds':options.rounds=Number(value);break;case'--matrix':options.matrix=value;break;case'--budget':options.budget=Number(value);break;case'--depth':options.maxDepth=Number(value);break;case'--nodes':options.maxNodes=Number(value);break;case'--quiet':if(!['true','false'].includes(value))throw Error('quiet必须为true/false');options.includeQuiet=value==='true';break;case'--output':output=path.resolve(ROOT,value);break;default:throw Error('未知参数');}}
  if(options.rounds!==undefined&&(!Number.isInteger(options.rounds)||options.rounds<1||options.rounds>10)||output&&!output.startsWith(path.join(ROOT,'docs')+path.sep))throw Error('基准参数无效');
  run(options).then(report=>{if(output)fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(report.summary,null,2));if(report.samples.some(row=>!row.legal))process.exitCode=1;}).catch(error=>{console.error(error);process.exitCode=1;});
}
module.exports={run};
