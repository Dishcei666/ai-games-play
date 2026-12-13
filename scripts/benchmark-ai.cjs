'use strict';
// 基准只用于开发；旧实现直接从Git读取，不复制到离线发布目录。
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),cp=require('node:child_process'),crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');
const ROOT=path.resolve(__dirname,'..'), IDS=['xiangqi','gomoku','junqi'];
const MODES={open:'明棋',dark:'暗棋',flip:'翻翻棋'};
function runtime(id,revision=null){
  if(!IDS.includes(id))throw Error('未知棋类');
  if(revision&&!/^[a-zA-Z0-9_][a-zA-Z0-9_./-]*$/.test(revision))throw Error('版本引用无效');
  const fingerprints={};
  const source=file=>{const text=revision?cp.execFileSync('git',['show',revision+':'+file],{cwd:ROOT,encoding:'utf8',maxBuffer:4e6,windowsHide:true}):fs.readFileSync(path.join(ROOT,file),'utf8');fingerprints[file]=crypto.createHash('sha256').update(text).digest('hex');return text;};
  const scope={console,performance,setTimeout,clearTimeout,AbortController,structuredClone};scope.window=scope;vm.createContext(scope);
  const cache=new Map();
  function load(file){
    file=path.posix.normalize(file);if(file.startsWith('../')||file.startsWith('/'))throw Error('模块越界');
    if(cache.has(file))return cache.get(file).exports;
    const mod={exports:{}};cache.set(file,mod);
    // Gomoku is already isolated by CommonJS exports and per-runtime closure.
    // Compile in Node's native context: a separate VM changes typed-array/cache
    // costs enough to reverse the speed ranking seen in Chromium. Both revisions
    // use the same context; never mix native candidate and VM baseline timings.
    const code=source(file),fn=id==='gomoku'?vm.compileFunction(code,['require','module','exports'],{filename:file}):vm.runInContext('(function(require,module,exports){\n'+code+'\n})',scope,{filename:file});
    fn(request=>{if(!request.startsWith('.'))throw Error('基准只加载本地模块');let next=path.posix.join(path.posix.dirname(file),request);if(!path.posix.extname(next))next+='.js';return load(next);},mod,mod.exports);return mod.exports;
  }
  let E,A,searcher;
  if(id==='junqi'){
    for(const name of ['config','board-spec','game-state','rules','ai'])vm.runInContext(source('games/junqi/js/'+name+'.js'),scope,{filename:name+'.js'});
    E=scope.JunqiRules;A=scope.JunqiAI;
  }else{
    const base=id==='gomoku'?'games/gomoku/':'games/xiangqi/js/';
    E=load(base+'engine.js');A=load(base+'ai.js');if(id==='gomoku')searcher=A.createEngine();
  }
  const clone=value=>JSON.parse(JSON.stringify(value));
  async function search(game,budget,controls={}){
    const start=performance.now();let decision;
    if(id==='xiangqi')decision=await A.search(clone(game),{difficulty:'hard',...controls,timeLimitMs:budget,useWorker:false});
    else if(id==='gomoku')decision=await searcher.search({grid:clone(game.grid),piece:game.turn,rule:game.rule||'freestyle',difficulty:'sharp',budgetMs:budget,useBook:false,diagnostics:true,...(controls.forcingOptions?{forcingOptions:controls.forcingOptions}:{}),...(Number.isInteger(controls.maxDepth)?{maxDepth:controls.maxDepth}:{}),...(Number.isInteger(controls.maxNodes)?{maxNodes:controls.maxNodes}:{})});
    else{
      // 与浏览器Worker相同：搜索只接收公开投影；真实暗子仅由裁判规则结算。
      scope.JunqiConfig.aiTimeLimitMs=budget;
      const copy=clone(game);copy.difficulty='hard';
      if(typeof A.createRequest!=='function'||typeof A.decide!=='function')throw Error('军棋比较版本缺少公开请求API，拒绝用真实暗子代替');
      const request=A.createRequest(copy,copy.turn,copy.mode==='翻翻棋');
      const result=A.decide(request,{timeLimitMs:budget});
      decision={move:result.move,flipPosition:result.flipPosition,...result.metrics};
    }
    // 旧军棋只返回maxDepth配置，不能把上限冒充实际完成深度。
    return {decision,wallMs:Number((performance.now()-start).toFixed(2)),depth:Number.isFinite(decision?.depth)?decision.depth:Number.isFinite(decision?.completedDepth)?decision.completedDepth:null,nodes:decision?.nodes??0};
  }
  function apply(game,decision){
    const move=decision?.move;
    if(id==='gomoku'&&(move?.pass||decision?.source==='NO_LEGAL_MOVE'))return E.pass?E.pass(game):null;
    if(id==='junqi'&&decision?.flipPosition){
      if(game.mode!=='翻翻棋')return null;
      const next=clone(game),result=E.flipAt(next,decision.flipPosition);if(!result.ok)return null;
      next.replay.push({action:'flip',position:decision.flipPosition,ply:next.moveCount,turn:next.turn});
      next.moveCount++;next.round++;next.turn=next.turn==='red'?'blue':'red';E.checkVictory(next);return next;
    }
    if(!move)return null;
    if(id==='xiangqi')return E.applyMove({...game,history:game.history||[],moves:game.moves||[],halfmove:game.halfmove||0,winner:game.winner??null,reason:game.reason??null},move.from,move.to);
    if(id==='gomoku')return E.play(game,move.r,move.c);
    const next=clone(game),legal=E.moves(next,next.turn).find(m=>m.pieceId===move.pieceId&&m.from===move.from&&m.to===move.to);
    if(!legal)return null;const result=E.apply(next,legal);
    next.replay.push({action:legal.action,from:legal.from,to:legal.to,result:result.result,ply:next.moveCount,turn:next.turn});
    next.moveCount++;next.round++;next.turn=next.turn==='red'?'blue':'red';
    const victory=E.checkVictory(next);
    if(victory)next.result=victory;
    return next;
  }
  function initial(seed,mode='dark'){if(!Object.hasOwn(MODES,mode))throw Error('未知军棋模式');return id==='xiangqi'?E.createGame():id==='gomoku'?E.createGame(19):scope.JunqiState.createState(MODES[mode],'ai','hard',seed);}
  function outcome(game){
    if(id==='xiangqi')return game.status==='ended'?{winner:game.winner,reason:game.reason}:null;
    if(id==='gomoku')return game.gameOver?{winner:game.winner||null,reason:'five-or-full'}:null;
    if(game.result)return{winner:game.result.winner||null,reason:game.result.reason};
    if(!E.moves(game,game.turn).length&&!(game.mode==='翻翻棋'&&game.pieces.some(p=>p.alive&&!p.revealed)))return{winner:game.turn==='red'?'blue':'red',reason:'no-legal-move'};
    if(game.noCapturePlies>=100)return{winner:null,reason:'no-capture-limit'};return null;
  }
  function gomokuLegal(game){const moves=game.grid.flatMap((row,r)=>row.flatMap((v,c)=>v||E.isLegalMove&&!E.isLegalMove(game.grid,r,c,game.turn,game.rule)?[]:[{r,c}]));return !moves.length&&E.pass?.(game)?[{pass:true}]:moves;}
  return{search,apply,initial,outcome,fingerprints,verifyForcedLine:id==='gomoku'?(game,decision)=>Boolean(decision?.forcedLine&&A.verifyForcedLine(game.grid,game.turn,decision.forcedLine,{rule:game.rule||'freestyle'})):null,publicRequest:id==='junqi'?game=>A.createRequest(game,game.turn,game.mode==='翻翻棋'):null,reset(){searcher?.clear();},side:game=>game.turn,other:side=>id==='gomoku'?3-side:side==='red'?(id==='xiangqi'?'black':'blue'):'red',legal:game=>id==='xiangqi'?E.getLegalMoves(game.board,game.turn):id==='gomoku'?gomokuLegal(game):[...E.moves(game,game.turn),...(game.mode==='翻翻棋'?game.pieces.filter(p=>p.alive&&!p.revealed).map(p=>({flipPosition:p.position})):[])]};
}
const percentile=(values,p)=>values.length?values.slice().sort((a,b)=>a-b)[Math.ceil(p*values.length)-1]:0;
function summary(rows){const depths=rows.map(r=>r.depth).filter(Number.isFinite);return{cases:rows.length,passed:rows.filter(r=>r.pass).length,meanMs:Number((rows.reduce((s,r)=>s+r.wallMs,0)/Math.max(1,rows.length)).toFixed(2)),p95Ms:percentile(rows.map(r=>r.wallMs),.95),maxMs:Math.max(0,...rows.map(r=>r.wallMs)),meanDepth:depths.length?Number((depths.reduce((a,b)=>a+b,0)/depths.length).toFixed(2)):null};}
function readSuite(id,selection='core'){
  if(!IDS.includes(id)||!['core','holdout','strength','forcing','deep','all'].includes(selection)||['strength','forcing','deep'].includes(selection)&&id!=='gomoku')throw Error('未知题库');
  const core=require(path.join(ROOT,'games',id,'benchmarks/suite.cjs'));
  const names=selection==='all'?['core','holdout',...(id==='gomoku'?['strength','forcing','deep']:[])]:[selection];
  const selected=names.map(name=>({name,suite:name==='core'?core:require(path.join(ROOT,'games',id,'benchmarks',name==='strength'?'strength-20261102.cjs':name==='forcing'?'forcing-20261102.cjs':name==='deep'?'deep-forcing-20261103.cjs':'holdout.cjs'))}));
  const cases=selected.flatMap(({name,suite})=>suite.cases.map(item=>({...item,set:name})));
  if(new Set(cases.map(item=>item.id)).size!==cases.length)throw Error('题库ID重复');
  return{...core,cases,openings:selected.flatMap(({suite})=>suite.openings||[])};
}
async function tactics(id,rt,budget,selection='core'){
  const suite=readSuite(id,selection),rows=[];
  for(const item of suite.cases){
    rt.reset();const game=item.createGame(),result=await rt.search(game,budget),legal=!!rt.apply(game,result.decision);
    const candidateMoves=id==='gomoku'&&Array.isArray(result.decision?.candidateMoves)?result.decision.candidateMoves.map(({r,c})=>({r,c})):null;
    // Coverage is meaningful only with an independently specified answer set.
    // Old engines without diagnostics remain unknown, never an artificial miss.
    const expected=Array.isArray(item.expectedMoves)&&item.expectedMoves.length?item.expectedMoves:null;
    const candidateCovered=expected&&candidateMoves?expected.some(answer=>candidateMoves.some(move=>move.r===answer.r&&move.c===answer.c)):null;
    const known=Array.isArray(item.knownAnswers)&&item.knownAnswers.length?item.knownAnswers:null;
    const knownAnswerCovered=known&&candidateMoves?known.some(answer=>candidateMoves.some(move=>move.r===answer.r&&move.c===answer.c)):null;
    rows.push({id:item.id,name:item.name,set:item.set,partition:item.partition||item.set,pass:legal&&!!await item.accept(game,id==='junqi'?result.decision?.move:result.decision),legal,move:result.decision?.move||null,wallMs:result.wallMs,depth:result.depth,nodes:result.nodes,candidateMoves,candidateCovered,knownAnswerCovered,source:result.decision?.source??null,forcedLineVerified:result.decision?.forcedLine?rt.verifyForcedLine?.(game,result.decision)??null:null,tacticalDepth:result.decision?.tacticalDepth??null,forcingStages:result.decision?.forcingStages??null,forcingCacheHits:result.decision?.forcingCacheHits??null,opponentThreats:result.decision?.opponentThreats??null,protectedCandidates:result.decision?.protectedCandidates??null,refutedCandidates:result.decision?.refutedCandidates??null,mateProven:result.decision?.forcedWin===true,matePlies:result.decision?.matePlies??null});
  }
  const categories={};for(let i=0;i<rows.length;i++){const category=suite.cases[i].category||'tactical';(categories[category]??=[]).push(rows[i]);}
  const measured=rows.filter(row=>row.candidateCovered!==null);
  const knownRows=rows.filter(row=>row.knownAnswerCovered!==null),partitions={};for(const row of rows)(partitions[row.partition]??=[]).push(row);
  return{summary:summary(rows),candidateCoverage:{measured:measured.length,covered:measured.filter(row=>row.candidateCovered).length,missed:measured.filter(row=>!row.candidateCovered).map(row=>row.id),coveredButWrong:measured.filter(row=>row.candidateCovered&&!row.pass).map(row=>row.id)},knownAnswerCoverage:{note:'Known answers may omit other correct moves; a miss is not proof that every correct move was pruned.',measured:knownRows.length,covered:knownRows.filter(row=>row.knownAnswerCovered).length},partitions:Object.fromEntries(Object.entries(partitions).map(([key,value])=>[key,summary(value)])),categories:Object.fromEntries(Object.entries(categories).map(([key,value])=>[key,summary(value)])),sources:{...rt.fingerprints},cases:rows};
}
async function matches(id,current,baseline,{pairs,maxPlies,budget,rounds=1,seed=7001,mode='dark',openings=[]}){
  const games=[];
  for(let pair=0;pair<pairs;pair++){
    const curated=openings[pair];
    let opening=curated?curated.createGame():current.initial(seed+pair,mode);let rng=(seed+2000+pair)>>>0;
    const openingSource=curated?{type:'curated-position',id:curated.id,name:curated.name}:{type:'seeded-legal-opening',seed:seed+pair};
    // 固定合法开局，仅用来成对比较，不把它称作专业开局库。
    for(let n=0;!curated&&n<4+(pair%4)*2&&!current.outcome(opening);n++){
      const moves=current.legal(opening);rng=(Math.imul(rng,1664525)+1013904223)>>>0;
      const move=moves[rng%moves.length];if(!move)break;opening=current.apply(opening,move.flipPosition?{flipPosition:move.flipPosition}:{move});
    }
    for(let round=0;round<rounds;round++)for(const swap of round%2?[1,0]:[0,1]){
      current.reset();baseline.reset();let game=JSON.parse(JSON.stringify(opening)),plies=0,illegal=false;const candidateSide=swap?current.other(current.side(game)):current.side(game),samples=[],actions=[];
      while(!current.outcome(game)&&plies<maxPlies){
        const candidateTurn=current.side(game)===candidateSide,rt=candidateTurn?current:baseline;
        const result=await rt.search(game,budget);samples.push({candidate:candidateTurn,wallMs:result.wallMs,depth:result.depth,nodes:result.nodes,beliefSamples:result.decision?.beliefSamples??null,beliefValid:result.decision?.beliefValid??null,uniqueSamples:result.decision?.beliefUniqueSamples??null,constraintPruned:result.decision?.constraintPruned??null,constraintsLimited:result.decision?.constraintsLimited??null});
        const next=current.apply(game,result.decision);if(!next){illegal=true;break;}actions.push(result.decision.flipPosition?{action:'flip',position:result.decision.flipPosition}:result.decision.source==='NO_LEGAL_MOVE'?{pass:true}:{...result.decision.move});game=next;plies++;
      }
      const end=current.outcome(game),outcome=illegal?(current.side(game)===candidateSide?'illegal-loss':'illegal-win'):end?(end.winner===null?'draw':end.winner===candidateSide?'win':'loss'):'unfinished';
      games.push({pair,round,swap:!!swap,candidateSide,openingSource,opening:JSON.parse(JSON.stringify(opening)),actions,plies,outcome,reason:end?.reason||null,samples});
    }
  }
  const count=list=>({played:list.length,wins:list.filter(g=>g.outcome==='win').length,losses:list.filter(g=>g.outcome==='loss').length,draws:list.filter(g=>g.outcome==='draw').length,unfinished:list.filter(g=>g.outcome==='unfinished').length,illegal:list.filter(g=>g.outcome.startsWith('illegal')).length});
  const timing=candidate=>{const rows=games.flatMap(g=>g.samples).filter(s=>s.candidate===candidate);const result=summary(rows);delete result.passed;return result;};
  return{pairs,rounds,seed,mode:id==='junqi'?mode:null,...count(games),byRound:Array.from({length:rounds},(_,round)=>({round,...count(games.filter(g=>g.round===round))})),timing:{candidate:timing(true),baseline:timing(false)},games};
}
async function main(args){
  const options={game:'all',budget:150,pairs:0,maxPlies:60,rounds:1,seed:7001,mode:'dark',suite:'core',compare:null,output:null};
  for(let i=0;i<args.length;i+=2){const key={'--game':'game','--budget':'budget','--pairs':'pairs','--plies':'maxPlies','--rounds':'rounds','--seed':'seed','--mode':'mode','--suite':'suite','--compare':'compare','--output':'output'}[args[i]];if(!key||args[i+1]===undefined)throw Error('用法：node scripts/benchmark-ai.cjs [--game all|xiangqi|gomoku|junqi] [--suite core|holdout|strength|forcing|deep|all] [--budget 毫秒，五子棋10–15000，象棋10–10000，其余10–3000] [--compare Git版本] [--pairs 成对开局数] [--rounds 重复轮数] [--seed 开局种子] [--mode open|dark|flip|all] [--plies 半步上限] [--output JSON路径]');options[key]=['budget','pairs','maxPlies','rounds','seed'].includes(key)?Number(args[i+1]):args[i+1];}
  if(!(options.game==='all'||IDS.includes(options.game))||!['core','holdout','strength','forcing','deep','all'].includes(options.suite)||['strength','forcing','deep'].includes(options.suite)&&options.game!=='gomoku'||!Number.isInteger(options.budget)||options.budget<10||options.budget>(options.game==='gomoku'?15000:options.game==='xiangqi'?10000:3000)||!Number.isInteger(options.pairs)||options.pairs<0||options.pairs>20||!Number.isInteger(options.maxPlies)||options.maxPlies<1||options.maxPlies>300||!Number.isInteger(options.rounds)||options.rounds<1||options.rounds>10||!Number.isInteger(options.seed)||options.seed<0||options.seed>0xffffffff||!(options.mode==='all'||Object.hasOwn(MODES,options.mode))||options.pairs&&!options.compare)throw Error('基准参数无效');
  if(options.output){const output=path.resolve(ROOT,options.output);if(!output.startsWith(path.join(ROOT,'docs')+path.sep))throw Error('报告仅写入docs目录');}
  const os=require('node:os');
  const report={format:2,createdAt:new Date().toISOString(),node:process.version,platform:process.platform,cpu:os.cpus()[0]?.model,budgetMs:options.budget,maxPlies:options.maxPlies,rounds:options.rounds,seed:options.seed,junqiMode:options.mode,baseline:options.compare,harnessSources:{},note:'固定题及有限成对对局是诊断样本，不是棋力评级；截断记未决。重复轮次复用相同开局并交替先执行的执子顺序，不能当作独立开局。五子棋双方均原生CommonJS闭包，其他两款仍VM；Node含主线程让步成本，不等于Worker吞吐。军棋真实布局仅供开发裁判/重放，AI只接收公开请求；报告不可作为面向玩家的暗棋战报。',games:{}};
  const fingerprint=file=>{report.harnessSources[file]=crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT,file))).digest('hex');};
  fingerprint('scripts/benchmark-ai.cjs');
  for(const id of options.game==='all'?IDS:[options.game]){
    for(const name of fs.readdirSync(path.join(ROOT,'games',id,'benchmarks')).filter(name=>name.endsWith('.cjs')))fingerprint('games/'+id+'/benchmarks/'+name);
    report.suite=options.suite;
    const current=runtime(id),suite=readSuite(id,options.suite),matchOptions={...options,openings:suite.openings||[]},record=report.games[id]={candidate:await tactics(id,current,options.budget,options.suite)};
    if(options.compare){const baseline=runtime(id,options.compare);record.baseline=await tactics(id,baseline,options.budget,options.suite);if(options.pairs){
      if(id==='junqi'&&options.mode==='all'){record.matchesByMode={};for(const mode of Object.keys(MODES))record.matchesByMode[mode]=await matches(id,current,baseline,{...matchOptions,mode});}
      else record.matches=await matches(id,current,baseline,matchOptions);
    }}
    const compact=result=>result&&{played:result.played,wins:result.wins,losses:result.losses,draws:result.draws,unfinished:result.unfinished,illegal:result.illegal};
    console.log(id+': '+JSON.stringify({candidate:record.candidate.summary,baseline:record.baseline?.summary,matches:compact(record.matches),matchesByMode:record.matchesByMode&&Object.fromEntries(Object.entries(record.matchesByMode).map(([key,value])=>[key,compact(value)]))}));
  }
  if(options.output){const output=path.resolve(ROOT,options.output);if(!output.startsWith(path.join(ROOT,'docs')+path.sep))throw Error('报告仅写入docs目录');fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');}
  return report;
}
if(require.main===module)main(process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={runtime,tactics,matches,summary,readSuite,main};
