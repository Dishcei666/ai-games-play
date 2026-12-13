'use strict';
// Developer-only, deterministic piece/turn schedules. Both versions use the
// current unchanged rules/session as referee; Git source is never copied to dist.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),cp=require('node:child_process'),crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');
const ROOT=path.resolve(__dirname,'..'),E=require('../games/tetris/js/engine.js'),S=require('../games/tetris/js/session.js');
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const file='games/tetris/js/ai.js',LEVELS=['easy','medium','hard'];
function runtime(revision=null){
  if(revision&&!/^[a-zA-Z0-9_][a-zA-Z0-9_./-]*$/.test(revision))throw Error('Git比较引用无效');
  const text=revision?cp.execFileSync('git',['show',revision+':'+file],{cwd:ROOT,encoding:'utf8',maxBuffer:4e6,windowsHide:true}):fs.readFileSync(path.join(ROOT,file),'utf8');
  const scope={TetrisEngine:E,performance};scope.globalThis=scope;vm.createContext(scope);vm.runInContext(text,scope,{filename:file});
  if(typeof scope.TetrisAI?.plan!=='function')throw Error('AI模块接口无效');
  return{plan:scope.TetrisAI.plan,source:{revision:revision||'working-tree',sha256:sha(text)}};
}
function publicBattle(state,index){const opponent=state.games[1-index];return{pendingCount:state.pending[index].length,opponent:{board:Array.from({length:E.HEIGHT},(_,y)=>y<E.HIDDEN?Array(E.WIDTH).fill(0):opponent.board[y].slice()),combo:opponent.combo,backToBack:opponent.backToBack,pendingCount:state.pending[1-index].length}};}
function execute(game,decision){
  if(!decision||!Array.isArray(decision.actions)||!decision.actions.length||decision.actions.at(-1).type!=='hardDrop')throw Error('AI未返回合法落锁计划');
  let next=game,holds=0;
  for(const action of decision.actions){
    const before=next;
    if(action.type==='move')next=E.move(next,action.dx);
    else if(action.type==='rotate')next=E.rotate(next,action.direction);
    else if(action.type==='softDrop')next=E.softDrop(next);
    else if(action.type==='hold'){next=E.hold(next);holds++;}
    else if(action.type==='hardDrop')next=E.hardDrop(next);
    else throw Error('未知AI动作');
    if(next===before||next.pieces>game.pieces+1||holds>1)throw Error('AI返回被阻挡、过期或多次落锁的动作');
  }
  if(next.pieces!==game.pieces+1||!E.validateGame(next))throw Error('AI计划未完成一枚合法落锁');
  return next;
}
function holes(board){let result=0;for(let x=0;x<E.WIDTH;x++){let block=false;for(let y=0;y<E.HEIGHT;y++){if(board[y][x])block=true;else if(block)result++;}}return result;}
const percentile=(values,p)=>values.length?values.slice().sort((a,b)=>a-b)[Math.max(0,Math.ceil(values.length*p)-1)]:0;
const number=v=>Number(v.toFixed(3));
function timings(samples){return{decisions:samples.length,meanMs:number(samples.reduce((a,s)=>a+s.ms,0)/Math.max(1,samples.length)),p95Ms:number(percentile(samples.map(s=>s.ms),.95)),maxMs:number(Math.max(0,...samples.map(s=>s.ms))),meanNodes:number(samples.reduce((a,s)=>a+s.nodes,0)/Math.max(1,samples.length)),holds:samples.filter(s=>s.hold).length,lookahead:samples.filter(s=>s.lookahead).length,strategies:Object.fromEntries(['steady','attack','cancel','survive'].map(mode=>[mode,samples.filter(s=>s.strategy===mode).length]))};}
function decide(rt,game,difficulty,budget,battle){const start=performance.now(),decision=rt.plan(game,{difficulty,...(budget?{timeLimitMs:budget}:{}),...(battle?{battle}:{} )});return{decision,sample:{ms:performance.now()-start,nodes:decision.nodes||0,hold:decision.actions?.some(a=>a.type==='hold')||false,lookahead:!!decision.lookahead,strategy:decision.strategy||null}};}
function longGame(rt,{seed,difficulty,pieces,budget}){
  let game=E.createGame({seed}),peakHoles=0,sumHoles=0,attacks=0;const samples=[],trace=crypto.createHash('sha256');
  for(let count=0;count<pieces&&game.status==='playing';count++){
    const {decision,sample}=decide(rt,game,difficulty,budget);game=execute(game,decision);samples.push(sample);trace.update(JSON.stringify(decision.actions));
    const h=holes(game.board);sumHoles+=h;peakHoles=Math.max(peakHoles,h);attacks+=game.lastEvent.attack;
  }
  return{seed,difficulty,ended:game.status==='ended',pieces:game.pieces,lines:game.lines,score:game.score,attacks,finalHoles:holes(game.board),meanHoles:number(sumHoles/Math.max(1,samples.length)),peakHoles,traceSha256:trace.digest('hex'),finalBoardSha256:sha(JSON.stringify(game.board)),timing:timings(samples)};
}
function match(candidate,baseline,{seed,difficulty,plies,budget,candidateSide=0}){
  let state=S.start(S.create({mode:'versus',opponent:'local',difficulty,seed})),illegal=null;
  const samples=[[],[]],trace=crypto.createHash('sha256');let ply=0;
  for(;ply<plies&&state.status==='playing';ply++){
    const index=ply%2,rt=index===candidateSide?candidate:baseline;
    const {decision,sample}=decide(rt,state.games[index],difficulty,budget,publicBattle(state,index));
    try{
      execute(state.games[index],decision); // Independently reject a no-op/stale path.
      for(const action of decision.actions)state=S.act(state,index,action);
      if(!S.validate(state))throw Error('会话结算产生无效状态');
    }catch(error){illegal={side:index,message:error.message};break;}
    samples[index].push(sample);trace.update(JSON.stringify({index,actions:decision.actions}));
    // Equal one-block turn schedule, independent of UI's difficulty-specific pace.
    // A 100ms rules tick preserves natural gravity and simultaneous-lock handling.
    state=S.advance(state,100);
  }
  const outcome=illegal?(illegal.side===candidateSide?'illegal-loss':'illegal-win'):state.status==='ended'?(state.winner===null?'draw':state.winner===candidateSide?'win':'loss'):'unfinished';
  return{seed,difficulty,candidateSide,plies:ply,outcome,reason:state.reason,illegal,lines:state.games.map(g=>g.lines),pieces:state.games.map(g=>g.pieces),sent:state.sent,pending:state.pending.map(q=>q.length),finalHoles:state.games.map(g=>holes(g.board)),traceSha256:trace.digest('hex'),timing:{candidate:timings(samples[candidateSide]),baseline:timings(samples[1-candidateSide])}};
}
function summaryLong(rows){return{games:rows.length,ended:rows.filter(g=>g.ended).length,meanLines:number(rows.reduce((n,g)=>n+g.lines,0)/Math.max(1,rows.length)),meanPieces:number(rows.reduce((n,g)=>n+g.pieces,0)/Math.max(1,rows.length)),meanScore:number(rows.reduce((n,g)=>n+g.score,0)/Math.max(1,rows.length)),meanAttacks:number(rows.reduce((n,g)=>n+g.attacks,0)/Math.max(1,rows.length)),meanFinalHoles:number(rows.reduce((n,g)=>n+g.finalHoles,0)/Math.max(1,rows.length)),holds:rows.reduce((n,g)=>n+g.timing.holds,0),decisions:rows.reduce((n,g)=>n+g.timing.decisions,0),maxMs:Math.max(0,...rows.map(g=>g.timing.maxMs))};}
function summaryMatches(rows){return{games:rows.length,wins:rows.filter(g=>g.outcome==='win').length,losses:rows.filter(g=>g.outcome==='loss').length,draws:rows.filter(g=>g.outcome==='draw').length,unfinished:rows.filter(g=>g.outcome==='unfinished').length,illegal:rows.filter(g=>g.illegal).length};}
function main(args=[]){
  const o={mode:'all',seed:11001,seeds:8,pieces:400,pairs:6,rounds:1,plies:500,levels:'easy,medium,hard',budget:null,compare:null,output:null};
  const names={'--mode':'mode','--seed':'seed','--seeds':'seeds','--pieces':'pieces','--pairs':'pairs','--rounds':'rounds','--plies':'plies','--levels':'levels','--budget':'budget','--compare':'compare','--output':'output'};
  for(let i=0;i<args.length;i+=2){const key=names[args[i]],v=args[i+1];if(!key||v===undefined)throw Error('参数须为 --mode all|long|battle --seed N --seeds N --pieces N --pairs N --rounds N --plies N --levels easy,medium,hard --budget ms --compare Git版本 --output docs/报告.json');o[key]=['seed','seeds','pieces','pairs','rounds','plies','budget'].includes(key)?Number(v):v;}
  const bounded=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;
  const levels=o.levels.split(',');
  if(!['all','long','battle'].includes(o.mode)||!bounded(o.seed,0,0xffffffff)||!bounded(o.seeds,1,32)||!bounded(o.pieces,1,2000)||!bounded(o.pairs,1,32)||!bounded(o.rounds,1,5)||!bounded(o.plies,1,4000)||o.budget!==null&&!bounded(o.budget,1,100)||!levels.length||new Set(levels).size!==levels.length||levels.some(level=>!LEVELS.includes(level))||o.mode!=='long'&&!o.compare)throw Error('基准参数无效；攻防对照必须提供 --compare');
  let output=null;if(o.output){output=path.resolve(ROOT,o.output);if(!output.startsWith(path.join(ROOT,'docs')+path.sep))throw Error('报告仅写入docs');}
  const candidate=runtime(),baseline=o.compare?runtime(o.compare):null;
  const report={format:1,createdAt:new Date().toISOString(),node:process.version,cpu:require('node:os').cpus()[0]?.model,options:o,sources:{candidate:candidate.source,baseline:baseline?.source||null,engine:sha(fs.readFileSync(path.join(ROOT,'games/tetris/js/engine.js'))),session:sha(fs.readFileSync(path.join(ROOT,'games/tetris/js/session.js'))),harness:sha(fs.readFileSync(__filename))},note:'固定种子、等时间/节点配置、先后手交换。长局上限不是存活证明；攻防截断为未决，不计和棋。攻防每侧每次放一块并间隔100ms规则tick，消除UI思考间隔差异；不是专业评级。仅雷达数量公开，AI不得读取未来垃圾孔位、真实袋或种子。时间受机器负载影响，重复轮次复用种子不是独立开局。',long:{},battle:{}};
  // Warm up outside the measured rows, with a disjoint seed.
  for(const rt of [candidate,baseline].filter(Boolean))for(const difficulty of levels)longGame(rt,{seed:(o.seed+900000)>>>0,difficulty,pieces:8,budget:o.budget});
  for(const difficulty of levels){
    if(o.mode!=='battle'){
      const rows={candidate:[],baseline:[]};
      for(let round=0;round<o.rounds;round++)for(let n=0;n<o.seeds;n++)for(const [name,rt] of (n+round)%2?[['baseline',baseline],['candidate',candidate]]:[['candidate',candidate],['baseline',baseline]])if(rt)rows[name].push({round,...longGame(rt,{seed:(o.seed+n)>>>0,difficulty,pieces:o.pieces,budget:o.budget})});
      report.long[difficulty]={candidate:{summary:summaryLong(rows.candidate),games:rows.candidate},baseline:baseline?{summary:summaryLong(rows.baseline),games:rows.baseline}:null};
      console.log('long '+difficulty+': '+JSON.stringify({candidate:report.long[difficulty].candidate.summary,baseline:report.long[difficulty].baseline?.summary}));
    }
    if(o.mode!=='long'){
      const rows=[];for(let round=0;round<o.rounds;round++)for(let n=0;n<o.pairs;n++)for(const candidateSide of (n+round)%2?[1,0]:[0,1])rows.push({round,...match(candidate,baseline,{seed:(o.seed+n)>>>0,difficulty,plies:o.plies,budget:o.budget,candidateSide})});
      report.battle[difficulty]={summary:summaryMatches(rows),games:rows};console.log('battle '+difficulty+': '+JSON.stringify(report.battle[difficulty].summary));
    }
  }
  if(output)fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');return report;
}
if(require.main===module){try{main(process.argv.slice(2));}catch(error){console.error(error.message);process.exitCode=1;}}
module.exports={runtime,execute,publicBattle,longGame,match,timings,summaryLong,summaryMatches,main};
