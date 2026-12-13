'use strict';
// Discovery only: rules and bounded tactical proofs, never AI selection.
// Frozen answers are independently recomputed before any AI experiment.
const fs=require('node:fs'),path=require('node:path');
const E=require('../games/go/engine.js'),Local=require('../games/go/local-solver.js'),O=require('../games/go/benchmarks/ladder-oracle-v2.cjs'),{ladder}=require('../games/go/benchmarks/freeze-ladder-v3.cjs');
const paths=[
  [[4,1],[4,2],[5,2],[5,3],[6,3]],
  [[4,1],[4,2],[4,3],[5,3],[5,4]],
  [[2,2],[3,2],[3,3],[4,3],[4,4]],
  [[6,1],[6,2],[6,3],[6,4],[6,5]],
  [[1,6],[2,6],[2,5],[3,5],[3,4]],
];
const sleep=()=>new Promise(resolve=>setTimeout(resolve,0));
async function test(base,extra,size,preference){
  const target=base.target,white=base.game.board.slice();
  if(white[extra]===2||!E.neighbors(target,size).includes(extra))return null;
  white[extra]=2;
  const targets=E.groupAt(white,target,size).stones;
  const blocked=new Set([...base.game.board.keys()].filter(i=>base.game.board[i]===1&&i!==extra));
  // A different legal position may replace one surrounding black stone with
  // another target stone. This is authored geometry, not a replayed capture.
  for(const n of E.neighbors(extra,size))if(!white[n]&&!base.attacks.includes(n))blocked.add(n);
  const black=[...blocked];for(const i of black)white[i]=1;white[extra]=2;
  let game;try{game=E.createPosition({size,board:white,turn:1});}catch(_){return null;}
  const group=E.groupAt(game.board,target,size);
  if(group.stones.length<2||group.liberties.length!==2||!group.liberties.includes(base.attacks[0]))return null;
  const region=[...new Set(base.region.concat(targets,black.filter(i=>!base.game.board[i])))].sort((a,b)=>a-b),rootMoves=group.liberties.slice();
  for(const maxPlies of [base.maxPlies,Math.max(5,base.maxPlies-2)]){
    const scope={goal:{type:'capture',targets,minNetGain:1,color:1},region,rootMoves,defenseScope:'full',maxPlies,attackPolicy:'target-liberties-atari-v1'};
    const solved=await Local.solve(game,{...scope,budgetMs:10000,maxNodes:100000});
    if(solved.status!=='win')continue;
    const oracle=O.answer(game,{type:'capture',targets,minNetGain:1,color:1,region,rootMoves,maxPlies});
    if(!oracle.acceptedMoves.length)throw Error('Independent oracle rejected a discovered candidate');
    return{size,preference,path:base.path,extra,targets,black,white:white.map((v,i)=>v===2&&!targets.includes(i)?0:v),region,rootMoves,maxPlies,line:solved.line,solveNodes:solved.nodes,oracle,blackCount:black.length};
  }
  return null;
}
(async()=>{
  const found=[];
  for(const p of paths)for(const preference of [0,1])for(const size of [9]){
    const base=ladder(p,size,preference),neighbors=E.neighbors(base.target,size).filter(i=>base.game.board[i]!==2);
    for(const extra of neighbors){const result=await test({...base,path:p},extra,size,preference);if(result){found.push(result);console.log('FOUND',JSON.stringify(result));}await sleep();}
  }
  const output=path.resolve(__dirname,'../test-results/go-multistone-discovery.json');
  fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify({format:1,source:'rules-and-independent-oracle-only',found},null,2)+'\n');
  console.log(JSON.stringify({output,candidates:found.length}));
})().catch(error=>{console.error(error);process.exitCode=1;});
