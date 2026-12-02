/* Bounded root tactics. A local certificate is an extension, never a game win. */
(function(root,factory){
  'use strict';
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./engine.js'),require('./evaluation.js'),require('./local-solver.js'));
  else root.GoStrategy=factory(root.GoEngine,root.GoEvaluation,root.GoLocalSolver);
})(typeof globalThis!=='undefined'?globalThis:this,function(E,V,Local){
  'use strict';
  const now=()=>typeof performance!=='undefined'?performance.now():Date.now();
  const distance=(a,b,n)=>Math.abs(Math.floor(a/n)-Math.floor(b/n))+Math.abs(a%n-b%n);
  function positionKey(game,rootHistoryCount){return game.turn+':'+game.passes+':'+game.board.join('')+':'+game.positions.slice(rootHistoryCount).join('|');}
  function objectives(game,ladderMaxPlies=0,shortForcing=false){
    const a=V.analyze(game.board,game.size),groups=a.groups.filter(g=>g.liberties.length<=2).sort((a,b)=>a.liberties.length-b.liberties.length||b.stones.length-a.stones.length).slice(0,16),out=[];
    function add(goal,firsts,priority,forcing=false){
      const roots=[...new Set(firsts)].filter(i=>!game.board[i]&&E.play(game,i).ok);
      if(!roots.length)return;
      out.push({goal:{...goal,color:game.turn,...(forcing?{}:{minPlies:3})},rootMoves:roots,priority,...(forcing?{kind:'short-forcing',maxPlies:3}:{})});
    }
    const enemies=groups.filter(g=>g.color!==game.turn);
    for(let i=0;i<enemies.length;i++)for(let j=i+1;j<enemies.length;j++){
      const common=enemies[i].liberties.filter(p=>enemies[j].liberties.includes(p));
      if(common.length)add({type:'capture',targets:[...enemies[i].stones,...enemies[j].stones],mode:'any',minNetGain:1},common,12+enemies[i].stones.length+enemies[j].stones.length,shortForcing);
    }
    for(const g of groups){
      if(g.color!==game.turn){
        add({type:'capture',targets:g.stones,minNetGain:1},g.liberties,4+g.stones.length*2+(g.liberties.length===1?3:0));
        // A real one-ply capture is terminal; do not require two artificial
        // continuation plies just to match the ordinary local-goal horizon.
        if(shortForcing&&g.liberties.length===1)add({type:'capture',targets:g.stones,minNetGain:1},g.liberties,4+g.stones.length*2+(g.liberties.length===1?3:0),true);
      }else{
        const firsts=g.liberties.slice();
        for(const enemy of enemies)if(enemy.liberties.length===1&&enemy.stones.some(i=>E.neighbors(i,game.size).some(n=>g.stones.includes(n))))firsts.push(enemy.liberties[0]);
        add({type:'escape',targets:g.stones,liberties:3},firsts,6+g.stones.length*2+(g.liberties.length===1?4:0));
      }
    }
    const ladderDepth=Number.isInteger(ladderMaxPlies)&&ladderMaxPlies>=5?Math.min(9,ladderMaxPlies|1):0;
    if(ladderDepth)for(const g of enemies)if(g.liberties.length===2){
      const roots=g.liberties.filter(i=>E.play(game,i).ok);
      if(roots.length)out.push({kind:'ladder',maxPlies:ladderDepth,goal:{type:'capture',targets:g.stones,minNetGain:1,color:game.turn},rootMoves:roots,priority:5+g.stones.length*2});
    }
    const rank=(a,b)=>b.priority-a.priority||a.rootMoves[0]-b.rootMoves[0];
    const ordinary=out.filter(item=>!item.kind).sort(rank).slice(0,8),short=out.filter(item=>item.kind==='short-forcing').sort(rank).slice(0,2),extended=out.filter(item=>item.kind==='ladder').sort(rank).slice(0,4);
    return ordinary.concat(short,extended).map(item=>{
      const points=[],radius=item.kind==='ladder'?(item.maxPlies+1)/2:2,cap=item.kind==='ladder'?40:24;
      for(let i=0;i<game.board.length;i++)if(!game.board[i]){const d=Math.min(...item.goal.targets.map(t=>distance(i,t,game.size)));if(d<=radius||item.rootMoves.includes(i))points.push({i,d});}
      points.sort((x,y)=>Number(item.rootMoves.includes(y.i))-Number(item.rootMoves.includes(x.i))||x.d-y.d||x.i-y.i);
      return{...item,region:points.slice(0,cap).map(p=>p.i)};
    });
  }
  async function planRoot(game,options={}){
    const ladderDepth=Number.isInteger(options.ladderMaxPlies)&&options.ladderMaxPlies>=5?Math.min(9,options.ladderMaxPlies|1):0;
    const started=now(),limit=Math.max(0,Math.min(ladderDepth?5000:2500,Number.isFinite(options.budgetMs)?options.budgetMs:500));
    const deadline=Math.min(started+limit,Number.isFinite(options.deadline)?options.deadline:Infinity);
    const maxNodes=Math.max(1,Math.min(ladderDepth?50000:6000,options.maxNodes||(ladderDepth?30000:2400))),rootHistoryCount=game.positions.length;
    const records=[],extensions=new Map(),continuations=new Map();let nodes=0,lastYield=started;
    function cancelled(){if(options.signal?.aborted){const error=new Error('根节点战术分析已取消');error.name='AbortError';throw error;}}
    async function checkpoint(){
      cancelled();
      if(options.checkpoint){if(!await options.checkpoint())return false;}
      else if(now()-lastYield>=5){await new Promise(resolve=>setTimeout(resolve,0));lastYield=now();cancelled();}
      return now()<deadline&&nodes<maxNodes;
    }
    cancelled();
    const shortForcing=options.shortForcing===true,all=objectives(game,ladderDepth,shortForcing),selected=all.filter(item=>!item.kind).slice(0,options.maxGoals||2).concat(shortForcing?all.filter(item=>item.kind==='short-forcing').slice(0,options.shortGoals||1):[],all.filter(item=>item.kind==='ladder').slice(0,options.ladderGoals||1));
    for(let itemIndex=0;itemIndex<selected.length;itemIndex++){
      const item=selected[itemIndex];
      if(!await checkpoint())break;
      const goalStarted=now(),goalDeadline=item.kind==='ladder'?deadline:Math.min(deadline,goalStarted+(deadline-goalStarted)/(selected.length-itemIndex));
      const forcing=item.kind==='ladder'||item.kind==='short-forcing';
      const baseScope={goal:item.goal,region:item.region,defenseScope:'full',maxPlies:forcing?item.maxPlies:options.maxPlies||3,...(forcing?{attackPolicy:'target-liberties-atari-v1'}:{})};
      const nodeCap=item.kind==='ladder'?options.ladderNodeLimit||30000:item.kind==='short-forcing'?6000:1600;
      // Opt-in root enumeration does not make a short capture invalid. It keeps
      // looking at sibling roots for the longer proof needed by material DEV.
      // Stable search still delegates the original root set in one solver call.
      const rootSets=item.kind==='ladder'&&options.enumerateLadderRoots===true?item.rootMoves.map(move=>[move]):[item.rootMoves];
      for(let rootIndex=0;rootIndex<rootSets.length;rootIndex++){
        if(!await checkpoint())break;
        const rootStarted=now(),remainingRoots=rootSets.length-rootIndex;
        const rootDeadline=goalStarted+(goalDeadline-goalStarted)*(rootIndex+1)/rootSets.length;
        const solveDeadline=rootStarted+(rootDeadline-rootStarted)*.7;
        const scope={...baseScope,rootMoves:rootSets[rootIndex]};
        const solved=await Local.solve(game,{...scope,budgetMs:Math.max(0,solveDeadline-now()),deadline:solveDeadline,maxNodes:Math.max(1,Math.min(nodeCap,maxNodes-nodes)),signal:options.signal,checkpoint});
        nodes+=solved.nodes;
        const record={kind:item.kind||'local',goal:item.goal,status:solved.status,verified:false,reason:solved.reason,scope:solved.scope,move:solved.move,line:solved.line,solveNodes:solved.nodes,verifyNodes:0,solveMs:solved.elapsedMs,verifyMs:0};
        records.push(record);
        if(solved.status!=='win'||!solved.proof||!await checkpoint())continue;
        let frontier=Infinity,leaves=0,verificationStats,minNetCaptureDelta=Infinity,maxOwnCaptured=0;
        const verified=await Local.verify(game,item.goal,solved.proof,{...scope,budgetMs:Math.max(0,rootDeadline-now()),deadline:rootDeadline,maxNodes:Math.max(1,maxNodes-nodes),signal:options.signal,checkpoint,
          onLeaf(position,verdict){if(verdict==='win'){frontier=Math.min(frontier,V.evaluate(position,game.turn,{global:options.global!==false}));const own=position.captures[game.turn]-game.captures[game.turn],loss=position.captures[3-game.turn]-game.captures[3-game.turn];minNetCaptureDelta=Math.min(minNetCaptureDelta,own-loss);maxOwnCaptured=Math.max(maxOwnCaptured,loss);leaves++;}},
          onStats(stats){verificationStats=stats;}
        });
        record.verifyNodes=verificationStats?.nodes||0;record.verifyMs=verificationStats?.elapsedMs||0;nodes+=record.verifyNodes;
        if(!verified||!leaves||!Number.isFinite(frontier)||now()>=goalDeadline){record.reason=verified?'verification-budget':'verification-incomplete';continue;}
        let minDepth=Infinity,maxDepth=0;
        function depthRange(node,depth){if(node.type==='goal'){minDepth=Math.min(minDepth,depth);maxDepth=Math.max(maxDepth,depth);}for(const edge of node.children||[])depthRange(edge.node,depth+1);}
        depthRange(solved.proof.tree,0);
        record.verified=true;record.reason='verified-local-goal';record.frontierScore=frontier;record.minNetCaptureDelta=minNetCaptureDelta;record.maxOwnCaptured=maxOwnCaptured;record.plies=minDepth;record.maxPlies=maxDepth;record.elapsedMs=Math.round(now()-rootStarted);
        const existing=extensions.get(solved.move);
        if(!existing||frontier>existing.value)extensions.set(solved.move,{value:frontier,plies:minDepth,record,certificate:solved.proof});
        // Reinsert certified continuations if a normal width limit omitted them.
        async function walk(position,node){
          if(!await checkpoint())return;
          if(position.turn===game.turn&&node.type==='or'&&node.children?.length===1)continuations.set(positionKey(position,rootHistoryCount),node.children[0].move);
          for(const edge of node.children||[]){const next=edge.move===null?E.pass(position):E.play(position,edge.move);if(next.ok)await walk(next.game,edge.node);}
        }
        await walk(game,solved.proof.tree);
      }
    }
    cancelled();return{records,extensions,continuations,nodes,elapsedMs:Math.round(now()-started),rootHistoryCount};
  }
  async function assessPriority(game,moves,offers,options={}){
    if(options.signal?.aborted){const e=new Error('全盘候选比较已取消');e.name='AbortError';throw e;}
    const before=V.analyze(game.board,game.size),eligible=[];let evaluated=0;
    for(const offer of offers){
      if(!offer.verified||!Number.isInteger(offer.move))continue;
      const net=offer.minNetCaptureDelta,loss=offer.maxOwnCaptured;
      let materialAtRisk=0;
      if(offer.goal?.type==='escape'&&loss===0){const targets=new Set(offer.goal.targets);for(const g of before.groups)if(g.color===game.turn&&g.liberties.length===1&&g.stones.some(i=>targets.has(i)))materialAtRisk+=g.stones.length;}
      if(!(net>=1)&&!materialAtRisk)continue;
      // A policy allowance for uncertainty, not a guaranteed area margin.
      const allowance=2*(net>=1?net:materialAtRisk);
      eligible.push({...offer,allowance,materialAtRisk});
    }
    const finish=(value)=>({...value,evaluated,scope:options.scope||'generated-global-candidates'});
    if(!eligible.length)return finish({selected:false,reason:'no-verified-material-policy'});
    const values=new Map();
    for(const move of [...new Set([...moves.map(m=>m.move),...eligible.map(o=>o.move)])]){
      if(options.signal?.aborted){const e=new Error('全盘候选比较已取消');e.name='AbortError';throw e;}
      if(Number.isFinite(options.deadline)&&now()>=options.deadline||evaluated>=(options.maxEvaluations||10000)||options.checkpoint&&!await options.checkpoint())return finish({selected:false,reason:'comparison-incomplete'});
      if(move===null)continue;const next=E.play(game,move);if(!next.ok)continue;
      values.set(move,V.evaluate(next.game,game.turn,{global:options.global!==false}));evaluated++;
    }
    if(Number.isFinite(options.deadline)&&now()>=options.deadline)return finish({selected:false,reason:'comparison-incomplete'});
    let winner=null;
    if(options.materialPriority===true){
      // Experimental common-unit comparison: actual worst-leaf net captures,
      // not a shallow static score plus an arbitrary future-capture allowance.
      // Only an explicit long certificate activates this alternative policy.
      const byMove=new Map();
      for(const offer of eligible)if(offer.goal?.type==='capture'&&Number.isFinite(offer.minNetCaptureDelta)&&Number.isFinite(offer.maxOwnCaptured)){
        const old=byMove.get(offer.move);if(!old||offer.minNetCaptureDelta>old.minNetCaptureDelta||offer.minNetCaptureDelta===old.minNetCaptureDelta&&offer.maxOwnCaptured<old.maxOwnCaptured)byMove.set(offer.move,offer);
      }
      const offers=[...byMove.values()],long=offers.some(x=>x.kind==='ladder'&&x.maxPlies>3);
      if(long&&new Set(offers.map(x=>x.minNetCaptureDelta)).size>1){
        const offer=offers.slice().sort((a,b)=>b.minNetCaptureDelta-a.minNetCaptureDelta||a.maxOwnCaptured-b.maxOwnCaptured||a.move-b.move)[0],value=values.get(offer.move);
        if(value!==undefined){let alternative=-Infinity;for(const [move,score]of values)if(move!==offer.move)alternative=Math.max(alternative,score);
          winner={selected:true,reason:'verified-material-priority',move:offer.move,value,alternativeValue:alternative,globalGap:alternative-value,uncertaintyAllowance:null,minNetCaptureDelta:offer.minNetCaptureDelta,materialAtRisk:offer.materialAtRisk,maxOwnCaptured:offer.maxOwnCaptured,source:'bounded-material-guarantee-v1',comparison:'all-legal-full-defense-actual-net-capture',certainty:'bounded-material-not-wdl',materialGuarantees:offers.map(x=>({move:x.move,kind:x.kind||'local',minNetCaptureDelta:x.minNetCaptureDelta,maxOwnCaptured:x.maxOwnCaptured,maxPlies:x.maxPlies}))};
        }
      }
    }
    if(!winner)for(const offer of eligible){
      const value=values.get(offer.move);if(value===undefined)continue;
      let alternative=-Infinity;for(const [move,score]of values)if(move!==offer.move)alternative=Math.max(alternative,score);
      const gap=alternative-value;
      if(gap>offer.allowance)continue;
      const rating=value+offer.allowance;
      if(!winner||rating>winner.rating)winner={selected:true,reason:offer.source==='one-ply-fallback'?'reviewed-priority-fallback':'verified-local-priority',move:offer.move,value,alternativeValue:alternative,globalGap:gap,uncertaintyAllowance:offer.allowance,minNetCaptureDelta:offer.minNetCaptureDelta,materialAtRisk:offer.materialAtRisk,maxOwnCaptured:offer.maxOwnCaptured,source:offer.source||'verified-three-ply',rating};
    }
    if(options.signal?.aborted){const e=new Error('全盘候选比较已取消');e.name='AbortError';throw e;}
    return finish(winner||{selected:false,reason:'larger-estimated-opportunity'});
  }
  return Object.freeze({planRoot,assessPriority,positionKey,objectives});
});
