'use strict';
// Frozen formations selected from rules, before inspecting this round's AI.
// The oracle below has no dependency on production AI, ranking or evaluation.
const E=require('../engine.js');
const DIRS=[[1,0],[0,1],[1,1],[1,-1]],key=move=>move.r+','+move.c;
function makeGame({size=15,rule='freestyle',shape,other=[],attacker=1,turn=1}){
  const lists=[null,[],[]];lists[attacker]=shape.map(([r,c])=>[r,c]);lists[3-attacker]=other.map(([r,c])=>[r,c]);
  const occupied=new Set([...lists[1],...lists[2]].map(([r,c])=>r*size+c));
  const total=Math.max(lists[1].length,lists[2].length)+(turn===2?1:0),needed=[0,total,total-(turn===2?1:0)];
  for(let p=1;p<=2;p++)for(let r=0;lists[p].length<needed[p]&&r<size;r+=3)for(let c=0;lists[p].length<needed[p]&&c<size;c+=3){
    if(occupied.has(r*size+c))continue;lists[p].push([r,c]);occupied.add(r*size+c);
  }
  if(lists[1].length!==needed[1]||lists[2].length!==needed[2])throw Error('Fixture padding exhausted');
  let game=E.createGame(size,rule);
  for(let i=0;i<lists[1].length;i++)for(const p of [1,2])if(lists[p][i]){
    const[r,c]=lists[p][i];game=E.play(game,r,c);if(!game||game.gameOver)throw Error('Forcing fixture must have a legal nonterminal alternating history');
  }
  if(game.turn!==turn)throw Error('Wrong fixture side');return game;
}
function createOracle(grid,attacker,rule='freestyle',limit=250000){
  const board=grid.map(row=>row.slice()),n=board.length,defender=3-attacker,STOP=Symbol('oracle limit');let nodes=0;
  const inside=(r,c)=>r>=0&&r<n&&c>=0&&c<n;
  const legal=(r,c,p)=>inside(r,c)&&!board[r][c]&&(rule!=='renju'||p!==1||E.isLegalMove(board,r,c,p,rule));
  function winsAt(r,c,p){
    return DIRS.some(([dr,dc])=>{let count=1;for(const sign of [-1,1])for(let y=r+dr*sign,x=c+dc*sign;inside(y,x)&&board[y][x]===p;y+=dr*sign,x+=dc*sign)count++;return rule==='renju'&&p===1?count===5:count>=5;});
  }
  function wins(p){const out=[];for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(!board[r][c]&&winsAt(r,c,p))out.push({r,c});return out;}
  function available(p){const out=[];for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(legal(r,c,p))out.push({r,c});return out;}
  function newWinningPoints(move,p){
    const out=new Map();
    for(const[dr,dc]of DIRS)for(let offset=-4;offset<=0;offset++){
      const y=move.r+dr*offset,x=move.c+dc*offset;if(!inside(y,x)||!inside(y+4*dr,x+4*dc))continue;
      let own=0,hole=null,blocked=false;
      for(let i=0;i<5;i++){const r=y+i*dr,c=x+i*dc,q=board[r][c];if(q===p)own++;else if(!q&&!hole)hole={r,c};else{blocked=true;break;}}
      if(!blocked&&own===4&&hole&&winsAt(hole.r,hole.c,p))out.set(key(hole),hole);
    }
    return [...out.values()];
  }
  function leafAttack(enemyWins){
    const immediate=wins(attacker);if(immediate.length)return{move:immediate[0]};
    if(enemyWins.length>1)return null;
    // A defender's existing single winning point must be occupied. Placing an
    // attacking stone cannot create a new defender five somewhere else.
    const candidates=enemyWins.length?enemyWins:available(attacker);
    for(const move of candidates){
      if(++nodes>limit)throw STOP;if(!legal(move.r,move.c,attacker))continue;
      board[move.r][move.c]=attacker;
      try{
        if(winsAt(move.r,move.c,attacker))return{move};
        const points=newWinningPoints(move,attacker);
        if(points.length>=2)return{move,winningPoints:points};
        if(points.length===1&&!legal(points[0].r,points[0].c,defender))return{move,winningPoints:points};
      }finally{board[move.r][move.c]=0;}
    }
    return null;
  }
  function root(move){
    if(++nodes>limit)throw STOP;if(!move||!legal(move.r,move.c,attacker))return null;
    board[move.r][move.c]=attacker;
    try{
      if(winsAt(move.r,move.c,attacker))return{move:{...move}};
      const enemyWins=wins(defender);if(enemyWins.length)return null;
      const threats=wins(attacker);
      if(threats.length>=2)return{move:{...move},winningPoints:threats};
      if(threats.length===1){
        const reply=threats[0];if(!legal(reply.r,reply.c,defender))return{move:{...move},winningPoints:threats};
        board[reply.r][reply.c]=defender;
        try{const child=leafAttack(wins(defender));return child?{move:{...move},reply,child}:null;}finally{board[reply.r][reply.c]=0;}
      }
      const replies=[];
      for(const reply of available(defender)){
        if(++nodes>limit)throw STOP;board[reply.r][reply.c]=defender;
        try{
          if(winsAt(reply.r,reply.c,defender))return null;
          const child=leafAttack(wins(defender));if(!child)return null;
          replies.push({reply,child});
        }finally{board[reply.r][reply.c]=0;}
      }
      if(!replies.length){const child=leafAttack([]);return child?{move:{...move},pass:child}:null;}
      return{move:{...move},replies};
    }finally{board[move.r][move.c]=0;}
  }
  return{
    prove(move){try{const proof=root(move);return{status:proof?'proved':'refuted',proof,nodes};}catch(error){if(error!==STOP)throw error;return{status:'unknown',proof:null,nodes};}},
    winningMoves:p=>wins(p)
  };
}
const cache=new Map();
function proveRoot(grid,attacker,move,rule='freestyle'){
  const fingerprint=rule+'|'+attacker+'|'+key(move)+'|'+grid.map(row=>row.join('')).join('');
  if(cache.has(fingerprint))return structuredClone(cache.get(fingerprint));
  const result=createOracle(grid,attacker,rule).prove(move);if(cache.size>=80)cache.delete(cache.keys().next().value);cache.set(fingerprint,result);return structuredClone(result);
}
// Each mixed formation uses different offsets/axes, rather than reusing one
// mother position under rotations. Padding only supplies legal alternate turns.
const SPECS=Object.freeze([
  {id:'forcing-mixed-diagonal-attack',name:'9路直三与斜断三：全防守递归计划',size:9,shape:[[4,3],[4,5],[2,2],[5,5]],root:{r:4,c:4}},
  {id:'forcing-long-gap-attack',name:'9路长侧断三与反斜：全防守递归计划',size:9,shape:[[1,4],[3,4],[2,6],[5,3]],root:{r:4,c:4}},
  {id:'forcing-offcenter-attack',name:'15路偏心直斜组合：递归攻守转换',size:15,shape:[[6,2],[6,5],[5,3],[7,5]],root:{r:6,c:4}},
  {id:'forcing-renju-white-attack',name:'禁手白方混向三：枚举黑方所有合法应对',size:15,rule:'renju',attacker:2,turn:2,shape:[[7,9],[9,7],[7,8],[10,8]],root:{r:8,c:8}},
  {id:'forcing-mixed-diagonal-defense',name:'9路对手直三斜断三：先拆已证明强制计划',size:9,attacker:2,shape:[[4,3],[4,5],[2,2],[5,5]],root:{r:4,c:4},defense:true},
  {id:'forcing-long-gap-defense',name:'15路非中央长侧断三：保护防守候选',size:15,attacker:2,shape:[[2,7],[4,7],[3,9],[6,6]],root:{r:5,c:7},defense:true},
  {id:'forcing-renju-quiet-defense',name:'19路禁手黑方：拆白方直斜双计划',size:19,rule:'renju',attacker:2,shape:[[10,12],[12,10],[10,11],[13,11]],root:{r:11,c:11},defense:true},
  {id:'forcing-counter-four-decoy',name:'安静双三诱饵：远端活三可以反先',size:15,shape:[[6,2],[6,5],[5,3],[7,5]],other:[[11,8],[11,9],[11,10]],root:{r:6,c:4},counter:true},
  {id:'forcing-edge-false-three',name:'边界假双三：不能把单端四当双成五',size:9,shape:[[1,3],[1,5],[0,4],[3,4]],other:[[6,2],[6,3],[6,4]],root:{r:1,c:4},counter:true},
  // Untouched holdout: not disclosed to the search implementation agent and
  // not used to change its candidate generation, parameters or root choices.
  {id:'forcing-holdout-triple-axes',name:'留出13路三轴安静计划：不同断点同时成势',partition:'holdout',size:13,shape:[[6,5],[6,7],[3,6],[5,6],[5,5],[8,8]],other:[[0,1],[1,11],[4,0],[9,12],[11,2],[12,10]],root:{r:6,c:6}},
  {id:'forcing-holdout-offcenter-defense',name:'留出19路偏心三轴：孤立己子中保护防点',partition:'holdout',size:19,attacker:2,shape:[[12,2],[12,4],[11,6],[14,3],[10,5],[13,5]],other:[[0,1],[3,17],[17,2],[16,18],[1,13],[6,0]],root:{r:12,c:5},defense:true},
  {id:'forcing-holdout-triple-counterplay',name:'留出13路三轴诱饵：先防另一翼纵向反先',partition:'holdout',size:13,shape:[[8,2],[8,4],[7,5],[10,5],[7,4],[9,6]],other:[[2,10],[3,10],[4,10],[0,0],[12,0],[12,12]],root:{r:8,c:5},counter:true}
]);
function counterSafe(game,decision){
  const next=decision?.move&&E.play(game,decision.move.r,decision.move.c);if(!next)return false;if(next.gameOver)return next.winner===game.turn;
  const oracle=createOracle(next.grid,next.turn,next.rule);
  for(let r=0;r<next.size;r++)for(let c=0;c<next.size;c++)if(!next.grid[r][c]){
    const analysis=E.analyzeMove(next.grid,r,c,next.turn,next.rule);if(!analysis.legal)continue;if(analysis.winningCells.length)return false;
    const board=next.grid.map(row=>row.slice());board[r][c]=next.turn;
    const after=createOracle(board,next.turn,next.rule),wins=after.winningMoves(next.turn),counter=after.winningMoves(game.turn);
    if(wins.length>=2&&!counter.length)return false;
  }
  return !oracle.winningMoves(next.turn).length;
}
const cases=Object.freeze(SPECS.map(spec=>({
  id:spec.id,name:spec.name,partition:spec.partition??'development',category:spec.counter?'counterplay':spec.defense?'forcing-defense':'recursive-vct',
  createGame:()=>makeGame(spec),knownAnswers:spec.counter?[]:[{...spec.root}],
  validate(game){const result=proveRoot(game.grid,spec.attacker??1,spec.root,game.rule);return!game.gameOver&&result.status===(spec.counter?'refuted':'proved');},
  accept(game,decision){
    if(spec.counter)return counterSafe(game,decision);
    if(!decision?.move)return false;
    if(!spec.defense)return proveRoot(game.grid,game.turn,decision.move,game.rule).status==='proved';
    const next=E.play(game,decision.move.r,decision.move.c);if(!next)return false;if(next.gameOver)return next.winner===game.turn;
    return!createOracle(next.grid,next.turn,next.rule).winningMoves(next.turn).length&&proveRoot(next.grid,next.turn,spec.root,next.rule).status==='refuted';
  }
})));
// Paired play uses seeded middlegames rather than starting from a certified
// winning root. Selection reads only shared rules, never either AI's answers.
const MATCH_SPECS=Object.freeze([
  {id:'middle-15-free-1207',size:15,rule:'freestyle',seed:1207,plies:18},
  {id:'middle-19-free-2209',size:19,rule:'freestyle',seed:2209,plies:22},
  {id:'middle-15-renju-3209',size:15,rule:'renju',seed:3209,plies:18},
  {id:'middle-19-renju-4211',size:19,rule:'renju',seed:4211,plies:22}
]);
function makeMiddle(spec){
  let game=E.createGame(spec.size,spec.rule),seed=spec.seed>>>0;const center=Math.floor(spec.size/2);
  const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
  for(let ply=0;ply<spec.plies;ply++){
    let selected=null;
    for(let attempt=0;attempt<2000;attempt++){
      const r=center+next()%9-4,c=center+next()%9-4,child=E.play(game,r,c);if(!child||child.gameOver)continue;
      if(createOracle(child.grid,1,spec.rule).winningMoves(1).length||createOracle(child.grid,2,spec.rule).winningMoves(2).length)continue;
      selected=child;break;
    }
    if(!selected)throw Error('Seeded middlegame generation exhausted');game=selected;
  }
  return game;
}
const openings=MATCH_SPECS.map(spec=>({id:spec.id,name:`${spec.size}路${spec.rule==='renju'?'禁手':'自由'}种子中盘 ${spec.seed}`,createGame:()=>makeMiddle(spec)}));
module.exports={cases,openings,SPECS,MATCH_SPECS,makeMiddle,makeGame,createOracle,proveRoot,counterSafe};
