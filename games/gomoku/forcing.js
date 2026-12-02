/* Bounded AND/OR forcing search; unknown is never cached as a refutation. */
(function(root){
  'use strict';
  function createForcingSearch(a){
    const {board,legal,place,winAt,immediateWinningMoves,checkpoint,pointValue,rule}=a,n=board.length;
    const memo=new Map(),proven=new Map(),threatCache=new Map();let nodes=0,vctNodes=0,cacheHits=0,operationStart=0,nodeLimit=20000;
    const LIMIT=Symbol('forcing-node-limit');
    function clear(){memo.clear();proven.clear();threatCache.clear();}
    function remember(key,result){if(a.cache===false)return result;if(memo.size>=12000)memo.delete(memo.keys().next().value);memo.set(key,result);return result;}
    function visit(vct){
      if(nodes-operationStart>=nodeLimit)throw LIMIT;
      a.visit?.(vct);nodes++;if(vct)vctNodes++;
    }
    async function attacks(p,threes){
      const key=p+'|'+threes+'|'+a.positionKey();
      if(a.cache!==false&&threatCache.has(key)){cacheHits++;const moves=threatCache.get(key);a.onAttacks?.(p,moves);return moves;}
      const moves=await a.threats.generateAttacks(p,{includeThrees:threes});
      a.onAttacks?.(p,moves);
      if(threatCache.size>=4000)threatCache.delete(threatCache.keys().next().value);if(a.cache!==false)threatCache.set(key,moves);return moves;
    }
    const allLegal=p=>a.threats.generateDefenses(p);
    async function findVcf(attacker,left,onRootVisit){
      await checkpoint();if(left<=0)return null;
      const base='VCF|'+attacker+'|'+a.positionKey(),key=base+'|'+left;
      const known=proven.get(base);if(a.cache!==false&&known&&known.depth<=left){cacheHits++;return known;}
      if(a.cache!==false&&memo.has(key)){cacheHits++;return memo.get(key);}
      for(const move of await attacks(attacker,false)){
        await checkpoint();visit(false);onRootVisit?.(move);place(move.r,move.c,attacker);a.changeEmpty(-1);
        let result=null;
        try{
          const root={r:move.r,c:move.c};
          if(winAt(move.r,move.c,attacker))result={move,type:'VCF',depth:1,proof:{move:root}};
          else if(!immediateWinningMoves(3-attacker).length){
            const wins=immediateWinningMoves(attacker);
            if(wins.length>=2)result={move,type:'VCT',depth:1,proof:{move:root,winningPoints:wins}};
            else if(wins.length===1){
              const reply=wins[0];
              if(!legal(reply.r,reply.c,3-attacker))result={move,type:'VCF',depth:1,proof:{move:root,winningPoints:wins}};
              else if(left>1){
                place(reply.r,reply.c,3-attacker);a.changeEmpty(-1);
                try{const child=await findVcf(attacker,left-1);if(child)result={move,type:'VCF',depth:child.depth+1,proof:{move:root,reply:{r:reply.r,c:reply.c},child:child.proof}};}
                finally{place(reply.r,reply.c,0);a.changeEmpty(1);}
              }
            }
          }
        }finally{place(move.r,move.c,0);a.changeEmpty(1);}
        if(result){if(a.cache!==false)proven.set(base,result);return remember(key,result);}
      }
      return remember(key,null);
    }
      async function findVct(attacker,left=2,excludedRoots=null,onRootVisit){
        await checkpoint();
        if(left<=0)return null;
        // Root exclusions enumerate independent attack starts. They must be
        // part of the root cache identity and must NOT restrict descendants.
        const filter=excludedRoots?.size?'|exclude:'+[...excludedRoots].sort((x,y)=>x-y).join(','):'';
        const base='VCT|'+attacker+'|'+a.positionKey()+filter,key=base+'|'+left;
        const known=proven.get(base);
        if(a.cache!==false&&known&&known.depth<=left){cacheHits++;return known;}
        const finish=result=>{
          if(a.cache!==false&&result)proven.set(base,result);
          return remember(key,result);
        };
        if(a.cache!==false&&memo.has(key)){cacheHits++;return memo.get(key);}
        // At the last attack, a three cannot finish a proof. Enumerate every
        // win/four, without paying for continuations that need another ply.
        const attacking=await attacks(attacker,left>1);
        for(const move of attacking){
          if(excludedRoots?.has(move.r*n+move.c))continue;
          await checkpoint();visit(true);onRootVisit?.(move);
          // The deadline is primary; this also caps certificate size/recursion.

          place(move.r,move.c,attacker);a.changeEmpty(-1);
          try{
            const root={r:move.r,c:move.c};
            if(winAt(move.r,move.c,attacker))return finish({move,type:'VCT',depth:1,proof:{move:root}});
            if(immediateWinningMoves(3-attacker).length)continue;
            const wins=immediateWinningMoves(attacker);
            if(wins.length>=2)return finish({move,type:'VCT',depth:1,proof:{move:root,winningPoints:wins}});
            if(wins.length===1){
              const reply=wins[0];
              if(!legal(reply.r,reply.c,3-attacker))return finish({move,type:'VCT',depth:1,proof:{move:root,winningPoints:wins}});
              if(left<=1)continue;
              place(reply.r,reply.c,3-attacker);a.changeEmpty(-1);
              try{
                const child=await findVct(attacker,left-1);
                if(child)return finish({move,type:'VCT',depth:child.depth+1,proof:{move:root,reply:{r:reply.r,c:reply.c},child:child.proof}});
              }finally{place(reply.r,reply.c,0);a.changeEmpty(1);}
              continue;
            }
            if(left<=1)continue;
            const replies=await allLegal(3-attacker);
            if(!replies.length){
              if(rule==='renju'&&3-attacker===1&&a.empty()){
                const child=await findVct(attacker,left-1);
                if(child)return finish({move,type:'VCT',depth:child.depth+1,proof:{move:root,pass:child.proof}});
              }
              continue;
            }
            // Try strong counterattacks/blocks first, but prove against EVERY
            // legal defender placement before returning an AND/OR certificate.
            replies.sort((a,b)=>pointValue(b.r,b.c,3-attacker)-pointValue(a.r,a.c,3-attacker)||a.r-b.r||a.c-b.c);
            const branches=[];let all=true,depth=1;
            for(const reply of replies){
              await checkpoint();visit(true);

              place(reply.r,reply.c,3-attacker);a.changeEmpty(-1);
              try{
                if(winAt(reply.r,reply.c,3-attacker)){all=false;break;}
                if(immediateWinningMoves(attacker).length)continue;
                const child=await findVct(attacker,left-1);
                if(!child){all=false;break;}
                branches.push({reply:{r:reply.r,c:reply.c},child:child.proof});depth=Math.max(depth,child.depth+1);
              }finally{place(reply.r,reply.c,0);a.changeEmpty(1);}
            }
            if(all){const result={move,type:'VCT',depth,proof:{move:root,replies:branches}};return finish(result);}
          }finally{place(move.r,move.c,0);a.changeEmpty(1);}
        }
        // Failure means only "not found in this bounded attack set".
        remember(key,null);return null;
      }
      async function replayThreat(node,attacker,depth=0){
        await checkpoint();a.visit?.(false);nodes++;
        if(!node||depth>=64||!node.move||!legal(node.move.r,node.move.c,attacker))return false;
        const move=node.move;place(move.r,move.c,attacker);a.changeEmpty(-1);
        try{
          if(winAt(move.r,move.c,attacker))return true;
          if(immediateWinningMoves(3-attacker).length)return false;
          const wins=immediateWinningMoves(attacker);
          if(wins.length>=2)return true;
          const branches=new Map((node.replies||[]).map(edge=>[edge.reply.r*n+edge.reply.c,edge.child]));
          const replies=wins.length===1?(legal(wins[0].r,wins[0].c,3-attacker)?wins:[]):await allLegal(3-attacker);
          if(!replies.length)return wins.length>0||rule==='renju'&&3-attacker===1&&a.empty()&&await replayThreat(node.pass,attacker,depth+1);
          for(const reply of replies){
            await checkpoint();place(reply.r,reply.c,3-attacker);a.changeEmpty(-1);
            try{
              if(winAt(reply.r,reply.c,3-attacker))return false;
              if(immediateWinningMoves(attacker).length)continue;
              const child=branches.get(reply.r*n+reply.c)||(node.reply&&reply.r===node.reply.r&&reply.c===node.reply.c?node.child:null);
              if(!await replayThreat(child,attacker,depth+1))return false;
            }finally{place(reply.r,reply.c,0);a.changeEmpty(1);}
          }
          return true;
        }finally{place(move.r,move.c,0);a.changeEmpty(1);}
      }

    async function run(search,options={}){
      operationStart=nodes;nodeLimit=options.maxNodes??20000;let completedDepth=0;
      if(!Number.isInteger(nodeLimit)||nodeLimit<1||nodeLimit>1000000||options.maxDepth!==undefined&&(!Number.isInteger(options.maxDepth)||options.maxDepth<1||options.maxDepth>32))return {status:'unknown',reason:'invalid-limits',depth:0,completedDepth:0,nodes:0,cacheHits};
      try{
        const result=await search(depth=>{completedDepth=depth;});
        return {...(result||{}),status:result?'proved':'refuted',depth:result?.depth||completedDepth,completedDepth,nodes:nodes-operationStart,cacheHits,reason:result?'complete-defense':'bounded-threat-model'};
      }catch(error){
        if(error!==LIMIT&&!a.isLimit?.(error))throw error;
        return {status:'unknown',reason:error===LIMIT?'nodes':a.limitReason(error),depth:completedDepth,completedDepth,nodes:nodes-operationStart,cacheHits};
      }
    }
    const proveVct=(attacker,options={})=>{
      const roots=options.excludeRoots;
      if(roots!==undefined&&(!Array.isArray(roots)||roots.length>n*n||roots.some(m=>!m||!Number.isInteger(m.r)||!Number.isInteger(m.c)||m.r<0||m.r>=n||m.c<0||m.c>=n)))return Promise.resolve({status:'unknown',reason:'invalid-root-filter',depth:0,completedDepth:0,nodes:0,cacheHits});
      const excluded=roots?.length?new Set(roots.map(m=>m.r*n+m.c)):null;
      return run(async done=>{
      const max=options.maxDepth??3;
      // Completed subtrees survive the next iteration. Interrupted nodes are
      // never remembered, and every quiet defense is still required.
      for(let depth=Math.min(2,max);depth<=max;depth++){
        a.onIteration?.({model:'VCT',attacker,attackDepth:depth});
        const result=await findVct(attacker,depth,excluded,options.onRootVisit);
        done(depth);
        if(result)return result;
      }
      return null;
      },options);
    };
    const deepenVcf=(attacker,options={})=>run(async done=>{
      const max=Math.max(1,Math.min(32,options.maxDepth??16));
      for(let depth=Math.min(2,max);;depth=Math.min(max,depth+2)){
        a.onIteration?.({model:'VCF',attacker,attackDepth:depth});
        const result=await findVcf(attacker,depth,options.onRootVisit);done(depth);if(result)return result;if(depth===max)return null;
      }
    },options);
    return {deepenVcf,proveVct,replayThreat,clear,metrics:()=>({nodes,vctNodes,cacheHits,entries:memo.size})};
  }
  const api={createForcingSearch};if(typeof module==='object'&&module.exports)module.exports=api;else root.GomokuForcing=api;
})(globalThis);
