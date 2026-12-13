'use strict';
const E=require('../engine.js');
const A=require('../ai.js');
const V=require('../evaluation.js');
const Local=require('../local-solver.js');
const {endgame}=require('./goal-cases.cjs');
const {sources}=require('./tradeoffs-19.json');

const contact={id:'contact-42',type:'capture-and-rescue',referenceMoves:[21,120,161],
  moves:[103,122,141,175,82,123,179,156,80,160,104,138,158,195,102,200,194,119,162,140,100,84,83,121,99,177,159,137,118,181,198,101,124,199,139,157,142,197,180,176,196,178]};
const endgameControl={id:'late-neutral-point',type:'area-control',referenceMoves:[313,null]};

function apply(game,move){
  const result=move===null?E.pass(game):E.play(game,move);
  if(!result.ok)throw Error('Illegal continuation at ply '+(game.history.length+1)+': '+move);
  return result;
}
function replay(position){
  if(position===endgameControl)return apply(apply(endgame(19,1),47).game,180).game;
  return position.moves.reduce((game,move)=>apply(game,move).game,E.createGame({size:19}));
}

function inspect(game,move,evaluation){
  const side=game.turn,enemy=E.opponent(side),root=apply(game,move),after=root.game;
  let maxTaken=0,reply=null,settled=null;
  const capturedOwn=new Set();
  if(after.phase==='playing'){
    for(const answer of E.legalMoves(after).concat(null)){
      const branch=apply(after,answer);
      for(const taken of branch.captured)capturedOwn.add(taken);
      if(branch.captured.length>maxTaken){maxTaken=branch.captured.length;reply=answer;}
    }
  }
  // Area is formal only if the point has been played and the resulting pass
  // confirmation is independently found settled. Early area remains provisional.
  let scored=after;
  if(after.phase==='playing')scored=apply(after,null).game;
  if(scored.phase==='playing')scored=apply(scored,null).game;
  if(scored.phase==='scoring'&&Local.inspectSettlement(scored).canFinish){
    const agreed=E.confirmScore(E.confirmScore(scored,side).game,enemy).game;
    const terminal=E.finish(agreed);
    if(terminal.ok)settled=terminal.game.result;
  }
  const {value,components}=V.inspect(after,side,evaluation);
  const area=E.score(after);
  return {move,captured:root.captured.length,maxTaken,reply,atRisk:[...capturedOwn].sort((a,b)=>a-b),
    worstReplyNet:root.captured.length-maxTaken,evaluation:{value,components},
    provisionalArea:area[side===1?'black':'white']-area[side===1?'white':'black'],
    settledArea:!settled?null:settled[side===1?'black':'white']-settled[side===1?'white':'black']};
}

// Exact four placements for the net-capture objective. On the last ply
// any capture must fill the sole liberty of an opposing chain; pass covers
// all zero-capture replies. Earlier plies enumerate all legal moves and pass.
function fourPlyMaterial(game,move){
  const side=game.turn,opponent=E.opponent(side);
  const before=game.captures[side]-game.captures[opponent];
  function replies(position){
    if(position.phase!=='playing')return [{move:null,game:position}];
    return E.legalMoves(position).concat(null).map(move=>({move,game:apply(position,move).game}));
  }
  function lastCapture(position){
    if(position.phase!=='playing')return {move:null,count:0};
    const seen=new Set(),targets=new Set();
    for(let point=0;point<position.board.length;point++){
      if(position.board[point]!==side||seen.has(point))continue;
      const chain=E.groupAt(position.board,point,position.size);
      chain.stones.forEach(stone=>seen.add(stone));
      if(chain.liberties.length===1)targets.add(chain.liberties[0]);
    }
    let count=0,move=null;
    for(const target of targets){
      const next=E.play(position,target);
      if(next.ok&&next.captured.length>count){move=target;count=next.captured.length;}
    }
    return {move,count};
  }
  let result={net:Infinity},nodes=0;
  for(const reply of replies(apply(game,move).game)){
    let best={net:-Infinity};
    for(const response of replies(reply.game)){
      const after=response.game,final=lastCapture(after);
      const net=after.captures[side]-after.captures[opponent]-before-final.count;
      if(net>best.net)best={response:response.move,last:final.move,net};
      nodes++;
    }
    if(best.net<result.net)result={move,reply:reply.move,...best};
  }
  return {...result,nodes};
}

function trace(game,position,result){
  const stats=result.stats,diagnostic=stats.rootTrace;
  const references=[...new Set([...position.referenceMoves,result.move])];
  return {move:result.move,depth:stats.depth,elapsedMs:stats.elapsedMs,nodes:stats.nodes,stopReason:stats.stopReason,
    priorityPolicy:stats.priorityPolicy?.source??null,
    searchCandidates:stats.candidates,scanComplete:diagnostic.scanComplete,
    iterations:diagnostic.iterations,proofCandidates:diagnostic.verifiedCandidates,evaluationOptions:diagnostic.evaluation,
    references:references.map(move=>{
      const rank=diagnostic.ranking.findIndex(entry=>entry.move===move);
      const candidate=diagnostic.ranking[rank];
      return {rank:rank<0?null:rank+1,initialCandidate:diagnostic.initial.includes(move),
        searchedCandidate:stats.candidates.includes(move),protected:!!candidate?.protected,
        reasons:candidate?.reasons??[],...inspect(game,move,diagnostic.evaluation)};
    })};
}

