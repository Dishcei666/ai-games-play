/* Shared, bounded Go goals and local proofs. No UI, no heuristic win claims. */
(function(root,factory){
  'use strict';
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./engine.js'),require('./life-death.js'));
  else root.GoLocalSolver=factory(root.GoEngine,root.GoLifeDeath);
})(typeof globalThis!=='undefined'?globalThis:this,function(E,Life){
  'use strict';
  const now=()=>typeof performance!=='undefined'?performance.now():Date.now();
  const yieldTask=()=>new Promise(resolve=>setTimeout(resolve,0));
  const opposite=color=>3-color;
  const actionCount=game=>(game.history||[]).reduce((n,item)=>n+(item.type==='play'||item.type==='pass'?1:0),0);
  function readonlyPosition(game){
    const copy=JSON.parse(JSON.stringify(game));
    function freeze(value){if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;}
    return freeze(copy);
  }
  function abort(){const error=new Error('局部分析已取消');error.name='AbortError';return error;}
  function cleanPoints(points,size){
    if(!Array.isArray(points)||points.some(i=>!Number.isInteger(i)||i<0||i>=size*size))throw Error('局部目标坐标无效');
    return [...new Set(points)].sort((a,b)=>a-b);
  }
  // Legality is always replayed with the actual complete history. Certificates
  // need not duplicate that potentially large history at every tree node.
  function positionKey(game){return game.turn+':'+game.phase+':'+game.passes+':'+game.board.join('');}
  function inspectSettlement(game,options={}){
    const dead=options.dead===undefined?(game.proposal?.dead||game.dead||[]):options.dead;
    let provisional;
    try{provisional=E.score(game,dead);}catch(error){return{status:'unknown',canFinish:false,score:null,unknownGroups:[],unsettledPoints:[],reason:error.message};}
    const board=game.board.slice();provisional.dead.forEach(i=>board[i]=0);
    const analysis=Life.analyze({...game,board});
    const unknownGroups=analysis.groups.filter(g=>g.status!=='alive').map(g=>g.stones.slice());
    const alive=new Set(analysis.alive),visited=new Set(),unsettledPoints=[];
    // A large empty area surrounding a living corner is still playable. Only
    // small vital regions wholly adjacent to certified living chains are safe.
    for(let start=0;start<board.length;start++)if(!board[start]&&!visited.has(start)){
      const stack=[start],points=[],colors=new Set();let safe=true;visited.add(start);
      while(stack.length){const i=stack.pop();points.push(i);for(const n of E.neighbors(i,game.size)){
        if(board[n]){colors.add(board[n]);if(!alive.has(n))safe=false;}
        else if(!visited.has(n)){visited.add(n);stack.push(n);}
      }}
      const stable=safe&&colors.size===1&&points.every(i=>E.neighbors(i,game.size).some(n=>board[n]&&alive.has(n)));
      if(stable)continue;
      // Genuine neutral points or open room are unsettled when either side can
      // profitably occupy them without immediate self-atari. Shape alone never
      // awards the whole outer board to the nearest living chain.
      for(const i of points)if([1,2].some(color=>{const m=E.analyzeMove(board,i,color,game.size);return m.ok&&(m.captured.length||m.group.liberties.length>1);})){unsettledPoints.push(i);}
    }
    const canFinish=unknownGroups.length===0&&unsettledPoints.length===0;
    return{status:canFinish?'settled':'unknown',canFinish,score:canFinish?provisional:null,provisional,
      unknownGroups,unsettledPoints,reason:unknownGroups.length?'仍有未确认死活的棋块，请继续行棋。':unsettledPoints.length?'仍有中立点或可继续争取的空场，请继续行棋。':'剩余棋块均已证活，已无明显有用落点。'};
  }
  function evaluateGoal(game,goal,context={}){
    if(!game||!goal||![1,2].includes(goal.color))return{status:'unknown',reason:'目标玩家或棋局无效'};
    let targets;
    try{targets=cleanPoints(goal.targets||[],game.size);}catch(error){return{status:'unknown',reason:error.message};}
    const plies=actionCount(game)-(context.initialActionCount||0),horizon=goal.minPlies||0;
    const initialCaptures=context.initialCaptures;
    const netGain=initialCaptures?(game.captures[goal.color]-initialCaptures[goal.color])-(game.captures[opposite(goal.color)]-initialCaptures[opposite(goal.color)]):null;
    const withinGoal=plies>=horizon&&(goal.minNetGain===undefined||netGain!==null&&netGain>=goal.minNetGain);
    if(goal.type==='score'){
      if(!Number.isFinite(goal.minMargin))return{status:'unknown',reason:'缺少明确的面积目标'};
      const settled=inspectSettlement(game,{dead:goal.dead||[]});
      if(!settled.canFinish&&!goal.assumeSettled)return{status:'unknown',reason:'局面尚未解决，不能将试算当作精确目差'};
      const score=settled.score||E.score(game,goal.dead||[]),margin=goal.color===1?score.black-score.white:score.white-score.black;
      return{status:!withinGoal?'unknown':margin>=goal.minMargin?'win':'loss',reason:!withinGoal?'尚未完成声明的变化长度或收益门槛':margin>=goal.minMargin?'达到题目面积目标':'面积不足以达到题目目标',margin,scope:goal.assumeSettled?'authored-scoring-assumption':'settled-area'};
    }
    if(!targets.length)return{status:'unknown',reason:'缺少目标棋块'};
    if(goal.type==='capture'){
      const initial=context.initialBoard;
      if(initial&&targets.some(i=>initial[i]!==opposite(goal.color)))return{status:'unknown',reason:'初始目标不是对方棋子'};
      const removed=new Set(context.capturedTargets||[]);
      const test=i=>removed.has(i)||game.board[i]!==opposite(goal.color);
      const captured=goal.mode==='any'?targets.some(test):targets.every(test),success=captured&&withinGoal;
      return{status:success?'win':'unknown',reason:success?'目标棋子已实际提走':captured?'仍需完成声明的变化长度与净提子收益':'目标棋子尚未全部提走',plies,netGain};
    }
    if(!['escape','connect','alive'].includes(goal.type))return{status:'unknown',reason:'未知目标类型'};
    if(context.initialBoard&&targets.some(i=>context.initialBoard[i]!==goal.color))return{status:'unknown',reason:'初始目标不是己方棋块'};
    if(targets.some(i=>game.board[i]!==goal.color||(context.capturedTargets||[]).includes(i)))return{status:'loss',reason:'目标己方棋子已被提走'};
    const group=E.groupAt(game.board,targets[0],game.size);
    const connected=targets.every(i=>group.stones.includes(i));
    if(goal.type==='alive'){
      const living=new Set(Life.analyze(game).alive),success=withinGoal&&targets.every(i=>living.has(i));
      return{status:success?'win':'unknown',reason:success?'目标棋块已形成可证明的无条件活棋':'尚未证明目标棋块无条件活'};
    }
    const liberties=Number.isInteger(goal.liberties)?goal.liberties:goal.type==='escape'?3:2;
    const success=withinGoal&&(goal.type==='connect'?connected&&group.liberties.length>=liberties:targets.every(i=>E.groupAt(game.board,i,game.size).liberties.length>=liberties));
    return{status:success?'win':'unknown',reason:success?goal.type==='connect'?'目标棋块已连接并保留所需气数':'目标棋块达到题目所需气数':'尚未达到题目连接或气数目标',liberties:group.liberties.length};
  }
  function setup(game,options){
    const goal={...options.goal},attacker=options.attacker??goal.color??game.turn;
    if(![1,2].includes(attacker))throw Error('目标玩家无效');
    goal.color??=attacker;
    if(goal.color!==attacker)throw Error('搜索方必须与目标玩家一致');
    if(goal.minPlies!==undefined&&(!Number.isInteger(goal.minPlies)||goal.minPlies<0||goal.minPlies>12))throw Error('最少变化长度无效');
    if(goal.minNetGain!==undefined&&(!Number.isFinite(goal.minNetGain)||goal.minNetGain<0))throw Error('净提子收益门槛无效');
    const region=options.region===undefined?Array.from({length:game.board.length},(_,i)=>i):cleanPoints(options.region,game.size);
    const defenseScope=options.defenseScope==='full'?'full':options.region===undefined?'full':'region';
    const maxPlies=Number.isInteger(options.maxPlies)?Math.max(0,Math.min(12,options.maxPlies)):5;
    const rootMoves=options.rootMoves==null?null:cleanPoints(options.rootMoves,game.size);
    if(rootMoves&&(!rootMoves.length||game.turn!==attacker||rootMoves.some(i=>!region.includes(i))))throw Error('首着约束必须是攻方区域中的有效落点');
    const attackPolicy=options.attackPolicy==='target-liberties-atari-v1'?options.attackPolicy:null;
    if(options.attackPolicy!==undefined&&!attackPolicy)throw Error('未知攻方证明范围');
    if(attackPolicy&&goal.type!=='capture')throw Error('连续打吃证明仅支持提子目标');
    return{goal,attacker,region,defenseScope,maxPlies,rootMoves,includePass:true,kind:region.length===game.board.length?'full-board':'region-bounded',...(attackPolicy?{attackPolicy}:{})};
  }
  async function actions(game,scope,checkpoint,root=false){
    const moves=[],ko=[];
    if(scope.attackPolicy&&game.turn===scope.attacker){
      const candidates=new Set();
      for(const target of scope.goal.targets||[])if(game.board[target]===opposite(scope.attacker))for(const liberty of E.groupAt(game.board,target,game.size).liberties)if(scope.region.includes(liberty))candidates.add(liberty);
      let scanned=0;
      for(const move of candidates){
        if(root&&scope.rootMoves&&!scope.rootMoves.includes(move))continue;
        if(++scanned%4===0&&checkpoint&&!await checkpoint())return{moves,ko,complete:false};
        const result=E.play(game,move);
        if(!result.ok){if(result.code==='superko')ko.push(move);continue;}
        const captured=(scope.goal.targets||[]).some(i=>result.captured.includes(i));
        const atari=(scope.goal.targets||[]).some(i=>result.game.board[i]===opposite(scope.attacker)&&E.groupAt(result.game.board,i,game.size).liberties.length===1);
        if(captured||atari)moves.push({move,game:result.game});
      }
      return{moves,ko,complete:true};
    }
    const points=root&&scope.rootMoves?scope.rootMoves:game.turn!==scope.attacker&&scope.defenseScope==='full'?Array.from({length:game.board.length},(_,i)=>i):scope.region;
    let scanned=0;
    for(const move of points)if(!game.board[move]){if(++scanned%8===0&&checkpoint&&!await checkpoint())return{moves,ko,complete:false};const result=E.play(game,move);if(result.ok)moves.push({move,game:result.game});else if(result.code==='superko')ko.push(move);}
    if(scope.includePass&&game.phase==='playing'&&!(root&&scope.rootMoves)){const result=E.pass(game);if(result.ok)moves.push({move:null,game:result.game});}
    return{moves,ko,complete:true};
  }
  async function solve(game,options={}){
    const start=now(),scope=setup(game,options),limit=Number.isFinite(options.budgetMs)?Math.max(0,Math.min(10000,options.budgetMs)):250;
    const maxNodes=Number.isInteger(options.maxNodes)?Math.max(1,Math.min(100000,options.maxNodes)):6000;
    let nodes=0,lastYield=start,unknownReason='depth-limit';const unknownReasons=new Set();
    function unknown(reason){unknownReason=reason;unknownReasons.add(reason);return{status:'unknown'};}
    async function checkpoint(){
      if(options.signal?.aborted)throw abort();
      if(options.checkpoint){if(!await options.checkpoint()){unknown('shared-budget');return false;}}
      else if(now()-lastYield>=5){await yieldTask();lastYield=now();if(options.signal?.aborted)throw abort();}
      if(Number.isFinite(options.deadline)&&now()>=options.deadline){unknown('shared-deadline');return false;}
      if(now()-start>=limit){unknown('time-limit');return false;}
      if(nodes>=maxNodes){unknown('node-limit');return false;}return true;
    }
    const initialBoard=game.board.slice(),initialCaptures={...game.captures},initialActionCount=actionCount(game);
    async function visit(position,remaining,capturedTargets){
      if(!await checkpoint())return{status:'unknown'};nodes++;
      const goal=evaluateGoal(position,scope.goal,{initialBoard,capturedTargets,initialCaptures,initialActionCount});
      if(goal.status==='win'||goal.status==='loss')return{status:goal.status,proof:{type:'goal',state:positionKey(position),verdict:goal.status},line:[]};
      if(!remaining||position.phase!=='playing')return unknown(!remaining?'depth-limit':'unresolved-stop');
      const generated=await actions(position,scope,checkpoint,remaining===scope.maxPlies),isOr=position.turn===scope.attacker,children=[];let sawUnknown=false,sawKo=false,principal=[];
      if(!generated.complete)return{status:'unknown'};
      for(const item of generated.moves){
        const captured=new Set(capturedTargets);for(const i of scope.goal.targets||[])if(item.game.board[i]!==initialBoard[i])captured.add(i);
        const child=await visit(item.game,remaining-1,[...captured]);children.push({move:item.move,node:child.proof});
        const variation=[item.move,...(child.line||[])];if(variation.length>principal.length)principal=variation;
        if(isOr&&child.status==='win'||!isOr&&child.status==='loss')return{status:child.status,line:[item.move,...(child.line||[])],proof:{type:isOr?'or':'and',state:positionKey(position),verdict:child.status,children:[children.at(-1)]}};
        if(child.status==='unknown')sawUnknown=true;if(child.status==='ko'||child.koDependent)sawKo=true;
        if(!await checkpoint())return{status:'unknown'};
      }
      if(isOr&&generated.ko.length){sawKo=true;unknownReasons.add('repetition-dependent');}
      if(sawUnknown||sawKo)return{status:sawUnknown?'unknown':'ko',koDependent:sawKo};
      if(!generated.moves.length)return{status:'unknown'};
      const status=isOr?'loss':'win';return{status,line:principal,proof:{type:isOr?'or':'and',state:positionKey(position),verdict:status,children}};
    }
    if(options.signal?.aborted)throw abort();await yieldTask();
    let answer=await visit(game,scope.maxPlies,[]);
    if(answer.proof&&!await checkpoint())answer={status:'unknown'};
    if(options.signal?.aborted)throw abort();
    const certificate=answer.proof?{version:scope.attackPolicy?2:1,scope,initial:positionKey(game),tree:answer.proof}:null;
    return{status:answer.status,move:answer.line?.[0]??null,line:answer.line||[],proof:certificate,nodes,elapsedMs:Math.round(now()-start),scope,
      koDependent:answer.status==='ko'||answer.status==='unknown'&&(!!answer.koDependent||unknownReasons.has('repetition-dependent')),unknownReasons:answer.status==='unknown'?[...unknownReasons]:[],
      reason:answer.status==='win'?'proved-in-declared-scope':answer.status==='loss'?'refuted-in-declared-scope':answer.status==='ko'?'repetition-dependent':answer.koDependent||unknownReasons.has('repetition-dependent')?'mixed-ko-and-unknown':unknownReason};
  }
  async function verify(game,goal,certificate,options={}){
    const start=now();let nodes=0,lastYield=start,verificationReason='invalid-certificate';
    try{
      if(!certificate||![1,2].includes(certificate.version)||certificate.initial!==positionKey(game)||JSON.stringify(goal)!==JSON.stringify(certificate.scope.goal))return false;
      const scope=setup(game,certificate.scope),initialBoard=game.board.slice(),initialCaptures={...game.captures},initialActionCount=actionCount(game);
      if(JSON.stringify(scope)!==JSON.stringify(certificate.scope)||certificate.version!==(scope.attackPolicy?2:1))return false;
      // Regional and forcing-policy proofs both require explicit authorization.
      const expected=options.region===undefined?Array.from({length:game.board.length},(_,i)=>i):cleanPoints(options.region,game.size);
      if(JSON.stringify(scope.region)!==JSON.stringify(expected)||options.defenseScope!==undefined&&scope.defenseScope!==options.defenseScope||options.maxPlies!==undefined&&scope.maxPlies!==options.maxPlies||(options.attackPolicy??null)!==(scope.attackPolicy??null))return false;
      const expectedRoots=options.rootMoves===undefined?null:cleanPoints(options.rootMoves,game.size);
      if(JSON.stringify(scope.rootMoves)!==JSON.stringify(expectedRoots))return false;
      const limit=Number.isInteger(options.maxNodes)?Math.max(0,Math.min(100000,options.maxNodes)):50000;
      const timeLimit=Number.isFinite(options.budgetMs)?Math.max(0,Math.min(10000,options.budgetMs)):1000;
      async function checkpoint(){if(options.signal?.aborted)throw abort();if(options.checkpoint){if(!await options.checkpoint()){verificationReason='shared-budget';return false;}}else if(now()-lastYield>=5){await yieldTask();lastYield=now();if(options.signal?.aborted)throw abort();}if(now()-start>=timeLimit){verificationReason='time-limit';return false;}if(Number.isFinite(options.deadline)&&now()>=options.deadline){verificationReason='shared-deadline';return false;}return true;}
      async function visit(position,node,remaining,capturedTargets){
        if(!await checkpoint())return false;
        if(++nodes>limit){verificationReason='node-limit';return false;}
        if(!node||node.state!==positionKey(position))return false;
        const actual=evaluateGoal(position,goal,{initialBoard,capturedTargets,initialCaptures,initialActionCount});
        if(node.type==='goal'){
          const valid=(actual.status==='win'||actual.status==='loss')&&actual.status===node.verdict;
          if(valid&&options.onLeaf)options.onLeaf(readonlyPosition(position),actual.status);
          return valid;
        }
        if(!remaining||position.phase!=='playing'||actual.status==='win'||actual.status==='loss')return false;
        const isOr=position.turn===scope.attacker;
        if(node.type!==(isOr?'or':'and')||!['win','loss'].includes(node.verdict)||!Array.isArray(node.children))return false;
        const generated=await actions(position,scope,checkpoint,remaining===scope.maxPlies);if(!generated.complete)return false;
        const available=generated.moves,existential=isOr&&node.verdict==='win'||!isOr&&node.verdict==='loss';
        if(node.children.length!==(existential?1:available.length))return false;
        const used=new Set();
        for(const edge of node.children){
          const token=edge?.move===null?'pass':String(edge?.move);if(used.has(token))return false;used.add(token);
          const child=available.find(item=>item.move===edge.move);if(!child||edge.node?.verdict!==node.verdict)return false;
          const captured=new Set(capturedTargets);for(const i of goal.targets||[])if(child.game.board[i]!==initialBoard[i])captured.add(i);
          if(!await visit(child.game,edge.node,remaining-1,[...captured]))return false;
        }return true;
      }
      const accepted=await visit(game,certificate.tree,scope.maxPlies,[])&&await checkpoint();
      if(accepted)verificationReason='verified';return accepted;
    }catch(error){if(error?.name==='AbortError')throw error;return false;}
    finally{if(options.signal?.aborted)throw abort();options.onStats?.({nodes,elapsedMs:Math.round(now()-start),reason:verificationReason});}
  }
  async function reviewMove(game,move,options={}){
    const start=now(),limit=Number.isFinite(options.budgetMs)?Math.max(0,Math.min(1000,options.budgetMs)):120;
    let nodes=0,lastYield=start,uncertain=null,minNetCaptureDelta=Infinity,maxOwnCaptured=0;
    const scope={type:'all-legal-one-ply-replies',plies:1,fullBoard:true};
    const result=(status,reason,counterMove=null)=>{if(options.signal?.aborted)throw abort();return{status,reason,counterMove,nodes,elapsedMs:Math.round(now()-start),scope,minNetCaptureDelta:Number.isFinite(minNetCaptureDelta)?minNetCaptureDelta:null,maxOwnCaptured,complete:status==='verified'};};
    async function checkpoint(){if(options.signal?.aborted)throw abort();if(options.checkpoint){if(!await options.checkpoint())return false;}else if(now()-lastYield>=5){await yieldTask();lastYield=now();if(options.signal?.aborted)throw abort();}return now()-start<limit&&(!Number.isFinite(options.deadline)||now()<options.deadline);}
    if(options.signal?.aborted)throw abort();await yieldTask();
    const played=E.play(game,move);if(!played.ok)return result(played.code==='superko'?'unknown':'refuted',played.error);
    const player=game.turn,remainingOwn=played.game.board.filter(x=>x===player).length,positions=new Set(played.game.positions);
    const gain=played.captured.length,initialThreats=[],seen=new Set();
    for(let i=0;i<game.board.length;i++)if(game.board[i]===player&&!seen.has(i)){const g=E.groupAt(game.board,i,game.size);g.stones.forEach(i=>seen.add(i));if(g.liberties.length===1)initialThreats.push(g);}
    const rescued=initialThreats.filter(g=>played.game.board[g.stones[0]]===player&&E.groupAt(played.game.board,g.stones[0],game.size).liberties.length>1).reduce((sum,g)=>sum+g.stones.length,0);
    for(let index=-1;index<game.board.length;index++){
      if(!await checkpoint())return result('unknown','one-ply-review-budget');
      // Reuse the public rule primitive without cloning the entire event log
      // for each hypothetical reply. The real full-history superko set remains
      // mandatory; this is exactly the same legality condition as E.play.
      const reply=index<0?{ok:true,board:played.game.board,captured:[]}:E.analyzeMove(played.game.board,index,played.game.turn,game.size);
      if(!reply.ok||index>=0&&positions.has(reply.board.join('')))continue;nodes++;
      const captured=reply.captured||[],loss=remainingOwn-reply.board.filter(x=>x===player).length;
      minNetCaptureDelta=Math.min(minNetCaptureDelta,gain-loss);maxOwnCaptured=Math.max(maxOwnCaptured,loss);
      if(reply.board[move]!==player)return result('refuted','落子后会被对方立即回提。',index<0?null:index);
      if(loss>Math.max(gain,rescued))return result('refuted','对方可在别处立即提走更多己方棋子。',index<0?null:index);
      const after=E.groupAt(reply.board,move,game.size);
      if(after.liberties.length===1&&!uncertain)uncertain={move:index<0?null:index,reason:'对方仍可再次打吃，需继续读棋。'};
      for(const target of initialThreats)if(target.stones.some(i=>captured.includes(i))&&target.stones.length>gain&&!uncertain)uncertain={move:index<0?null:index,reason:'其他被打吃棋块仍受到实质威胁。'};
    }
    if(uncertain)return result('unknown',uncertain.reason,uncertain.move);
    return result('verified','已完整核查一手合法反击；这不是多手必胜或净杀证明。');
  }
  return Object.freeze({evaluateGoal,inspectSettlement,solve,verify,reviewMove});
});
