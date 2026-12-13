'use strict';
// Offline measurement only. No production AI, threats, forcing or proof imports.
// Depth counts attacking placements, with a terminal double winning point
// counted as one attack (the same convention as forcing certificates).
const E=require('../engine.js');
const DIRS=[[1,0],[0,1],[1,1],[1,-1]];

function solveDepth(grid,attacker,{rule='freestyle',model='vcf',maxDepth=8,maxNodes=200000,timeMs=5000}={}){
  if(!['vcf','all'].includes(model)||!Number.isInteger(maxDepth)||maxDepth<1||maxDepth>16||!Number.isFinite(maxNodes)||maxNodes<1||!Number.isFinite(timeMs)||timeMs<0)throw Error('Invalid oracle limits');
  const board=grid.map(row=>row.slice()),n=board.length,enemy=3-attacker;
  const deadline=performance.now()+timeMs,memo=new Map();
  let nodes=0,completedDepth=0;
  const inside=(r,c)=>r>=0&&r<n&&c>=0&&c<n;
  const legal=(r,c,p)=>inside(r,c)&&!board[r][c]&&(rule!=='renju'||p!==1||E.isLegalMove(board,r,c,p,rule));
  function tick(){if(++nodes>maxNodes)throw 'nodes';if(performance.now()>=deadline)throw 'deadline';}
  function won(r,c,p){
    return DIRS.some(([dr,dc])=>{
      let count=1;
      for(const sign of [-1,1])for(let y=r+dr*sign,x=c+dc*sign;inside(y,x)&&board[y][x]===p;y+=dr*sign,x+=dc*sign)count++;
      return rule==='renju'&&p===1?count===5:count>=5;
    });
  }
  function moves(p){
    const out=[];
    for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(legal(r,c,p))out.push({r,c});
    return out;
  }
  function wins(p){
    const out=[];
    for(const move of moves(p)){
      tick();board[move.r][move.c]=p;
      try{if(won(move.r,move.c,p))out.push(move);}finally{board[move.r][move.c]=0;}
    }
    return out;
  }
  function replyOrder(move){
    // Counter-fours first, without omitting any legal reply. Independent
    // straight-run counting, unrelated to the engine's point evaluation.
    return Math.max(...DIRS.map(([dr,dc])=>{
      let count=1;
      for(const sign of [-1,1])for(let r=move.r+dr*sign,c=move.c+dc*sign;inside(r,c)&&board[r][c]===enemy;r+=dr*sign,c+=dc*sign)count++;
      return count;
    }));
  }
  function attacks(quiet){
    if(quiet)return moves(attacker);
    // Independent five-window necessary condition. Scan the whole board,
    // without candidate ranking, neighborhood pruning or incremental caches.
    const points=new Map();
    for(const [dr,dc]of DIRS)for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(inside(r+4*dr,c+4*dc)){
      tick();let own=0,blocked=false;const holes=[];
      for(let i=0;i<5;i++){
        const y=r+i*dr,x=c+i*dc,p=board[y][x];
        if(p===attacker)own++;else if(p)blocked=true;else holes.push({r:y,c:x});
      }
      if(!blocked&&own>=3)for(const point of holes)if(legal(point.r,point.c,attacker))points.set(point.r*n+point.c,point);
    }
    return [...points.values()];
  }
  function visit(left){
    tick();if(!left)return null;
    const key=left+'|'+board.map(row=>row.join('')).join('');
    if(memo.has(key))return memo.get(key);
    let mandatory=null;
    if(model==='all'){
      const own=wins(attacker);
      if(own.length){const proof={move:own[0]};memo.set(key,proof);return proof;}
      const counters=wins(enemy);
      // Exact rule deductions, not candidate pruning. With no immediate win,
      // two distinct enemy fives cannot both be blocked by one placement.
      if(counters.length>1){memo.set(key,null);return null;}
      if(counters.length===1)mandatory=counters.filter(m=>legal(m.r,m.c,attacker));
    }
    // At the final attack a quiet move cannot finish a certificate. The
    // geometric four condition is necessary even in the all-move model.
    for(const move of mandatory??attacks(model==='all'&&left>1)){
      tick();board[move.r][move.c]=attacker;let proof=null;
      try{
        if(won(move.r,move.c,attacker))proof={move};
        else if(!wins(enemy).length){
          const threats=wins(attacker);
          if(threats.length>=2||threats.length===1&&!legal(threats[0].r,threats[0].c,enemy))proof={move,winningPoints:threats};
          else if(left>1&&(model==='all'||threats.length===1)){
            const replies=threats.length===1?threats:moves(enemy).map(move=>({...move,order:replyOrder(move)})).sort((a,b)=>b.order-a.order),branches=[];
            let all=replies.length>0,pass;
            if(!replies.length&&rule==='renju'&&enemy===1&&board.some(row=>row.includes(0))){pass=visit(left-1);all=!!pass;}
            for(const reply of replies){
              tick();board[reply.r][reply.c]=enemy;
              try{
                if(won(reply.r,reply.c,enemy)){all=false;break;}
                const child=visit(left-1);
                if(!child){all=false;break;}
                branches.push({reply,child});
              }finally{board[reply.r][reply.c]=0;}
            }
            if(all)proof={move,...(pass?{pass}:threats.length===1?branches[0]:{replies:branches})};
          }
        }
      }finally{board[move.r][move.c]=0;}
      if(proof){memo.set(key,proof);return proof;}
    }
    memo.set(key,null);return null;
  }
  try{
    for(let depth=1;depth<=maxDepth;depth++){
      const proof=visit(depth);completedDepth=depth;
      if(proof)return {status:'proved',model,minAttackDepth:depth,shorterAlternative:false,completedDepth,nodes,proof};
    }
    return {status:'refuted',model,minAttackDepth:null,completedDepth,nodes,reason:'bounded-model'};
  }catch(reason){
    if(!['nodes','deadline'].includes(reason))throw reason;
    return {status:'unknown',model,minAttackDepth:null,completedDepth,nodes,reason};
  }
}
module.exports={solveDepth};
