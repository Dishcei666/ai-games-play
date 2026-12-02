(function () {
  'use strict';
  const R=window.JunqiRules,C=window.JunqiConfig,B=window.JunqiBoard,T=window.JunqiState.template;
  const other=side=>side==='red'?'blue':'red',STOP=Symbol('budget');
  const defs=Object.fromEntries(T.map(([kind,label,rank,count])=>[kind,{kind,label,rank,count}]));
  const value=p=>p.kind==='flag'?900:p.kind==='bomb'?28:p.kind==='mine'?15:p.rank*6;
  const hash=text=>{let h=2166136261;for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619);return h>>>0;};
  function rng(seed){let n=seed>>>0;return()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};}
  function events(state){return(state.publicEvents||state.replay||[]).filter(e=>e&&['move','attack','flip'].includes(e.action)).map(e=>({action:e.action,from:typeof e.from==='string'?e.from:null,to:typeof e.to==='string'?e.to:null,result:e.result}));}
  function project(state,side){
    const publicEvents=events(state);
    // 旧档可能缺动作前缀；只有完整公开账本才能把反追的最早位置当初始位置。
    const publicHistoryComplete=state.publicHistoryComplete!==false&&Number.isInteger(state.moveCount)&&state.moveCount>=0&&state.moveCount===publicEvents.length;
    const pieces=state.pieces.map(p=>{
      const visible=state.mode==='明棋'||p.revealed||state.mode!=='翻翻棋'&&p.side===side;
      if(visible)return{id:p.id,side:p.side,kind:p.kind,rank:p.rank,position:p.position,alive:p.alive,revealed:p.revealed};
      // 翻棋未揭示的阵营也属于私密信息；不能使用 flipColor、原ID或模板顺序。
      const owner=state.mode==='翻翻棋'?'unassigned':p.side;
      return{id:'unknown:'+owner+':'+(p.position||'captured'),side:owner,kind:'unknown',rank:0,position:p.position,alive:p.alive,revealed:false};
    }).sort((a,b)=>a.side.localeCompare(b.side)||(a.position||'z').localeCompare(b.position||'z')||Number(a.alive)-Number(b.alive));
    pieces.forEach((p,index)=>{if(p.kind==='unknown')p.id+=':'+index;});
    return{mode:state.mode,difficulty:state.difficulty,turn:state.turn,flipAssigned:state.flipAssigned,noCapturePlies:state.noCapturePlies||0,moveCount:state.moveCount||0,result:state.result,pieces,captures:{red:[],blue:[]},history:[],logs:[],replay:[],publicEvents,publicHistoryComplete};
  }
  function publicKey(state){return JSON.stringify([state.mode,state.moveCount,state.publicHistoryComplete,state.pieces.map(p=>[p.side,p.position,p.alive,p.revealed,p.kind==='unknown'?'?':p.kind]),state.publicEvents]);}
  function movement(state,p){
    let position=p.position,moved=false,engineer=false;
    // 只反追仍未知棋子的安静移动。交战双方都会公开身份，不能把后来在
    // 同格发生的其他棋子战斗接到这枚暗子的轨迹上。
    for(let i=state.publicEvents.length-1;i>=0;i--){const e=state.publicEvents[i];if(e.action==='move'&&e.to===position){moved=true;const a=B.byId[e.from],b=B.byId[e.to];if(a&&b&&a.rail&&b.rail&&a.row!==b.row&&a.col!==b.col)engineer=true;position=e.from;}}
    return{moved,engineer,origin:state.publicHistoryComplete?position:null};
  }
  function constrainDomains(domains,remaining){
    // 同一兵种的剩余数量是联合约束：某格已被证实为工兵，就不能再把那枚
    // 工兵的概率分给别的格。只作可证明的容量传播，不把抽样频率当精确后验。
    let changed=true,pruned=0;
    const kinds=Object.entries(remaining).flatMap(([side,counts])=>Object.entries(counts).map(([kind,count])=>({side,kind,count})));
    while(changed){
      changed=false;
      for(const {side,kind,count} of kinds){
        const eligible=domains.filter(d=>d.choices.some(c=>c.side===side&&c.kind===kind));
        const fixed=eligible.filter(d=>d.choices.length===1);
        if(fixed.length>count||eligible.length<count)return{valid:false,pruned};
        if(fixed.length===count){
          for(const d of eligible)if(d.choices.length>1){d.choices=d.choices.filter(c=>c.side!==side||c.kind!==kind);pruned++;changed=true;}
        }else if(eligible.length===count){
          for(const d of eligible)if(d.choices.length>1){pruned+=d.choices.length-1;d.choices=d.choices.filter(c=>c.side===side&&c.kind===kind);changed=true;}
        }
      }
      if(domains.some(d=>!d.choices.length))return{valid:false,pruned};
    }
    const fixedCounts={red:{},blue:{}};
    for(const d of domains)if(d.choices.length===1){const c=d.choices[0];fixedCounts[c.side][c.kind]=(fixedCounts[c.side][c.kind]||0)+1;}
    for(const d of domains){
      const residual=c=>d.choices.length===1?1:c.count-(fixedCounts[c.side][c.kind]||0);
      const total=d.choices.reduce((n,c)=>n+residual(c),0);for(const c of d.choices)c.weight=residual(c)/Math.max(1,total);
    }
    return{valid:true,pruned};
  }
  function inferFromPublic(state){
    const remaining={red:Object.fromEntries(T.map(t=>[t[0],t[3]])),blue:Object.fromEntries(T.map(t=>[t[0],t[3]]))};
    const hidden=[];let valid=true;
    for(const p of state.pieces){if(p.kind==='unknown')hidden.push(p);else if(remaining[p.side]&&defs[p.kind]){remaining[p.side][p.kind]--;if(remaining[p.side][p.kind]<0)valid=false;}}
    const domains=hidden.map(p=>{
      const evidence=movement(state,p),n=B.byId[p.position],origin=B.byId[evidence.origin],owners=p.side==='unassigned'?['red','blue']:[p.side],choices=[];
      for(const owner of owners)for(const [kind,def] of Object.entries(defs)){
        const count=remaining[owner]?.[kind]||0;if(count<=0)continue;
        if(state.mode!=='翻翻棋'&&p.alive){
          if(evidence.engineer&&kind!=='engineer')continue;
          if(evidence.moved&&['flag','mine'].includes(kind))continue;
          if(kind==='flag'&&!B.hq[owner].includes(p.position))continue;
          if(kind==='mine'&&(!n||(owner==='red'?n.row<11:n.row>2)))continue;
          if(state.publicHistoryComplete&&(!origin||origin.owner!==owner||origin.type==='camp'))continue;
          if(kind==='bomb'&&origin&&origin.row===(owner==='red'?7:6))continue;
        }
        choices.push({side:owner,kind,rank:def.rank,count});
      }
      const total=choices.reduce((sum,c)=>sum+c.count,0);
      return{id:p.id,position:p.position,alive:p.alive,side:p.side,moved:evidence.moved,engineer:evidence.engineer,origin:evidence.origin,choices:choices.map(c=>({...c,weight:c.count/Math.max(1,total)}))};
    });
    const constraints=constrainDomains(domains,remaining);valid=valid&&constraints.valid;
    if(hidden.length){const total=Object.values(remaining).flatMap(Object.values).reduce((a,b)=>a+b,0);if(total!==hidden.length||domains.some(d=>!d.choices.length))valid=false;}
    return{valid,remaining,domains,hiddenCount:hidden.length,constraintPruned:constraints.pruned,constraintsLimited:!!hidden.length&&!state.publicHistoryComplete,method:'public-joint-composition-v2'};
  }
  function belief(state,side){return inferFromPublic(project(state,side));}
  function worldSignature(model,assignment){return model.domains.map(d=>{const c=assignment.get(d.id);return d.id+'='+c.side+':'+c.kind;}).join('|');}
  function buildWorld(state,assignment){
    const next=copy(state);next.pieces=next.pieces.map(p=>p.kind==='unknown'?{...p,...assignment.get(p.id),hypothetical:true}:p);return next;
  }
  function enumerateSmallWorlds(state,model,deadline){
    const left={red:{...model.remaining.red},blue:{...model.remaining.blue}},assignment=new Map(),samples=[];let nodes=0;
    function fill(){
      if(++nodes>4000||Date.now()>=deadline)return false;
      if(assignment.size===model.domains.length){samples.push(buildWorld(state,assignment));return samples.length<=8;}
      let chosen=null,available=null;const capacities={red:{},blue:{}};
      for(const d of model.domains){
        if(assignment.has(d.id))continue;const choices=d.choices.filter(c=>left[c.side][c.kind]>0);if(!choices.length)return true;
        for(const c of choices)capacities[c.side][c.kind]=(capacities[c.side][c.kind]||0)+1;
        if(!available||choices.length<available.length){chosen=d;available=choices;}
      }
      for(const side of ['red','blue'])for(const [kind,count]of Object.entries(left[side]))if(count>(capacities[side][kind]||0))return true;
      for(const c of available){assignment.set(chosen.id,c);left[c.side][c.kind]--;if(!fill())return false;left[c.side][c.kind]++;assignment.delete(chosen.id);}
      return true;
    }
    // 第九个世界、节点或时间超限都使本次枚举作废，不能把部分集合当完整支持。
    const complete=fill();return{samples:complete&&samples.length?samples:null,nodes};
  }
  function sampleFromPublic(state,count,deadline=Infinity,unique=false){
    const model=inferFromPublic(state);if(!model.hiddenCount)return{model,samples:[copy(state)],...(unique?{complete:true}:{})};
    if(!model.valid)return{model,samples:[],...(unique?{complete:false}:{})};
    let samplingNodes=0;
    if(unique){
      const exact=enumerateSmallWorlds(state,model,deadline);samplingNodes=exact.nodes;
      if(exact.samples)return{model,samples:exact.samples,uniqueSamples:exact.samples.length,samplingNodes,complete:true};
    }
    const samples=[],random=rng(hash(publicKey(state))),signatures=new Set();
    // 大局面回退到不同公开世界去重，避免重复局面挤占预算；有限尝试不是精确枚举。
    const target=unique&&model.domains.every(d=>d.choices.length===1)?1:count,attempts=unique?count*4:count;
    for(let attempt=0;attempt<attempts&&samples.length<target&&Date.now()<deadline;attempt++){
      const left={red:{...model.remaining.red},blue:{...model.remaining.blue}},assignment=new Map();let nodes=0;
      function fill(){
        if(++nodes>4000||Date.now()>=deadline)return false;
        if(assignment.size===model.domains.length)return true;
        let chosen=null,available=null,ties=0;const capacities={red:{},blue:{}};
        for(const d of model.domains){if(assignment.has(d.id))continue;const choices=d.choices.filter(c=>left[c.side][c.kind]>0);if(!choices.length)return false;
          for(const c of choices)capacities[c.side][c.kind]=(capacities[c.side][c.kind]||0)+1;
          if(!available||choices.length<available.length){chosen=d;available=choices;ties=1;}
          else if(choices.length===available.length&&random()<1/++ties){chosen=d;available=choices;}
        }
        // 前瞻防止把唯一能容纳某兵种的格子提前用完，避免依赖4000节点截断
        // 才发现不可能的世界；MRV并列格随机次序仍只由公开局面决定。
        for(const side of ['red','blue'])for(const [kind,count]of Object.entries(left[side]))if(count>(capacities[side][kind]||0))return false;
        const ordered=available.map(c=>({c,order:-Math.log(Math.max(1e-12,random()))/left[c.side][c.kind]})).sort((a,b)=>a.order-b.order);
        for(const {c} of ordered){assignment.set(chosen.id,c);left[c.side][c.kind]--;if(fill())return true;left[c.side][c.kind]++;assignment.delete(chosen.id);}
        return false;
      }
      const filled=fill();samplingNodes+=nodes;if(!filled)continue;
      const signature=worldSignature(model,assignment);
      if(unique&&signatures.has(signature))continue;
      samples.push(buildWorld(state,assignment));signatures.add(signature);
    }
    return{model,samples,uniqueSamples:signatures.size,samplingNodes,...(unique?{complete:false}:{})};
  }
  function hypotheses(state,side,count=4,unique=false){return sampleFromPublic(project(state,side),Math.max(1,Math.min(12,count)),Infinity,unique);}
  function copy(state){return{mode:state.mode,noCapturePlies:state.noCapturePlies||0,result:state.result?{...state.result}:null,pieces:state.pieces.map(p=>({...p})),captures:{red:[],blue:[]}};}
  function material(state,side){
    if(state.result)return state.result.draw?0:state.result.winner===side?100000:-100000;
    if(state.noCapturePlies>=C.drawNoCapturePlies)return 0;
    let score=0;const occupied=new Map(state.pieces.filter(p=>p.alive).map(p=>[p.position,p]));
    for(const p of state.pieces){if(!p.alive)continue;const n=B.byId[p.position],sign=p.side===side?1:-1;if(p.kind==='unknown')continue;
      let v=value(p);if(n&&p.kind!=='flag'&&p.kind!=='mine'){
        v+=B.isCamp(p.position)?5:0;v+=B.isHQ(p.position)?-8:1;
        v+=(p.side==='red'?12-n.row:n.row-1)*.35;
        if(p.kind==='engineer')v+=2;
        for(const pos of B.orth(p.position)){const enemy=occupied.get(pos);if(!enemy){v+=.18;continue;}if(enemy.side!==p.side&&!B.isCamp(p.position)&&!['flag','mine'].includes(enemy.kind)&&!B.isHQ(enemy.position)){const combat=R.resolve(enemy,p);if(combat.result==='attacker')v-=Math.min(13,value(p)*.22);}}
      }score+=sign*v;
    }return score;
  }
  function moveScore(state,m){const a=R.piece(state,m.pieceId),d=R.at(state,m.to);let score=B.isCamp(m.to)?4:0;const n=B.byId[m.to],f=B.byId[m.from];if(n&&f)score+=(a.side==='red'?f.row-n.row:n.row-f.row)*.25;
    if(d&&d.kind!=='unknown'){const outcome=R.resolve(a,d);score+=outcome.result==='attacker'?value(d)+12:outcome.result==='both'?value(d)-value(a):-value(a)-25;if(d.kind==='flag')score+=100000;}
    return score;
  }
  const moveKey=m=>m.from+'>'+m.to;
  function ordered(state,moves,preferred){return moves.map(m=>({m,score:moveScore(state,m)+(preferred===moveKey(m)?1000000:0)})).sort((a,b)=>b.score-a.score||moveKey(a.m).localeCompare(moveKey(b.m))).map(v=>v.m);}
  function key(state,turn){return turn+'|'+state.noCapturePlies+'|'+state.pieces.filter(p=>p.alive).map(p=>p.side+':'+p.kind+':'+p.position+':'+(p.revealed?1:0)).sort().join(';');}
  function check(ctx){if(Date.now()>=ctx.deadline||ctx.nodes>=ctx.nodeLimit)throw STOP;ctx.nodes++;}
  function search(state,root,turn,depth,alpha,beta,ctx){
    check(ctx);if(depth===0||state.result||state.noCapturePlies>=C.drawNoCapturePlies)return material(state,root);
    const cacheKey=key(state,turn),entry=ctx.table.get(cacheKey),oa=alpha,ob=beta;
    if(entry&&entry.depth>=depth){ctx.hits++;if(entry.flag==='exact')return entry.score;if(entry.flag==='lower')alpha=Math.max(alpha,entry.score);else beta=Math.min(beta,entry.score);if(alpha>=beta)return entry.score;}
    const all=R.moves(state,turn);
    if(!all.length){
      // 翻棋仍有暗子时可以继续翻子；有限移动搜索不能把它误判成无步可走获胜。
      if(state.mode==='翻翻棋'&&state.pieces.some(p=>p.alive&&!p.revealed))return material(state,root);
      return turn===root?-10000:10000;
    }
    let best=turn===root?-Infinity:Infinity,bestMove=null;
    for(const m of ordered(state,all,entry?.move)){check(ctx);const next=copy(state);R.apply(next,m);const score=search(next,root,other(turn),depth-1,alpha,beta,ctx);
      if(turn===root){if(score>best){best=score;bestMove=m;}alpha=Math.max(alpha,score);}else{if(score<best){best=score;bestMove=m;}beta=Math.min(beta,score);}if(beta<=alpha)break;
    }
    if(ctx.table.size<10000)ctx.table.set(cacheKey,{depth,score:best,move:moveKey(bestMove),flag:best<=oa?'upper':best>=ob?'lower':'exact'});return best;
  }
  function config(options={}){return{time:Number.isFinite(options.timeLimitMs)?Math.max(10,Math.min(C.aiTimeLimitMs,options.timeLimitMs)):C.aiTimeLimitMs,depth:Number.isInteger(options.maxDepth)?Math.max(1,Math.min(C.aiMaxDepth,options.maxDepth)):C.aiMaxDepth,samples:Number.isInteger(options.beliefSamples)?Math.max(1,Math.min(8,options.beliefSamples)):(C.aiBeliefSamples||4),nodes:Math.max(50,Math.min(C.aiNodeLimit||20000,options.nodeLimit||C.aiNodeLimit||20000))};}
  function expectedScore(knowledge,model,m){
    const a=R.piece(knowledge,m.pieceId),d=R.at(knowledge,m.to);if(!d||d.kind!=='unknown')return moveScore(knowledge,m);
    const domain=model.domains.find(x=>x.id===d.id);if(!domain)return -1;
    return domain.choices.reduce((sum,c)=>{const combat=R.resolve(a,c),v=value(c);return sum+c.weight*(combat.result==='attacker'?v+8:combat.result==='both'?v-value(a):-value(a)-20);},0);
  }
  function exposedCost(knowledge,m){
    if(B.isCamp(m.to))return 0;
    const a=R.piece(knowledge,m.pieceId),target=R.at(knowledge,m.to);if(target?.kind==='flag')return 0;
    let cost=0;
    for(const p of knowledge.pieces){if(!p.alive||p.side===a.side||p.kind==='unknown'||p===target||['flag','mine'].includes(p.kind)||B.isHQ(p.position)||!B.orth(p.position).includes(m.to))continue;
      const result=R.resolve(p,a);if(result.result==='attacker')cost=Math.max(cost,value(a)+10);else if(result.result==='both')cost=Math.max(cost,Math.max(0,value(a)-value(p)));
    }return cost;
  }
  const canMove=piece=>piece.alive&&!!B.byId[piece.position]&&!['flag','mine','unknown'].includes(piece.kind)&&!B.isHQ(piece.position);
  function visitTargets(state,side,targets,checkpoint,visit){
    for(const piece of state.pieces){
      if(piece.side!==side||!canMove(piece))continue;
      const from=B.byId[piece.position],roads=B.orth(piece.position);
      const reachable=targets.some(to=>{
        const end=B.byId[to];
        return roads.includes(to)||from.rail&&end.rail&&(piece.kind==='engineer'||from.row===end.row||from.col===end.col);
      });
      if(!reachable)continue;
      checkpoint();
      const seen=new Set();
      for(const move of R.legalFor(state,piece)){
        if(!targets.includes(move.to)||seen.has(move.to))continue;
        seen.add(move.to);
        if(visit(move,piece))return true;
      }
    }
    return false;
  }
  function flagSafety(knowledge,side,sorted,sampled,settings,deadline){
    if(knowledge.mode!=='暗棋'||!sampled.complete||sampled.samples.length>2||knowledge.noCapturePlies+3>=C.drawNoCapturePlies)return null;
    const enemy=other(side),flag=knowledge.pieces.find(p=>p.alive&&p.side===side&&p.kind==='flag');
    if(!flag||!B.isHQ(flag.position)||B.isRail(flag.position))return null;
    const approaches=B.orth(flag.position);
    const vicinity=new Set(approaches.flatMap(pos=>[pos,...B.orth(pos)]));
    if(!knowledge.pieces.some(p=>p.side===enemy&&p.revealed&&canMove(p)&&vicinity.has(p.position)))return null;

    const started=Date.now(),cutoff=Math.min(deadline,started+Math.min(30,Math.floor(settings.time/4)));
    const limit=Math.min(800,Math.floor(settings.nodes/4));
    const blocked=new Set(),checked=new Set();
    let nodes=0,safe=0;
    const checkpoint=()=>{if(Date.now()>=cutoff||nodes>=limit)throw STOP;nodes++;};
    function forcedFlagLoss(state){
      if(state.result)return state.result.winner===enemy;
      if(approaches.some(pos=>{const piece=R.at(state,pos);return piece?.side===enemy&&canMove(piece);}))return true;
      return visitTargets(state,enemy,approaches,checkpoint,(setup,attacker)=>{
        const guard=R.at(state,setup.to);
        if(guard&&R.resolve(attacker,guard).result!=='attacker')return false;
        const next=copy(state);
        R.apply(next,setup);
        const threat=R.at(next,setup.to);
        const enemyFlag=next.pieces.find(p=>p.alive&&p.side===enemy&&p.kind==='flag');
        const replies=enemyFlag?[setup.to,enemyFlag.position]:[setup.to];
        // A road attack on a stationary headquarters has no intermediate
        // square to block. The reply must remove this attacker or win first.
        return !visitTargets(next,side,replies,checkpoint,(reply,piece)=>
          reply.to===enemyFlag?.position||R.resolve(piece,threat).result!=='defender');
      });
    }
    try{
      for(const {m} of sorted){
        const id=moveKey(m);
        if(checked.has(id))continue;
        checked.add(id);
        let losses=0;
        for(const world of sampled.samples){
          checkpoint();
          const next=copy(world);
          R.apply(next,m);
          if(forcedFlagLoss(next))losses++;
        }
        if(losses===sampled.samples.length)blocked.add(id);
        else if(!losses)safe++;
      }
    }catch(error){
      if(error!==STOP)throw error;
      return {blocked:null,status:'budget',nodes,elapsedMs:Date.now()-started};
    }
    if(Date.now()>=cutoff)return {blocked:null,status:'budget',nodes,elapsedMs:Date.now()-started};
    const applied=safe>0&&blocked.size>0;
    return {blocked:applied?blocked:null,status:applied?'applied':'no-filter',safe,forcedLosses:blocked.size,nodes,elapsedMs:Date.now()-started};
  }
  function choose(state,side,options={}){
    const started=Date.now(),settings=config(options),deadline=started+settings.time,knowledge=project(state,side);
    if(state.result)return null;
    const all=R.moves(knowledge,side);if(!all.length)return null;
    const model=inferFromPublic(knowledge),sorted=all.map(m=>({m,score:expectedScore(knowledge,model,m)-(state.difficulty==='easy'?0:exposedCost(knowledge,m))})).sort((a,b)=>b.score-a.score||moveKey(a.m).localeCompare(moveKey(b.m)));
    let best=sorted[0].m,completed=0,nodes=all.length,hits=0,samples=0,uniqueSamples=0,samplingNodes=0,complete=false,timedOut=false,safety=null;
    if(state.difficulty==='hard'){
      // 不同公开世界等权平均用于覆盖可能性，不把样本频率当作校准后验。
      const sampled=sampleFromPublic(knowledge,settings.samples,deadline,true);samples=sampled.samples.length;uniqueSamples=sampled.uniqueSamples??samples;samplingNodes=sampled.samplingNodes||0;complete=!!sampled.complete;
      if(samples){
        safety=flagSafety(knowledge,side,sorted,sampled,settings,deadline);
        const roots=safety?.blocked?sorted.filter(({m})=>!safety.blocked.has(moveKey(m))):sorted;
        best=roots[0].m;
        const ctx={deadline,nodeLimit:settings.nodes-(safety?.nodes||0),nodes:0,hits:0,table:new Map()};
        try{for(let depth=1;depth<=settings.depth;depth++){
          let iterationBest=best,top=-Infinity;
          const candidates=roots.slice().sort((a,b)=>(moveKey(b.m)===moveKey(best)?1:0)-(moveKey(a.m)===moveKey(best)?1:0)||b.score-a.score||moveKey(a.m).localeCompare(moveKey(b.m)));
          for(const {m} of candidates){let average=0;for(const sample of sampled.samples){check(ctx);const next=copy(sample);R.apply(next,m);average+=search(next,side,other(side),depth-1,-Infinity,Infinity,ctx);}
            average/=samples;if(average>top){top=average;iterationBest=m;}
          }best=iterationBest;completed=depth;if(top>=99000)break;
        }}catch(error){if(error!==STOP)throw error;timedOut=true;}nodes=ctx.nodes+(safety?.nodes||0);hits=ctx.hits;
      }
    }
    state.aiDecision={difficulty:state.difficulty,maxDepth:state.difficulty==='hard'?settings.depth:1,depth:state.difficulty==='hard'?completed:1,nodes,cacheHits:hits,elapsedMs:Date.now()-started,timedOut:timedOut||Date.now()>=deadline,deadlineMs:settings.time,publicInformationOnly:true,beliefModel:model.hiddenCount?model.method:null,beliefValid:model.valid,beliefSamples:samples,beliefUniqueSamples:uniqueSamples,beliefComplete:complete,samplingNodes,constraintPruned:model.constraintPruned,hiddenCount:model.hiddenCount,constraintsLimited:model.constraintsLimited};
    if(safety){const {blocked,...metrics}=safety;state.aiDecision.flagSafety=metrics;}
    return best;
  }
  function chooseFlip(state){const knowledge=project(state,state.turn),hidden=knowledge.pieces.filter(p=>p.alive&&!p.revealed).sort((a,b)=>a.position.localeCompare(b.position));if(!hidden.length)return null;
    const random=rng(hash(publicKey(knowledge)));return hidden[Math.floor(random()*hidden.length)];}
  function createRequest(state,side,flip){return{side,flip:!!flip,state:project(state,side)};}
  function decide(request,options={}){
    const started=Date.now(),game=request.state;let move=null,piece=null;
    if(request.flip){const publicGame=project(game,request.side),attacks=R.moves(publicGame,request.side).filter(m=>m.action==='attack').sort((a,b)=>moveScore(publicGame,b)-moveScore(publicGame,a));
      if(attacks.length&&moveScore(publicGame,attacks[0])>=8)move=choose(game,request.side,options);else piece=chooseFlip(game);
    }
    if(!piece&&!move)move=choose(game,request.side,options);
    return{flipPosition:piece?.position||null,move,metrics:game.aiDecision||{difficulty:game.difficulty,maxDepth:0,depth:0,nodes:game.pieces.length,elapsedMs:Date.now()-started,publicInformationOnly:true}};
  }
  window.JunqiAI={choose,chooseFlip,createRequest,decide,belief,hypotheses};
})();
