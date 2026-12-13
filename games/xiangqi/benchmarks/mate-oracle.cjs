'use strict';
// Independent certificate validation. Uses the rules, never the AI's move order,
// evaluator, cache or candidate pruning. Every legal defender reply must occur.
const E=require('../js/engine.js');
function verifyMateProof(game,result,{maxNodes=20000}={}){
  if(!result?.forcedWin||!result.mateProof||result.mateProof.attacker!==game.turn||!Number.isInteger(result.matePlies)||result.matePlies<1||result.matePlies>15)return false;
  const {attacker,scope,tree}=result.mateProof;let nodes=0;
  if(!['all-legal-attacks','checking-attacks'].includes(scope)||!result.move||tree?.edges?.length!==1||tree.edges[0].from!==result.move.from||tree.edges[0].to!==result.move.to)return false;
  function check(state,node,left){
    if(++nodes>maxNodes||left<0||!node||node.side!==state.turn||!Number.isInteger(node.plies)||node.plies<0)return false;
    if(state.status!=='playing')return state.winner===attacker&&node.plies===0&&(!node.edges||node.edges.length===0)&&['checkmate','stalemate'].includes(node.terminal)&&node.terminal===state.reason;
    const legal=E.getLegalMoves(state.board,state.turn);
    if(!legal.length)return false; // Rule application must already have settled a terminal.
    if(!Array.isArray(node.edges)||!node.edges.length||!left)return false;
    const attack=state.turn===attacker;
    if(attack?node.edges.length!==1:node.edges.length!==legal.length)return false;
    const seen=new Set();let longest=0;
    for(const edge of node.edges){
      if(!edge||!legal.some(move=>move.from===edge.from&&move.to===edge.to))return false;
      const key=edge.from+':'+edge.to;if(seen.has(key))return false;seen.add(key);
      const next=E.applyMove(state,edge.from,edge.to);if(!next)return false;
      if(attack&&scope==='checking-attacks'&&!E.isInCheck(next.board,next.turn))return false;
      if(!check(next,edge.next,left-1))return false;longest=Math.max(longest,edge.next.plies);
    }
    return node.plies===longest+1;
  }
  return tree?.plies===result.matePlies&&check(game,tree,result.matePlies);
}
module.exports={verifyMateProof};
