(function(root,factory){'use strict';const E=typeof module==='object'&&module.exports?require('./engine.js'):root.CheckersEngine;const api=factory(E);if(typeof module==='object'&&module.exports)module.exports=api;else root.CheckersAI=api;})(typeof globalThis!=='undefined'?globalThis:this,function(E){
  'use strict';
  const LEVELS=Object.freeze({
    easy:{depth:1,width:8,ms:80,nodes:500},
    medium:{depth:2,width:12,ms:260,nodes:2400},
    hard:{depth:3,width:16,ms:750,nodes:6000},
    master:{depth:4,width:20,ms:1200,nodes:12000}
  }),WIN=100000;
  function assignment(board,side){
    const pieces=board.flatMap((v,i)=>v===side?[i]:[]),targets=E.goal(side),n=pieces.length;if(n!==10)return WIN;
    const u=new Array(n+1).fill(0),v=u.slice(),p=u.slice(),way=u.slice();
    for(let i=1;i<=n;i++){p[0]=i;let j0=0;const min=new Array(n+1).fill(Infinity),used=new Array(n+1).fill(false);do{used[j0]=true;const i0=p[j0];let delta=Infinity,j1=0;for(let j=1;j<=n;j++)if(!used[j]){const cost=E.distance(pieces[i0-1],targets[j-1])*10-u[i0]-v[j];if(cost<min[j]){min[j]=cost;way[j]=j0;}if(min[j]<delta){delta=min[j];j1=j;}}for(let j=0;j<=n;j++)if(used[j]){u[p[j]]+=delta;v[j]-=delta;}else min[j]-=delta;j0=j1;}while(p[j0]!==0);do{const j1=way[j0];p[j0]=p[j1];j0=j1;}while(j0!==0);}
    return Math.max(0,-v[0]);
  }
  function evaluate(board,side){const own=assignment(board,side),enemy=assignment(board,E.other(side));const count=s=>E.goal(s).filter(i=>board[i]===s).length;return (enemy-own)*4+(count(side)-count(E.other(side)))*26;}
  function ordered(board,side,width,ruleVersion){
    const goals=E.goal(side),opponent=E.other(side);
    const openGoal=goals.filter(id=>!board[id]);
    const openHome=ruleVersion===E.RULE_VERSION?E.home(side).filter(id=>!board[id]):[];
    const nearest=id=>Math.min(...goals.map(g=>E.distance(id,g)));
    return E.legalMoves(board,side,ruleVersion).map(move=>{
      const fromCamp=E.nodes[move.from].camp,toCamp=E.nodes[move.to].camp;
      let rank=(nearest(move.from)-nearest(move.to))*20+(toCamp===opponent?18:0)
        +(fromCamp===side&&toCamp!==side?12:0)+move.path.length*.05;
      if(openGoal.length===1&&move.to===openGoal[0]&&fromCamp!==opponent){
        if(E.goalResult(E.applyBoard(board,move),side,ruleVersion))rank+=WIN;
      }else if(openHome.length===1&&move.to===openHome[0]&&fromCamp!==side){
        if(E.goalResult(E.applyBoard(board,move),opponent,ruleVersion))rank-=WIN;
      }
      return {move,rank};
    }).sort((a,b)=>b.rank-a.rank||a.move.from-b.move.from||a.move.to-b.move.to).slice(0,width).map(x=>x.move);
  }
  async function search({game,difficulty='medium',cancelled=()=>false,onProgress=()=>{},budgetMs,maxDepth,useCache=true}){
    const config=LEVELS[difficulty]||LEVELS.medium,start=performance.now(),budget=Number.isFinite(budgetMs)?Math.max(0,Math.min(3000,budgetMs)):config.ms,target=maxDepth??config.depth;
    const ruleVersion=game.ruleVersion??E.RULE_VERSION;
    let nodes=0,lastYield=start,completed=0,choice=null,score=0;const STOP=Symbol('stop'),cache=new Map();
    async function checkpoint(){if(cancelled())throw Object.assign(Error('计算已取消'),{name:'AbortError'});const now=performance.now();if(now-start>=budget||nodes>=config.nodes)throw STOP;if(now-lastYield>=6){await new Promise(resolve=>setTimeout(resolve,0));lastYield=performance.now();if(cancelled())throw Object.assign(Error('计算已取消'),{name:'AbortError'});}}
    const root=ordered(game.board,game.turn,config.width,ruleVersion);if(!root.length||game.status!=='playing')return null;choice=root[0];
    async function visit(board,side,depth,alpha,beta,ply){
      nodes++;await checkpoint();
      if(E.goalResult(board,E.other(side),ruleVersion))return -WIN+ply;
      if(ruleVersion===E.RULE_VERSION&&E.goalResult(board,side,ruleVersion))return WIN-ply;
      if(depth===0)return evaluate(board,side);
      const originalAlpha=alpha,originalBeta=beta,key=board.join('')+':'+side+':'+depth+':'+ply;
      if(useCache&&cache.has(key))return cache.get(key);
      const moves=ordered(board,side,config.width,ruleVersion);
      if(!moves.length)return 0;
      let value=-Infinity,exact=true;
      for(const move of moves){
        const result=-await visit(E.applyBoard(board,move),E.other(side),depth-1,-beta,-alpha,ply+1);
        value=Math.max(value,result);alpha=Math.max(alpha,result);
        if(alpha>=beta){exact=false;break;}
      }
      if(useCache&&exact&&value>originalAlpha&&value<originalBeta)cache.set(key,value);
      return value;
    }
    for(let depth=1;depth<=target;depth++){try{let best=-Infinity,bestMove=choice;for(const move of [choice,...root.filter(m=>m!==choice)]){await checkpoint();const value=-await visit(E.applyBoard(game.board,move),E.other(game.turn),depth-1,-WIN*2,-best,1);if(value>best){best=value;bestMove=move;}}choice=bestMove;score=best;completed=depth;onProgress({depth:completed,nodes,elapsedMs:performance.now()-start});if(score>=WIN-100)break;}catch(error){if(error===STOP)break;throw error;}}
    if(cancelled())throw Object.assign(Error('计算已取消'),{name:'AbortError'});
    return{move:choice,score,depth:completed,targetDepth:target,nodes,elapsedMs:Math.round(performance.now()-start),budgetMs:budget,source:'cooperative'};
  }
  return Object.freeze({LEVELS,assignment,evaluate,search});
});
