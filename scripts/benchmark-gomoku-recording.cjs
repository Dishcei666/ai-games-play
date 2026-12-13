'use strict';
// Same machine, serial and alternating order; this is a recorded development
// regression, never a new holdout or an overall strength rating.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {runtime}=require('./benchmark-ai.cjs');
const {position,counterplan,verifyImmutable}=require('../games/gomoku/benchmarks/recorded-opening-20261109.cjs');
const ROOT=path.resolve(__dirname,'..');
async function run({budget=10000,rounds=2,compare='db98e0e'}={}){
  if(!Number.isInteger(budget)||budget<10||budget>15000||!Number.isInteger(rounds)||rounds<1||rounds>5)throw Error('Invalid budget/rounds');
  const old=runtime('gomoku',compare),current=runtime('gomoku'),game=position(9),reference=counterplan(game);
  if(!reference||!verifyImmutable(game,1,reference))throw Error('Recorded reference plan failed independent verification');
  const plans=[{name:'baseline',rt:old},{name:'candidate',rt:current}],rows=[];
  for(let round=0;round<rounds;round++)for(const plan of round%2?plans.slice().reverse():plans){
    plan.rt.reset();const measured=await plan.rt.search(game,budget),result=measured.decision,next=plan.rt.apply(game,result);
    const rebuilt=next?counterplan(next):null;
    rows.push({round,variant:plan.name,budgetMs:budget,legal:!!next,move:result.move?{r:result.move.r,c:result.move.c}:null,source:result.source,depth:result.depth,score:result.score,nodes:result.nodes,wallMs:measured.wallMs,
      opponentThreats:result.opponentThreats,refutedCandidates:result.refutedCandidates,forcingStages:result.forcingStages,
      originalCertificateStillValid:next?verifyImmutable(next,1,reference):null,
      recordedCounterplanStillProved:rebuilt?verifyImmutable(next,1,rebuilt):false});
  }
  return{format:1,date:new Date().toISOString(),baseline:compare,node:process.version,cpu:os.cpus()[0]?.model,budgetMs:budget,rounds,
    note:'用户录屏第9手、固定命名黑棋三次进攻反击；完整白方防守由独立不可变规则重验。false只表示该反击未获证明，不表示全局安全、和棋或获胜；短题与衍生尺寸均为开发回归，不充当独立留出或棋力评级。',
    position:{size:game.size,rule:game.rule,moves:game.history},sources:{baseline:old.fingerprints,candidate:current.fingerprints},
    summary:Object.fromEntries(plans.map(({name})=>{const selected=rows.filter(row=>row.variant===name);return[name,{runs:selected.length,legal:selected.every(row=>row.legal),recordedCounterplanStillProved:selected.filter(row=>row.recordedCounterplanStillProved).length,meanMs:Math.round(selected.reduce((sum,row)=>sum+row.wallMs,0)/selected.length)}];})),rows};
}
if(require.main===module){
  const options={},args=process.argv.slice(2);let output;
  for(let i=0;i<args.length;i+=2){
    const value=args[i+1];if(value===undefined)throw Error('Missing value');
    switch(args[i]){case'--budget':options.budget=Number(value);break;case'--rounds':options.rounds=Number(value);break;case'--compare':options.compare=value;break;case'--output':output=path.resolve(ROOT,value);break;default:throw Error('Unknown argument: '+args[i]);}
  }
  if(output&&path.dirname(output)!==path.join(ROOT,'docs'))throw Error('Report must be directly in docs');
  run(options).then(report=>{if(output)fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report.summary,null,2));}).catch(error=>{console.error(error);process.exitCode=1;});
}
module.exports={run};
