'use strict';
// Developer-only calibration: scramble length is never reported as solution depth.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');
const E=require('../games/sliding-puzzle/js/engine.js');
const ROOT=path.resolve(__dirname,'..');
function distances3(){
  const goal='123456780',distance=new Map([[goal,0]]),queue=[goal];
  for(let head=0;head<queue.length;head++){
    const board=queue[head],zero=board.indexOf('0'),row=Math.floor(zero/3),col=zero%3;
    const neighbors=[];if(row)neighbors.push(zero-3);if(row<2)neighbors.push(zero+3);if(col)neighbors.push(zero-1);if(col<2)neighbors.push(zero+1);
    for(const next of neighbors){const cells=board.split('');[cells[zero],cells[next]]=[cells[next],cells[zero]];const key=cells.join('');
      if(!distance.has(key)){distance.set(key,distance.get(board)+1);queue.push(key);}
    }
  }
  return distance;
}
function lowerBound(board,size){
  return board.reduce((total,tile,index)=>tile?total+Math.abs(Math.floor(index/size)-Math.floor((tile-1)/size))+Math.abs(index%size-(tile-1)%size):total,0);
}
function verifySteps(board,size,steps){
  if(!Array.isArray(steps))return false;const current=board.slice();
  for(const index of steps){const zero=current.indexOf(0);
    if(!Number.isInteger(index)||index<0||index>=current.length||Math.abs(Math.floor(index/size)-Math.floor(zero/size))+Math.abs(index%size-zero%size)!==1)return false;
    [current[zero],current[index]]=[current[index],current[zero]];
  }
  return current.every((tile,index)=>tile===(index+1)%current.length);
}
function distribution(values){
  if(!values.length)return null;const sorted=values.slice().sort((a,b)=>a-b),q=p=>sorted[Math.min(sorted.length-1,Math.floor(p*(sorted.length-1)))];
  return{min:sorted[0],p10:q(.1),median:q(.5),p90:q(.9),max:sorted.at(-1),mean:Number((sorted.reduce((a,b)=>a+b,0)/sorted.length).toFixed(2))};
}
function main(args){
  const options={seeds:16,seed:1101,budget:250,output:null};
  for(let i=0;i<args.length;i+=2){const key={'--seeds':'seeds','--seed':'seed','--budget':'budget','--output':'output'}[args[i]];if(!key||args[i+1]===undefined)throw Error('用法：node scripts/benchmark-sliding.cjs [--seeds 1..100] [--seed 起始种子] [--budget 1..1000毫秒] [--output docs/报告.json]');options[key]=key==='output'?args[i+1]:Number(args[i+1]);}
  if(!Number.isInteger(options.seeds)||options.seeds<1||options.seeds>100||!Number.isInteger(options.seed)||options.seed<0||options.seed>0xffffffff||!Number.isInteger(options.budget)||options.budget<1||options.budget>1000)throw Error('标定参数无效');
  const output=options.output&&path.resolve(ROOT,options.output);if(output&&!output.startsWith(path.join(ROOT,'docs')+path.sep))throw Error('报告仅写入docs目录');
  const exact=distances3(),rows=[];
  for(const size of E.SIZES)for(const difficulty of E.DIFFICULTIES)for(let offset=0;offset<options.seeds;offset++){
    const seed=(options.seed+offset)>>>0,game=E.createGame({size,difficulty,seed});
    const started=performance.now(),result=E.analyzeSolution(game,{timeLimitMs:options.budget}),wallMs=performance.now()-started;
    const solved=result.status==='solved',depth=size===3?exact.get(game.board.join('')):null;
    const valid=solved?verifySteps(game.board,size,result.steps):null;
    if(solved&&!valid||size===3&&solved&&result.steps.length!==depth||size>3&&result.optimal)throw Error('求解结果或最短解声明不正确');
    rows.push({size,difficulty,seed,shuffleSteps:game.shuffleSteps,manhattanLowerBound:lowerBound(game.board,size),exactDepth:depth,solutionLength:solved?result.steps.length:null,solutionValid:valid,optimal:result.optimal,status:result.status,wallMs:Number(wallMs.toFixed(3)),nodes:result.nodes});
  }
  const summary=[];
  for(const size of E.SIZES)for(const difficulty of E.DIFFICULTIES){const group=rows.filter(row=>row.size===size&&row.difficulty===difficulty);
    summary.push({size,difficulty,samples:group.length,solved:group.filter(row=>row.solutionValid).length,exactDepth:distribution(group.map(row=>row.exactDepth).filter(Number.isFinite)),lowerBound:distribution(group.map(row=>row.manhattanLowerBound)),solutionLength:distribution(group.map(row=>row.solutionLength).filter(Number.isFinite)),wallMs:distribution(group.map(row=>row.wallMs))});
  }
  const report={format:1,createdAt:new Date().toISOString(),node:process.version,options,oracleStates:exact.size,sources:Object.fromEntries(['games/sliding-puzzle/js/engine.js','scripts/benchmark-sliding.cjs'].map(file=>[file,crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT,file))).digest('hex')])),note:'3阶精确深度由独立的完整反向BFS标定；4–6阶只报告曼哈顿下界及已验证可行解长度，不以生成步数或分层解长度冒充最短解。时间仅为本机提示计算诊断，未解决不等于无解；样本不是全分布保证。',summary,cases:rows};
  if(output)fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({oracleStates:exact.size,summary},null,2));return report;
}
if(require.main===module){try{main(process.argv.slice(2));}catch(error){console.error(error.message);process.exitCode=1;}}
module.exports={distances3,lowerBound,verifySteps,distribution,main};
