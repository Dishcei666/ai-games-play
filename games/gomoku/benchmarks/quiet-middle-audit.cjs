'use strict';
const E=require('../engine.js');
const AI=require('../ai.js');
const {examine}=require('./transition-audit.cjs');
const {crossedThrees}=require('./transition-lines.cjs');
const {proveRoot}=require('./forcing-20261102.cjs');
const {verifyImmutable}=require('./deep-forcing-20261103.cjs');

const SIZE=19;
const DIRS=[[1,0],[0,1],[1,1],[1,-1]];
const SPECS=Object.freeze([
  [5440,'freestyle','shape',18],[5452,'renju','spread',19],
  [5469,'freestyle','spread',21],[5481,'renju','shape',22],
  [5522,'renju','spread',18],[5582,'freestyle','shape',19],
  [5676,'renju','shape',21],[5855,'freestyle','spread',22]
]);

function immediate(game,piece){
  for(let r=0;r<SIZE;r++)for(let c=0;c<SIZE;c++){
    if(game.grid[r][c]===0 && E.analyzeMove(game.grid,r,c,piece,game.rule).winningCells.length)return true;
  }
  return false;
}

// Hand-built opponents: count blocked/unblocked spans, or prefer competing
// groups with enough room to grow. Only use them to generate legal positions.
function pattern(grid,r,c,piece){
  let score=0;
  for(const [dy,dx] of DIRS){
    let strongest=0;
    for(let start=-4;start<=0;start++){
      let count=1;
      for(let i=start;i<start+5;i++){
        if(!i)continue;
        const cell=grid[r+i*dy]?.[c+i*dx];
        if(cell===undefined||cell===3-piece){count=0;break;}
        if(cell===piece)count++;
      }
      strongest=Math.max(strongest,count);
    }
    score+=[0,0,2,12,100,100000][strongest];
  }
  return score;
}

function makePosition([id,rule,black,plies]){
  let seed=id;
  function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
  let game=E.createGame(SIZE,rule);
  for(let ply=0;ply<plies;ply++){
    const shape=(game.turn===1)===(black==='shape');
    const candidates=[];
    for(let r=2;r<SIZE-2;r++)for(let c=2;c<SIZE-2;c++){
      if(game.grid[r][c])continue;
      const own=pattern(game.grid,r,c,game.turn),enemy=pattern(game.grid,r,c,3-game.turn);
      if(own>=100||enemy>=100)continue;
      const center=Math.max(Math.abs(r-9),Math.abs(c-9));
      if(!ply&&center>2)continue;
      let contact=0, room=0;
      for(const m of game.history){
        const distance=Math.max(Math.abs(r-m.r),Math.abs(c-m.c));
        if(distance<=2)contact++;
        if(distance===3||distance===4)room++;
      }
      if(ply&&contact===0&&room===0)continue;
      const score=shape?own+enemy*.65-center*.2+random()*36:
        own*.55+enemy*.95+Math.min(room,4)*2-contact*2-center*.1+random()*36;
      candidates.push({r,c,score});
    }
    candidates.sort((a,b)=>b.score-a.score);
    let next;
    for(const {r,c} of candidates){
      const child=E.play(game,r,c);
      if(child&&!child.gameOver){next=child;break;}
    }
    if(!next)throw Error('No legal quiet continuation for seed '+id);
    game=next;
  }
  if(immediate(game,1)||immediate(game,2))throw Error('Position has an immediate win: '+id);
  return {id,black,game};
}

function inspect(game,move){
  const counter=examine(game,move);
  const next=E.play(game,move.r,move.c);
  const quiet={tested:0,unknown:0,proved:[]};
  if(!next.gameOver)for(const point of crossedThrees(next)){
    quiet.tested++;
    const line=proveRoot(next.grid,next.turn,point,next.rule);
    if(line.status==='unknown')quiet.unknown++;
    if(line.status==='proved'){
      if(!verifyImmutable(next,next.turn,line.proof,{maxNodes:1000000}))throw Error('Invalid quiet counter');
      quiet.proved.push(point);
    }
  }
  return {counter,quiet};
}

async function compare(position,{budgetMs,maxDepth,reverse=false,feature='splitThreeEvaluation'}){
  const {id,black,game}=position;
  const rows=[];
  for(const enabled of reverse?[true,false]:[false,true]){
    const result=await AI.createEngine().search({grid:game.grid,rule:game.rule,piece:game.turn,difficulty:'standard',
      budgetMs,maxDepth,diagnostics:true,forcingOptions:{[feature]:enabled}});
    const {r,c}=result.move, move={r,c};
    rows.push({enabled,move,elapsed:result.elapsed,nodes:result.nodes,depth:result.depth,
      source:result.source,stop:result.stopReason,score:result.score,rank:result.rootRanks.find(p=>p.r===r&&p.c===c)?.rank,
      ...inspect(game,move)});
  }
  return {id,black,rule:game.rule,piece:game.turn,history:game.history,rows};
}

async function main(){
  const budgetMs=Number(process.argv[2]??15000),maxDepth=process.argv[3]===undefined?undefined:Number(process.argv[3]);
  if(!Number.isInteger(budgetMs)||budgetMs<1||budgetMs>15000||
     (maxDepth!==undefined&&(!Number.isInteger(maxDepth)||maxDepth<1||maxDepth>10)))throw Error('Invalid search bounds');
  for(const [index,spec] of SPECS.entries()){
    console.log(JSON.stringify(await compare(makePosition(spec),{budgetMs,maxDepth,reverse:index%2===1})));
  }
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={SPECS,makePosition,compare};
