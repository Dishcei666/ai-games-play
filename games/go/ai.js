(function(root,factory){'use strict';if(typeof module==='object'&&module.exports)module.exports=factory(require('./engine.js'),require('./evaluation.js'),require('./tactics.js'),require('./candidates.js'),require('./local-solver.js'),require('./strategy.js'));else root.GoAI=factory(root.GoEngine,root.GoEvaluation,root.GoTactics,root.GoCandidates,root.GoLocalSolver,root.GoStrategy);})(typeof globalThis!=='undefined'?globalThis:this,function(E,V,T,C,Local,Strategy){
  'use strict';
  const STRONG=Object.freeze({ms:10000,depth:7,width:10,nodes:45000});
  const LEVELS=Object.freeze({easy:Object.freeze({ms:100,depth:1,width:6,nodes:1500}),medium:STRONG,hard:STRONG});
  const now=()=>typeof performance!=='undefined'?performance.now():Date.now(),pause=()=>new Promise(resolve=>setTimeout(resolve,0));
  function abort(){const e=new Error('围棋思考已取消');e.name='AbortError';return e;}
  async function chooseMove(game,options={}){
    const difficulty=Object.hasOwn(LEVELS,options.difficulty)?options.difficulty:'medium',level=LEVELS[difficulty],start=now();
    const budget=Number.isFinite(options.budgetMs)?Math.max(0,Math.min(10000,options.budgetMs)):level.ms;
    const maxDepth=Number.isInteger(options.maxDepth)?Math.max(1,Math.min(9,options.maxDepth)):level.depth,nodeLimit=Number.isInteger(options.nodeLimit)?Math.max(1,Math.min(200000,options.nodeLimit)):level.nodes;
    let nodes=0,ordinaryVisits=0,depth=0,lastYield=start,timedOut=false,nodeReached=false,best=null,bestScore=0,rootMoves=[],iterations=0,extensions=0,stage='candidates',review=null,rootPlan=null,proofExtensions=0,priorityPolicy=null;
    let rolloutNodeCap=0,rolloutLimited=false,proofRolloutNodes=0,proofRolloutAttempts=0,proofRolloutCompleted=0;
    // The experimental numeric replacement failed full-game qualification.
    // Keep the stable evaluator/candidate profile by default; retain an explicit
    // opt-in for reproducible experiments instead of shipping a known regression.
    const evaluationOptions={global:options.global===true};
    const useCandidateSummary=options.useCandidateSummary!==false;
    const ladderMaxPlies=Number.isInteger(options.ladderMaxPlies)&&options.ladderMaxPlies>=5?Math.min(9,options.ladderMaxPlies|1):0;
    const ladderNodeLimit=Number.isInteger(options.ladderNodeLimit)?Math.max(1600,Math.min(50000,options.ladderNodeLimit)):30000;
    const proofRollout=options.proofRollout===true,proofRolloutNodeLimit=Number.isInteger(options.proofRolloutNodeLimit)?Math.max(100,Math.min(50000,options.proofRolloutNodeLimit)):4000;
    // Diagnostic-only full accounting; qualification leaves the normal bound on.
    const proofRolloutAudit=options.proofRolloutAudit===true;
    const shortForcing=options.shortForcing===true;
    // Stable search has one unsettled-leaf ply. Only the final iteration pays
    // for the larger experiment; earlier iterations retain the stable horizon.
    const tacticalExtension=Number.isInteger(options.tacticalExtension)?Math.max(0,Math.min(4,options.tacticalExtension)):1;
    const leafExtra=depth=>depth>=2?(depth===maxDepth?tacticalExtension:Math.min(1,tacticalExtension)):0;
    const cache=new Map(),STOP=Symbol('budget');
    const profile=options.profile===true?{stageMs:{},operations:{}}:null;
    const rootTrace=options.rootTrace===true?{scanComplete:false,ranking:[],initial:[],iterations:[]}:null;
    let stageStarted=start;
    function accountStage(){if(profile){const at=now();profile.stageMs[stage]=(profile.stageMs[stage]||0)+at-stageStarted;stageStarted=at;}}
    function setStage(next){accountStage();stage=next;}
    function metric(name){return profile.operations[name]??={calls:0,ms:0};}
    function measure(name,fn){if(!profile)return fn;const entry=metric(name);return(...args)=>{const at=now();entry.calls++;try{return fn(...args);}finally{entry.ms+=now()-at;}};}
    function measureAsync(name,fn){if(!profile)return fn;const entry=metric(name);return async(...args)=>{const at=now();entry.calls++;try{return await fn(...args);}finally{entry.ms+=now()-at;}};}
    const analyze=measure('rootAnalysis',V.analyze),evaluate=measure('evaluation',V.evaluate),play=measure('play',E.play),pass=measure('pass',E.pass);
    const generate=measureAsync('candidates',C.generateAsync),plan=measureAsync('localProof',Strategy.planRoot);
    const reviewMove=measureAsync('tacticalReview',Local.reviewMove),assessPriority=measureAsync('priority',Strategy.assessPriority);
    function cancelled(){if(options.signal?.aborted)throw abort();}
    async function checkpoint(){cancelled();if(now()-lastYield>=5){await pause();lastYield=now();cancelled();}if(now()-start>=budget){timedOut=true;return false;}if(nodes>=nodeLimit){nodeReached=true;return false;}if(rolloutNodeCap&&nodes>=rolloutNodeCap){rolloutLimited=true;return false;}return true;}
    function progress(){options.onProgress?.({stage,depth,nodes,elapsedMs:Math.round(now()-start)});}
    function result(reason){
      cancelled();accountStage();
      const stopReason=timedOut?'time-limit':nodeReached?'node-limit':reason==='search'?'depth-cap':reason==='not-playing'?'terminal':reason==='no-legal-move'?'no-candidates':reason==='verified-local-priority'?'proof':reason.startsWith('reviewed-')?'tactical-review':reason;
      const answer={move:best,stats:{difficulty,strategy:options.materialPriority===true?'material-priority-experiment-v1':tacticalExtension!==1?'leaf-extension-experiment-v1':proofRollout||shortForcing?'proof-rollout-experiment-v1':ladderMaxPlies?'ladder-proof-experiment-v1':'proof-guided-stable-v6',global:evaluationOptions.global,useCandidateSummary,ladderMaxPlies,ladderNodeLimit:ladderMaxPlies?ladderNodeLimit:0,shortForcing,tacticalExtension,materialPriority:options.materialPriority===true,proofRollout,proofRolloutNodeLimit:proofRollout?proofRolloutNodeLimit:0,proofRolloutNodes,proofRolloutAttempts,proofRolloutCompleted,nodes,ordinaryVisits,depth,elapsedMs:Math.round(now()-start),budgetMs:budget,nodeLimit,budgetReached:timedOut,nodeReached,score:Math.round(bestScore*10)/10,scoreUnit:'points',reason,stopReason,review,priorityPolicy,iterations,extensions,proofContinuations:proofExtensions,localProofMs:rootPlan?.elapsedMs||0,localProofs:rootPlan?.records||[],candidates:rootMoves.map(m=>m.move),maxDepth,cacheHits:cache.hits||0,...(profile?{profile}:{})}};
      if(rootTrace)answer.stats.rootTrace={...rootTrace,evaluation:{...evaluationOptions},
        verifiedCandidates:rootMoves.filter(move=>move.localProof).map(move=>move.move)};
      if(options.includeProofs)answer.proofs=[...rootPlan?.extensions?.values()||[]].map(x=>({move:x.record.move,certificate:x.certificate}));
      return answer;
    }
    cancelled();if(!game||game.phase!=='playing')return result('not-playing');
    await pause();cancelled();
    // An explicit zero budget still receives a rule-checked legal fallback.
    const baseline=analyze(game.board,game.size),ordered=[];
    const ownAtari=baseline.groups.filter(group=>group.color===game.turn&&group.liberties.length===1);
    // On 19 lines, distant influence can overvalue tenuki while two separate
    // groups are immediately vulnerable. Keep the same whole-board search.
    if(game.size===19&&difficulty!=='easy'&&!evaluationOptions.global&&options.multiGroupRescue!==false){
      const liberties=new Set(ownAtari.filter(group=>group.stones.length>=3).map(group=>group.liberties[0]));
      if(liberties.size>=2){
        const enemy=E.opponent(game.turn);
        let legalCaptures=0;
        for(const point of liberties){
          const take=E.analyzeMove(game.board,point,enemy,game.size);
          if(take.ok&&!game.positions.includes(take.board.join(''))&&++legalCaptures===2){
            evaluationOptions.contestedSpace=true;
            break;
          }
        }
      }
    }
    for(let i=0;i<game.board.length;i++)if(!game.board[i])ordered.push({move:i,score:V.openingValue(game,i,baseline)});
    ordered.sort((a,b)=>b.score-a.score||a.move-b.move);
    for(const m of ordered){if(play(game,m.move).ok){best=m.move;break;}}
    if(!budget){timedOut=true;return result('budget');}
    const ranked=await generate(game,{width:level.width,includePass:'settled',global:evaluationOptions.global,useCandidateSummary,collectAll:difficulty!=='easy'||rootTrace!==null},checkpoint);rootMoves=ranked.moves;
    if(rootTrace){
      rootTrace.scanComplete=ranked.complete;
      rootTrace.initial=rootMoves.map(move=>move.move);
      rootTrace.ranking=ranked.allMoves?.slice().sort((a,b)=>b.score-a.score||a.move-b.move)
        .map(({move,score,protected:kept,reasons,captured,rescued})=>({move,score,protected:kept,reasons,captured,rescued}))||[];
    }
    if(!rootMoves.length){if(!ranked.complete)return result('budget');best=null;return result('no-legal-move');}
    best=rootMoves[0].move;bestScore=evaluate(best===null?pass(game).game:play(game,best).game,game.turn,evaluationOptions);progress();
    if(!ranked.complete)return result('budget');
    if(rootMoves.some(m=>m.move===null)){best=null;bestScore=evaluate(game,game.turn,evaluationOptions);return result('settled-position');}
    if(V.isOpening(game,Math.min(12,game.size))&&!baseline.groups.some(g=>g.liberties.length<=2)&&!rootMoves.some(m=>m.protected||m.attacked)){
      depth=1;nodes=rootMoves.length;return result('opening');
    }
    async function applyPriority(offers,all=false){
      const pool=all?ranked.allMoves||rootMoves:rootMoves;
      priorityPolicy=await assessPriority(game,pool,offers,{global:evaluationOptions.global,signal:options.signal,checkpoint,deadline:Math.min(start+budget,now()+Math.min(500,budget*.15)),maxEvaluations:Math.max(1,nodeLimit-nodes),scope:all?'all-legal-root-moves':'generated-global-candidates',materialPriority:options.materialPriority===true});
      nodes+=priorityPolicy.evaluated;
      if(priorityPolicy.selected&&await checkpoint()){best=priorityPolicy.move;bestScore=priorityPolicy.value;depth=1;return true;}return false;
    }
    // A verified local goal extends a tactical horizon, never a whole-game WDL.
    // Short budgets keep the ordinary fallback rather than half a proof.
    if(difficulty!=='easy'&&options.localProofs!==false&&budget>=400&&await checkpoint()){
      setStage('local-proof');progress();
      rootPlan=await plan(game,{budgetMs:ladderMaxPlies?Math.min(4000,budget*.4):Math.min(1800,budget*.2),deadline:start+budget,maxNodes:Math.max(1,Math.min(ladderMaxPlies?ladderNodeLimit:shortForcing?6000:2800,nodeLimit-nodes)),maxPlies:3,ladderMaxPlies,ladderNodeLimit,shortForcing,enumerateLadderRoots:options.materialPriority===true,signal:options.signal,checkpoint,global:evaluationOptions.global});
      nodes+=rootPlan.nodes;
      for(const [move,extension]of rootPlan.extensions){
        const next=play(game,move);if(!next.ok)continue;
        let candidate=rootMoves.find(m=>m.move===move);
        if(!candidate){candidate={move,protected:true,captured:next.captured.length,rescued:0,liberties:E.groupAt(next.game.board,move,game.size).liberties.length,reasons:['verified-local-goal'],score:0};rootMoves.push(candidate);}
        candidate.localProof=true;
      }
      if(options.priorityPolicy!==false&&rootPlan.extensions.size&&await applyPriority([...rootPlan.extensions.values()].map(e=>e.record),true))return result(priorityPolicy.reason);
    }
    // One-ply safety is insufficient for the strong AI to ignore a larger
    // whole-board move. The beginner may still use this rapid local policy.
    // A verified large capture-and-rescue puts a concrete price on tenuki.
    // Compare all moves with a shorter influence falloff for unsupported space.
    if(difficulty!=='easy'&&!evaluationOptions.global&&budget>=400&&options.rescueComparison!==false&&options.priorityPolicy!==false&&ownAtari.some(g=>g.stones.length>=3)){
      const rescues=rootMoves.filter(m=>m.captured>=3&&m.rescued>=3&&m.liberties>=2);
      if(rescues.length===1&&await checkpoint()){
        const rescue=rescues[0],available=nodeLimit-nodes;
        let probes=0;
        const checked=await reviewMove(game,rescue.move,{budgetMs:Math.min(100,budget*.08),signal:options.signal,
          checkpoint:async()=>++probes<=available&&await checkpoint()});
        nodes+=Math.min(probes,available);
        if(checked.status==='verified'&&checked.minNetCaptureDelta>=3){
          evaluationOptions.contestedSpace=true;
          best=rescue.move;bestScore=evaluate(play(game,best).game,game.turn,evaluationOptions);
          priorityPolicy={selected:false,source:'reviewed-countercapture',move:rescue.move,minNetCaptureDelta:checked.minNetCaptureDelta};
        }
      }
    }
    const saves=rootMoves.filter(m=>m.rescued>0&&m.liberties>=2).sort((a,b)=>b.rescued-a.rescued||b.captured-a.captured||b.score-a.score);
    const captures=rootMoves.filter(m=>m.captured>0&&m.liberties>=2).sort((a,b)=>b.captured-a.captured||b.score-a.score);
    const tactical=ownAtari.length&&saves.length&&saves.filter(m=>m.rescued===saves[0].rescued).length===1?saves[0]:!ownAtari.length&&captures.length?captures[0]:null;
    if((difficulty==='easy'||budget<400&&options.priorityPolicy!==false)&&tactical&&await checkpoint()){
      setStage('tactical-review');
      const checked=await reviewMove(game,tactical.move,{budgetMs:Math.min(250,Math.max(0,(start+budget-now())*.7)),signal:options.signal,checkpoint});
      nodes+=checked.nodes||0;review={status:checked.status,reason:checked.reason,counterMove:checked.counterMove??null,scope:checked.scope};
      if(difficulty==='easy'&&checked.status==='verified'&&await checkpoint()){best=tactical.move;bestScore=evaluate(play(game,best).game,game.turn,evaluationOptions);depth=1;return result('reviewed-tactic');}
      // Tiny budgets retain a fully reviewed immediate material opportunity
      // instead of overruling it with an unsearched quiet-space estimate.
      // This is the compatibility policy, not a multi-ply or game-win proof.
      if(difficulty!=='easy'&&budget<400&&checked.status==='verified'&&(tactical.rescued>0&&checked.maxOwnCaptured===0||tactical.captured>0&&checked.minNetCaptureDelta>=1)&&await checkpoint()){
        best=tactical.move;bestScore=evaluate(play(game,best).game,game.turn,evaluationOptions);depth=1;const reason=tactical.rescued>0?'reviewed-rescue-fallback':'reviewed-tactic-fallback';priorityPolicy={selected:true,move:best,source:'one-ply-material-compatibility',scope:checked.scope,reason};return result(reason);
      }
      if(difficulty!=='easy'&&checked.status==='verified'){
        const played=play(game,tactical.move).game,targets=ownAtari.filter(g=>played.board[g.stones[0]]===game.turn&&E.groupAt(played.board,g.stones[0],game.size).liberties.length>1).flatMap(g=>g.stones);
        const offer={...checked,verified:true,move:tactical.move,source:'one-ply-fallback',goal:{type:targets.length?'escape':'capture',targets}};
        if(await applyPriority([offer]))return result(priorityPolicy.reason);
      }
      // A refuted safety shortcut can still be a good sacrifice (snapback).
      // Keep it in the ordinary search instead of equating recapture with loss.
    }
    function nextGame(position,move){const next=move===null?pass(position):play(position,move);return next.ok?next.game:null;}
    const rootHistoryCount=game.positions.length;
    const positionKey=measure('positionKey',(position,remaining,extra)=>position.turn+':'+remaining+':'+extra+':'+position.passes+':'+position.board.join('')+':'+position.positions.slice(rootHistoryCount).join('|'));
    async function search(position,remaining,alpha,beta,extra){
      nodes++;ordinaryVisits++;if(!await checkpoint())throw STOP;
      if(position.phase!=='playing')return evaluate(position,position.turn,evaluationOptions);
      if(remaining<=0){if(extra>0&&T.unsettled(position)){remaining=1;extra--;extensions++;}else return evaluate(position,position.turn,evaluationOptions);}
      const originalAlpha=alpha,key=positionKey(position,remaining,extra),cached=options.cache===false?undefined:cache.get(key);if(cached!==undefined){cache.hits=(cache.hits||0)+1;return cached;}
      const ranked=await generate(position,{width:remaining>2?8:6,includePass:'settled',global:evaluationOptions.global,useCandidateSummary},checkpoint);if(!ranked.complete)throw STOP;
      const continuation=rootPlan?.continuations.get(Strategy.positionKey(position,rootHistoryCount));
      if(Number.isInteger(continuation)&&play(position,continuation).ok){proofExtensions++;const at=ranked.moves.findIndex(m=>m.move===continuation);if(at>=0)ranked.moves.unshift(...ranked.moves.splice(at,1));else ranked.moves.unshift({move:continuation,score:Infinity});}
      if(!ranked.moves.length)return evaluate(position,position.turn,evaluationOptions);
      let value=-Infinity,cut=false;
      for(const candidate of ranked.moves){const next=nextGame(position,candidate.move);if(!next)continue;const score=-await search(next,remaining-1,-beta,-alpha,extra);value=Math.max(value,score);alpha=Math.max(alpha,score);if(alpha>=beta){cut=true;break;}}
      if(options.cache!==false&&!cut&&value>originalAlpha&&value<beta&&cache.size<6000)cache.set(key,value);return value;
    }
    // Extend every early certificate leaf to the same root iteration depth.
    // A capture at ply three cannot outscore a quiet alternative at ply seven
    // merely because the alternative received four additional opponent moves.
    const ROLLOUT_BOUND=Symbol('rollout-below-alternative');
    async function rolloutValue(extension,targetDepth,beat){
      // Only the explicit larger leaf budget can admit a certificate deeper
      // than the nominal root iteration. Stable one-ply search keeps its old gate.
      const proofExtra=tacticalExtension>1?leafExtra(targetDepth):0,horizon=targetDepth+proofExtra;
      async function visit(position,node,plies){
        if(!await checkpoint())throw STOP;
        if(node?.type==='goal'){
          if(node.verdict!=='win'||plies>horizon)return null;
          const value=await search(position,Math.max(0,targetDepth-plies),-Infinity,Infinity,plies>targetDepth?0:leafExtra(targetDepth));
          return position.turn===game.turn?value:-value;
        }
        if(plies>=horizon||!Array.isArray(node?.children)||!node.children.length)return null;
        const attacker=position.turn===game.turn;
        if(node.type!==(attacker?'or':'and')||attacker&&node.children.length!==1)return null;
        const branches=[];
        for(const edge of node.children){const next=nextGame(position,edge.move);if(!next)return null;branches.push({edge,next,estimate:attacker?0:evaluate(next,game.turn,evaluationOptions)});}
        if(!attacker)branches.sort((a,b)=>a.estimate-b.estimate);
        let value=attacker?-Infinity:Infinity;
        for(const branch of branches){
          const child=await visit(branch.next,branch.edge.node,plies+1);if(child===null||!Number.isFinite(child))return null;
          value=attacker?Math.max(value,child):Math.min(value,child);
          // One defending branch below the current root alternative is enough
          // to reject this proof as an improvement; no fake complete value.
          if(!attacker&&value<=beat)throw ROLLOUT_BOUND;
        }
        return value;
      }
      return visit(game,extension.certificate.tree,0);
    }
    async function rolloutExtension(extension,targetDepth,ordinaryValue,beat){
      const before=nodes;proofRolloutAttempts++;rolloutNodeCap=before+proofRolloutNodeLimit;rolloutLimited=false;
      try{
        const value=await rolloutValue(extension,targetDepth,beat),used=nodes-before;proofRolloutNodes+=used;
        if(value===null){extension.record.rollout={status:'incomplete-tree',depth:targetDepth,proofPlies:extension.record.maxPlies,leafExtension:tacticalExtension,nodes:used,ordinaryValue};return null;}
        proofRolloutCompleted++;extension.record.rollout={status:'complete',depth:targetDepth,proofPlies:extension.record.maxPlies,leafExtension:tacticalExtension,nodes:used,value,ordinaryValue};return value;
      }catch(error){
        proofRolloutNodes+=nodes-before;
        if(error===ROLLOUT_BOUND){extension.record.rollout={status:'below-alternative',depth:targetDepth,proofPlies:extension.record.maxPlies,leafExtension:tacticalExtension,nodes:nodes-before,ordinaryValue};return null;}
        if(error!==STOP||!rolloutLimited)throw error;
        extension.record.rollout={status:'node-limit',depth:targetDepth,proofPlies:extension.record.maxPlies,leafExtension:tacticalExtension,nodes:nodes-before,ordinaryValue};return null;
      }finally{rolloutNodeCap=0;rolloutLimited=false;}
    }
    setStage('search');
    for(let currentDepth=1;currentDepth<=maxDepth;currentDepth++){
      if(!await checkpoint())break;let winner=rootMoves[0],score=-Infinity,completed=true,alpha=-Infinity;
      const order=rootMoves.slice().sort((a,b)=>(a.move===best?-1:b.move===best?1:Number(!!b.localProof)-Number(!!a.localProof)||b.score-a.score));
      try{for(const candidate of order){
        const next=nextGame(game,candidate.move);if(!next)continue;let value=-await search(next,currentDepth-1,-Infinity,-alpha,leafExtra(currentDepth));
        const extension=proofRollout?rootPlan?.extensions.get(candidate.move):null;
        if(extension&&(proofRolloutAudit||value<=score)&&extension.record.goal.type==='capture'&&currentDepth===maxDepth&&currentDepth+(tacticalExtension>1?tacticalExtension:0)>=extension.record.maxPlies){const rolled=await rolloutExtension(extension,currentDepth,value,proofRolloutAudit?-Infinity:score);if(rolled!==null)value=Math.max(value,rolled);}
        if(value>score){score=value;winner=candidate;}alpha=Math.max(alpha,value);
      }}
      catch(error){if(error!==STOP)throw error;completed=false;}
      if(!completed)break;best=winner.move;bestScore=score;depth=currentDepth;iterations++;
      if(rootTrace)rootTrace.iterations.push({depth,move:best,score,nodes});
      progress();
      if(difficulty==='easy')break;
    }
    return result(timedOut||nodeReached?'budget':'search');
  }
  return Object.freeze({chooseMove,LEVELS});
});