// Alternate opponents use only the rules. They target weak groups or look
// for playable points in opposing space, independent of the AI's evaluator.
function replyWithRules(game,policy){
  const enemy=E.opponent(game.turn),groups=new Map(),size=game.size;
  for(let point=0;point<game.board.length;point++){
    if(!game.board[point]||groups.has(point))continue;
    const block=E.groupAt(game.board,point,size);
    for(const stone of block.stones)groups.set(stone,block);
  }
  const area=E.score(game);
  let move=null,best=-Infinity;
  for(let point=0;point<game.board.length;point++){
    if(game.board[point])continue;
    const played=E.play(game,point);
    if(!played.ok)continue;
    const near=E.neighbors(point,size),block=E.groupAt(played.game.board,point,size);
    const touched=new Set(near.map(index=>groups.get(index)));
    touched.delete(undefined);
    let rescued=0,attacked=0;
    for(const group of touched){
      const color=game.board[group.stones[0]];
      if(color===game.turn&&group.liberties.length===1&&block.liberties.length>1)rescued+=group.stones.length;
      if(color===enemy&&group.liberties.length===2)attacked+=group.stones.length;
    }
    let pressure=attacked*6+rescued*10+played.captured.length*12;
    if(policy==='invasion'){
      const row=Math.floor(point/size),column=point%size;
      let enemyNear=0,friendlyNear=0;
      for(let y=Math.max(0,row-2);y<=Math.min(size-1,row+2);y++){
        for(let x=Math.max(0,column-2);x<=Math.min(size-1,column+2);x++){
          if(Math.abs(y-row)+Math.abs(x-column)>2)continue;
          const color=game.board[y*size+x];
          if(color===enemy)enemyNear++;
          if(color===game.turn)friendlyNear++;
        }
      }
      const open=near.filter(index=>!game.board[index]).length;
      pressure=played.captured.length*9+rescued*8+attacked*2+Math.min(enemyNear,5)*2
        +Math.min(friendlyNear,3)*1.3+open*1.5+(area.ownership[point]===enemy?5:0);
    }
    const fillsEye=near.every(index=>game.board[index]===game.turn);
    const risk=block.liberties.length===1?16+block.stones.length*7:fillsEye?35:0;
    const score=pressure+Math.min(block.liberties.length,5)-risk;
    if(score>best){best=score;move=point;}
  }
  return best<0&&Local.inspectSettlement(game).canFinish?null:move;
}

async function continueTradeoff(start,root,policy,{plies=16,budgetMs=500}={}){
  const side=start.turn,enemy=E.opponent(side),readings=[];
  let game=apply(start,root).game,used=1;
  function advance(){
    if(game.phase!=='scoring')return;
    if(Local.inspectSettlement(game).canFinish){
      game=E.finish(E.confirmScore(E.confirmScore(game,1).game,2).game).game;
    }else game=E.resume(game).game;
  }
  while(used<plies){
    advance();
    if(game.phase==='finished')break;
    const move=game.turn===side||policy==='current'
      ?(await A.chooseMove(game,{difficulty:'hard',budgetMs,multiGroupRescue:false})).move
      :replyWithRules(game,policy);
    game=apply(game,move).game;
    used++;
    if(used===8||used===plies){
      const area=E.score(game),difference=(area.black-area.white)*(side===1?1:-1);
      readings.push({ply:used,provisionalArea:difference,neutral:area.neutral});
    }
  }
  if(game.phase==='scoring'&&Local.inspectSettlement(game).canFinish)advance();
  const netCaptures=game.captures[side]-game.captures[enemy]-start.captures[side]+start.captures[enemy];
  const settled=game.phase==='finished'?{black:game.result.black,white:game.result.white,winner:game.winner}:null;
  return {root,side,policy,budgetMs,plies:used,netCaptures,readings,settled,events:game.history.slice(start.history.length)};
}

async function run(budgetMs,ids,settings={}){
  const eligible=[contact,...sources.filter(p=>settings.comparePressure||p.partition==='development'),endgameControl];
  const positions=ids.length?ids.map(id=>{
    const position=eligible.find(candidate=>candidate.id===id);
    if(!position)throw Error('Expected development position: '+id);
    return position;
  }):eligible;
  const rows=[];
  for(const [index,position] of positions.entries()){
    const game=replay(position);
    const options={difficulty:'hard',budgetMs,rootTrace:true,maxDepth:settings.maxDepth};
    const results={};
    const modes=settings.comparePressure
      ?(index%2?['withoutMultiGroupRescue','current']:['current','withoutMultiGroupRescue'])
      :position===contact?['current','withoutRescue']:['current'];
    for(const mode of modes){
      const comparison=mode==='withoutMultiGroupRescue'?{multiGroupRescue:false}
        :mode==='withoutRescue'?{rescueComparison:false}:{};
      results[mode]=trace(game,position,await A.chooseMove(game,{...options,...comparison}));
    }
    rows.push({id:position.id,type:position.type,side:game.turn,plies:game.history.length,budgetMs,...results});
    if(settings.onRow)settings.onRow(rows.at(-1));
  }
  return rows;
}

async function main(args){
  const mode=['pressure','continue'].includes(args[0])?args.shift():'trace';
  const [budget=mode==='continue'?'500':'1000',...ids]=args;
  const budgetMs=Number(budget);
  if(!/^[0-9]+$/.test(budget)||budgetMs<1||budgetMs>10000)throw Error('Expected a 1–10000 ms budget.');
  const onRow=row=>console.log(JSON.stringify(row));
  if(mode==='continue'){
    const source=sources.find(position=>position.seed===7113),game=replay(source);
    for(const policy of ['weak-group','invasion','current']){
      for(const root of [60,...source.referenceMoves])onRow(await continueTradeoff(game,root,policy,{budgetMs}));
    }
  }else await run(budgetMs,ids,{onRow,comparePressure:mode==='pressure'});
}
if(require.main===module)main(process.argv.slice(2)).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={contact,endgameControl,replay,inspect,fourPlyMaterial,continueTradeoff,run};
