/* Complete-defense certificate checker, independent of search heuristics. */
(function(root){
  'use strict';
  const E=typeof module==='object'&&module.exports?require('./engine.js'):root.GomokuEngine;
  const DIRS=[[1,0],[0,1],[1,1],[1,-1]];
  function* inspect(grid,attacker,proof,options={}){
    let nodes=0,depthSeen=0,work=0;
    const result=(status,reason)=>({status,reason,nodes,depth:depthSeen});
    if(!options||typeof options!=='object'||!Array.isArray(grid)||![9,13,15,19].includes(grid.length)||![1,2].includes(attacker)||!proof)return result('refuted','invalid-input');
    const n=grid.length,rule=options.rule??'freestyle';
    if(!Array.from(grid).every(row=>Array.isArray(row)&&row.length===n&&Array.from(row).every(p=>[0,1,2].includes(p)))||!['freestyle','renju'].includes(rule))return result('refuted','invalid-input');
    const maxNodes=options.maxNodes??10000,maxDepth=options.maxDepth??32;
    if(!Number.isInteger(maxNodes)||maxNodes<1||maxNodes>1000000||!Number.isInteger(maxDepth)||maxDepth<1||maxDepth>64)return result('unknown','invalid-limits');
    const board=grid.map(row=>row.slice()),now=options.now||(()=>performance.now());
    const inside=(r,c)=>Number.isInteger(r)&&Number.isInteger(c)&&r>=0&&r<n&&c>=0&&c<n;
    const legal=(r,c,p)=>inside(r,c)&&!board[r][c]&&(rule!=='renju'||p!==1||E.analyzeMove(board,r,c,p,rule).legal);
    function won(r,c,p){
      const exactFive=rule==='renju'&&p===1;
      for(const [dr,dc] of DIRS){
        let count=1;
        for(let y=r+dr,x=c+dc;board[y]?.[x]===p;y+=dr,x+=dc)count++;
        for(let y=r-dr,x=c-dc;board[y]?.[x]===p;y-=dr,x-=dc)count++;
        if(exactFive?count===5:count>=5)return true;
      }
      return false;
    }
    function* tick(){
      if(options.cancelled?.())throw 'cancelled';
      if(Number.isFinite(options.deadline)&&now()>=options.deadline)throw 'deadline';
      if((++work&15)===0)yield;
    }
    function* available(p){const out=[];for(let r=0;r<n;r++)for(let c=0;c<n;c++){yield* tick();if(legal(r,c,p))out.push({r,c});}return out;}
    const localPoints=new Array(n*n);
    function pointsThrough(index){
      if(localPoints[index])return localPoints[index];
      const points=[],r=Math.floor(index/n),c=index%n;
      for(const [dr,dc] of DIRS)for(let offset=-4;offset<=4;offset++){
        if(!offset)continue;
        const y=r+offset*dr,x=c+offset*dc;
        if(inside(y,x))points.push(y*n+x);
      }
      localPoints[index]=points;
      return points;
    }
    function* winning(p,last){
      if(last===null)return [];
      const points=last===undefined?null:pointsThrough(last),out=[];
      for(let i=0,count=points?.length??n*n;i<count;i++){
        const index=points?points[i]:i,r=Math.floor(index/n),c=index%n;
        if(board[r][c])continue;
        yield* tick();
        // A Renju black exact five is legal even on another forbidden pattern.
        if(won(r,c,p))out.push({r,c});
      }
      return out;
    }
    function* check(node,depth,lastReply){
      yield* tick();depthSeen=Math.max(depthSeen,depth);
      if(depth>maxDepth)throw 'depth';
      if(++nodes>maxNodes)throw 'nodes';
      if(!node?.move||!legal(node.move.r,node.move.c,attacker))return false;
      const {r,c}=node.move;board[r][c]=attacker;
      try{
        if(won(r,c,attacker))return true;
        // The parent rejected defender wins before their reply and recursed
        // only when no attacker win survived. A new winning line must use the
        // latest stone of its color. At the root both colors need a full scan.
        if((yield* winning(3-attacker,lastReply)).length)return false;
        const threats=yield* winning(attacker,depth===1?undefined:r*n+c);
        if(threats.length>=2)return true;
        const responses=threats.length===1?(legal(threats[0].r,threats[0].c,3-attacker)?threats:[]):yield* available(3-attacker);
        const branches=new Map(),allowed=new Set(responses.map(m=>m.r*n+m.c));
        if(node.replies!==undefined){
          if(!Array.isArray(node.replies)||node.replies.length>n*n)return false;
          for(const edge of node.replies){
            const reply=edge?.reply;
            if(!reply||!inside(reply.r,reply.c)||!allowed.has(reply.r*n+reply.c)||branches.has(reply.r*n+reply.c))return false;
            branches.set(reply.r*n+reply.c,edge.child);
          }
        }
        if(!responses.length)return threats.length>0||rule==='renju'&&3-attacker===1&&board.some(row=>row.includes(0))&&(yield* check(node.pass,depth+1,null));
        for(const reply of responses){
          yield* tick();if(++nodes>maxNodes)throw 'nodes';
          board[reply.r][reply.c]=3-attacker;
          try{
            if(won(reply.r,reply.c,3-attacker))return false;
            // An enemy placement cannot CREATE a five for the attacker; it
            // only removes a previously winning empty point by occupying it.
            // This preserves complete defense verification without repeating
            // the same full-board win scan for every irrelevant quiet reply.
            if(threats.some(m=>(m.r!==reply.r||m.c!==reply.c)&&legal(m.r,m.c,attacker)))continue;
            const child=branches.get(reply.r*n+reply.c)||(node.reply&&reply.r===node.reply.r&&reply.c===node.reply.c?node.child:null);
            if(!(yield* check(child,depth+1,reply.r*n+reply.c)))return false;
          }finally{board[reply.r][reply.c]=0;}
        }return true;
      }finally{board[r][c]=0;}
    }
    try{
      yield* tick();
      for(let r=0;r<n;r++)for(let c=0;c<n;c++){yield* tick();if(board[r][c]&&won(r,c,board[r][c]))return result('refuted','terminal-board');}
      return (yield* check(proof,1))?result('proved','complete-defense'):result('refuted','invalid-certificate');
    }catch(reason){if(!['cancelled','deadline','depth','nodes'].includes(reason))throw reason;return result('unknown',reason);}
  }
  function inspectForcedLine(...args){const run=inspect(...args);let step;do{step=run.next();}while(!step.done);return step.value;}
  async function inspectForcedLineAsync(grid,attacker,proof,options={}){
    const run=inspect(grid,attacker,proof,options);
    try{let step;while(!(step=run.next()).done)await options.checkpoint?.();return step.value;}
    finally{run.return();}
  }
  const api={inspectForcedLine,inspectForcedLineAsync,verifyForcedLine:(...args)=>inspectForcedLine(...args).status==='proved'};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.GomokuProof=api;
})(globalThis);
