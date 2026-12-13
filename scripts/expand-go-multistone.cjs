'use strict';
// Expand only independently solved two-stone shapes; no AI is imported.
const fs=require('node:fs'),path=require('node:path'),E=require('../games/go/engine.js'),Local=require('../games/go/local-solver.js'),O=require('../games/go/benchmarks/ladder-oracle-v2.cjs');
const input=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../test-results/go-multistone-discovery.json'),'utf8'));
(async()=>{
  const found=[];
  for(const [index,base]of input.found.entries()){
    if(base.line.length<9||base.oracle.nodes>100000)continue;
    const old=new Set(base.targets);
    for(const extra of base.targets.flatMap(i=>E.neighbors(i,base.size))){
      if(old.has(extra)||base.white[extra]===2)continue;
      const board=base.white.slice();board[extra]=2;
      const targets=E.groupAt(board,base.targets[0],base.size).stones;
      if(targets.length!==old.size+1)continue;
      // Keep the known attack path available, close newly exposed liberties.
      for(const n of E.neighbors(extra,base.size))if(!board[n]&&!base.region.includes(n))board[n]=1;
      board[extra]=2;let game;try{game=E.createPosition({size:base.size,board,turn:1});}catch(_){continue;}
      const group=E.groupAt(game.board,base.targets[0],base.size);
      if(group.liberties.length!==2||!base.rootMoves.every(i=>group.liberties.includes(i)))continue;
      const region=[...new Set(base.region.concat(targets))].sort((a,b)=>a-b);
      const scope={goal:{type:'capture',targets,minNetGain:1,color:1},region,rootMoves:group.liberties,defenseScope:'full',maxPlies:9,attackPolicy:'target-liberties-atari-v1'};
      const solved=await Local.solve(game,{...scope,budgetMs:10000,maxNodes:100000});
      console.log('CHECK',JSON.stringify({index,extra,targets,status:solved.status,nodes:solved.nodes,line:solved.line}));
      if(solved.status!=='win'||solved.line.length<9)continue;
      const oracle=O.answer(game,{type:'capture',targets,minNetGain:1,color:1,region,rootMoves:group.liberties,maxPlies:9});
      if(!oracle.acceptedMoves.length)throw Error('Independent answer rejected expanded shape');
      found.push({index,extra,size:base.size,board,targets,region,rootMoves:group.liberties,maxPlies:9,line:solved.line,solveNodes:solved.nodes,oracle});
      console.log('FOUND',JSON.stringify(found.at(-1)));
    }
  }
  const output=path.resolve(__dirname,'../test-results/go-multistone-expanded.json');fs.writeFileSync(output,JSON.stringify({format:1,source:'independent-two-stone-shapes',found},null,2)+'\n');console.log({output,candidates:found.length});
})().catch(error=>{console.error(error);process.exitCode=1;});
