'use strict';
// Record legal self-play branches from an observed match before implementing
// the next search component. This creates source histories, not oracle answers.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../games/go/engine.js'),A=require('../games/go/ai.js');
const ROOT=path.resolve(__dirname,'..'),sourceFile=path.join(ROOT,'docs/go-ladder-v3-pairs-smoke-rollout-v2-10s-20261111.json');
const output=path.join(__dirname,'../games/go/benchmarks/ladder-v4-source.json');
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
async function main(){
  if(fs.existsSync(output))throw Error('Frozen v4 source already exists; never overwrite it');
  const raw=fs.readFileSync(sourceFile),report=JSON.parse(raw),sample=report.samples.find(x=>x.currentSide===1);
  if(!sample)throw Error('Observed v4 source match is missing');
  const initial=E.restore(sample.startPosition),prefix=sample.trace.slice(0,26).map(x=>x.move);
  function replay(moves){let game=E.createPosition(initial.initial);for(const move of moves){const next=move===null?E.pass(game):E.play(game,move);if(!next.ok)throw Error('Illegal v4 source replay');game=next.game;}return game;}
  const branches=[];
  for(const [id,first]of [['observed-capture',51],['alternate-liberty',49]]){
    const moves=prefix.concat(first);let game=replay(moves),generated=0;
    if(!E.play(replay(prefix),first).ok)throw Error('Illegal branch root '+first);
    while(game.phase==='playing'&&generated<64){
      const result=await A.chooseMove(game,{difficulty:'hard',budgetMs:200,maxDepth:5,nodeLimit:12000});
      const next=result.move===null?E.pass(game):E.play(game,result.move);if(!next.ok)throw Error('AI returned an illegal source move');
      moves.push(result.move);game=next.game;generated++;
      if(game.passes>=2)break;
      console.log(id,generated,result.move,result.stats.stopReason);
    }
    branches.push({id,branchRoot:first,observedPrefixPlies:26,moves,finalPhase:game.phase,finalPasses:game.passes});
  }
  const data={format:1,id:'go-ladder-v4-source-20261111',createdAt:new Date().toISOString(),sourceReport:'docs/go-ladder-v3-pairs-smoke-rollout-v2-10s-20261111.json',sourceSha256:hash(raw),initial:initial.initial,searchProfile:{difficulty:'hard',budgetMs:200,maxDepth:5,nodeLimit:12000,experimentalOptions:false},policy:'The first 26 plies come from the observed legal match. One branch keeps its observed capture; the other takes the alternate legal liberty. Stable default AI only extends both branches. These are replayable self-play histories, not human games or whole-board solutions.',branches};
  fs.writeFileSync(output,JSON.stringify(data,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({output,branches:branches.map(x=>({id:x.id,plies:x.moves.length,phase:x.finalPhase}))},null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
