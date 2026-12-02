/* Geometric threats: full legal board coverage, no evaluator or width cutoff. */
(function(root){
  'use strict';
  const DIRS=[[1,0],[0,1],[1,1],[1,-1]];
  function createThreatGenerator(a){
    const {board,legal,place,winAt}=a,n=board.length,inside=(r,c)=>r>=0&&r<n&&c>=0&&c<n;
    const key=m=>m.r*n+m.c;
    function classifyMove(move,p,{includeThrees=true}={}){
      const {r,c}=move;if(!legal(r,c,p))return null;
      const types=[],points=new Map(),threes=[];let openFour=false;
      // Cheap geometry is still evaluated at EVERY empty point. It is an exact
      // necessary condition, not a score threshold or neighborhood candidate list.
      const fours=[],builders=[];
      for(let d=0;d<4;d++){
        const [dr,dc]=DIRS[d],value=i=>i===0?p:inside(r+i*dr,c+i*dc)?board[r+i*dr][c+i*dc]:3;
        let count=1;for(const sign of [-1,1])for(let i=sign;value(i)===p;i+=sign)count++;
        if(count>=5)types.push('WIN');
        for(let offset=-4;offset<=0;offset++){
          let own=0,hole=0;
          for(let i=offset;i<offset+5;i++){const q=value(i);if(q===p)own++;else if(q===0)hole=i;else{own=-5;break;}}
          if(own===4)fours.push({d,r:r+hole*dr,c:c+hole*dc});
        }
        if(includeThrees)for(let offset=-4;offset<=-1;offset++){
          if(value(offset)!==0||value(offset+5)!==0)continue;
          let own=0,hole=0;
          for(let i=offset+1;i<offset+5;i++){const q=value(i);if(q===p)own++;else if(q===0)hole=i;else{own=-4;break;}}
          if(own===3)builders.push({d,hole:{r:r+hole*dr,c:c+hole*dc},ends:[offset,offset+5].map(i=>({r:r+i*dr,c:c+i*dc})),broken:hole!==offset+1&&hole!==offset+4});
        }
      }
      if(!types.length&&!fours.length&&!builders.length)return {r,c,move:{r,c},types:[],winningPoints:[],threes:[]};
      place(r,c,p);
      try{
        if(types.length&&winAt(r,c,p))return {r,c,move:{r,c},types:['WIN'],winningPoints:[],threes:[]};
        types.length=0;
        const byDirection=new Map();
        for(const point of fours)if(legal(point.r,point.c,p)){
          place(point.r,point.c,p);let wins;
          try{wins=winAt(point.r,point.c,p);}finally{place(point.r,point.c,0);}
          if(wins){points.set(key(point),{r:point.r,c:point.c});if(!byDirection.has(point.d))byDirection.set(point.d,new Set());byDirection.get(point.d).add(key(point));}
        }
        openFour=DIRS.some(([dr,dc],d)=>{
          if((byDirection.get(d)?.size||0)<2)return false;
          let count=1;for(const sign of [-1,1])for(let y=r+dr*sign,x=c+dc*sign;inside(y,x)&&board[y][x]===p;y+=dr*sign,x+=dc*sign)count++;
          return count===4;
        });
        const seen=new Set();
        for(const b of builders){
          if(seen.has(b.d)||!legal(b.hole.r,b.hole.c,p))continue;
          place(b.hole.r,b.hole.c,p);
          try{
            if(!b.ends.every(end=>legal(end.r,end.c,p)))continue;
            let valid=true;for(const end of b.ends){place(end.r,end.c,p);try{valid=valid&&winAt(end.r,end.c,p);}finally{place(end.r,end.c,0);}}
            if(valid){seen.add(b.d);threes.push({direction:b.d,move:b.hole,broken:b.broken});}
          }finally{place(b.hole.r,b.hole.c,0);}
        }
      }finally{place(r,c,0);}
      if(points.size)types.push('FOUR');
      if(points.size>=2)types.push('DOUBLE_WIN');
      if(openFour)types.push('OPEN_FOUR');
      if(threes.some(t=>!t.broken))types.push('OPEN_THREE');
      if(threes.some(t=>t.broken))types.push('BROKEN_THREE');
      if(threes.length>=2)types.push('DOUBLE_THREE');
      if(points.size&&threes.length)types.push('FOUR_THREE');
      return {r,c,move:{r,c},types,winningPoints:[...points.values()],threes};
    }
    async function generateAttacks(p,options={}){
      const result=[];let scanned=0;await a.checkpoint();
      for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(!board[r][c]){
        if((++scanned&15)===0)await a.checkpoint();
        // The caller can rule out geometrically impossible points using its
        // incremental windows. Legality and threat classification stay here.
        if(a.mayAttack&&!a.mayAttack(r,c,p,options.includeThrees!==false))continue;
        const threat=classifyMove({r,c},p,options);
        if(threat?.types.length)result.push(threat);
      }
      // Scores are allowed only AFTER the complete geometric set is formed.
      const rank=t=>t.types.includes('WIN')?6:t.types.includes('DOUBLE_WIN')?5:t.types.includes('FOUR_THREE')?4:t.types.includes('DOUBLE_THREE')?3:t.types.includes('FOUR')?2:1;
      return result.sort((x,y)=>rank(y)-rank(x)||(a.rank?.(y,p)||0)-(a.rank?.(x,p)||0)||x.r-y.r||x.c-y.c);
    }
    async function generateDefenses(p){const out=[];for(let r=0;r<n;r++)for(let c=0;c<n;c++){if(((r*n+c)&15)===0)await a.checkpoint();if(legal(r,c,p))out.push({r,c});}return out;}
    return {classifyMove,generateAttacks,generateDefenses};
  }
  const api={createThreatGenerator};if(typeof module==='object'&&module.exports)module.exports=api;else root.GomokuThreats=api;
})(globalThis);
