'use strict';
// Same-budget search diagnostics, with an equal-depth ablation separating the
// higher ceiling from incremental evaluation/cache implementation improvements.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {runtime,summary}=require('./benchmark-ai.cjs');
const {searchPositions}=require('../games/gomoku/benchmarks/strength-20261102.cjs');
const ROOT=path.resolve(__dirname,'..');
function positions(){
  return searchPositions.map(item=>({id:item.id,game:item.createGame()}));
}
async function run({baseline='db98e0e',budgetMs=10000,rounds=3}={}){
  const current=runtime('gomoku'),old=runtime('gomoku',baseline),samples=[];
  for(const {id,game}of positions())for(let round=0;round<rounds;round++){
    // Alternate execution order; never run CPU measurements concurrently.
    const plans=[{name:'candidate-default',rt:current},{name:'baseline-default',rt:old},{name:'candidate-depth8',rt:current,maxDepth:8},{name:'baseline-depth8',rt:old,maxDepth:8}];
    for(const plan of round%2?plans.slice().reverse():plans){
      plan.rt.reset();const result=await plan.rt.search(game,budgetMs,{maxDepth:plan.maxDepth}),d=result.decision;
      samples.push({id,round,variant:plan.name,rule:game.rule,size:game.size,depth:result.depth,targetDepth:d.targetDepth,wallMs:result.wallMs,nodes:result.nodes,score:d.score,move:{r:d.move?.r,c:d.move?.c},source:d.source,legal:!!plan.rt.apply(game,d),pointCacheHits:d.pointCacheHits??null});
    }
  }
  const grouped={};for(const sample of samples){const key=sample.id+'/'+sample.variant;(grouped[key]??=[]).push(sample);}
  return{format:1,createdAt:new Date().toISOString(),node:process.version,cpu:require('node:os').cpus()[0]?.model,baseline,budgetMs,rounds,note:'固定安静局面；同预算、交替顺序、每次清空跨请求置换表。默认档与同为8层上限的消融分开；完成深度不是棋力评级，时间受机器负载影响。',sources:{candidate:current.fingerprints,baseline:old.fingerprints,harness:crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex')},positions:positions(),summary:Object.fromEntries(Object.entries(grouped).map(([id,rows])=>{const result=summary(rows);delete result.passed;return[id,{...result,legal:rows.every(r=>r.legal)}];})),samples};
}
if(require.main===module){
  const args=process.argv.slice(2),options={};let output=null;
  for(let i=0;i<args.length;i+=2){if(args[i+1]===undefined)throw Error('参数缺少值');const key={'--compare':'baseline','--budget':'budgetMs','--rounds':'rounds','--output':'output'}[args[i]];if(!key)throw Error('未知参数');if(key==='output')output=path.resolve(ROOT,args[i+1]);else options[key]=key==='baseline'?args[i+1]:Number(args[i+1]);}
  if(options.budgetMs!==undefined&&(!Number.isInteger(options.budgetMs)||options.budgetMs<10||options.budgetMs>15000)||options.rounds!==undefined&&(!Number.isInteger(options.rounds)||options.rounds<1||options.rounds>10)||output&&!output.startsWith(path.join(ROOT,'docs')+path.sep))throw Error('基准参数无效');
  run(options).then(report=>{if(output)fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report.summary,null,2));}).catch(error=>{console.error(error);process.exitCode=1;});
}
module.exports={positions,run};
