/* Original authored variations; a tree leaf alone never establishes a goal. */
(function(root,factory){
  'use strict';
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./puzzles.js'),require('./local-solver.js'));
  else root.GoPuzzleSession=factory(root.GoPuzzles,root.GoLocalSolver);
})(typeof globalThis!=='undefined'?globalThis:this,function(P,Local){
  'use strict';
  const VERSION=2,MAX_PATH=32,MAX_COUNT=1000000;
  const matches=(line,path)=>path.length<=line.moves.length&&path.every((move,i)=>line.moves[i]===move);
  const linesAt=(p,s)=>p.lines.filter(line=>matches(line,s.path));
  const stars=s=>s.hintLevel>=3||s.errors>1?1:s.hintLevel>=2||s.errors===1?2:3;
  function create(E,p){return{version:VERSION,puzzleId:p.id,puzzleVersion:p.version,game:P.makeGame(E,p),path:[],phase:'playing',errors:0,hintLevel:0,grade:null,stars:0,refutation:[],feedback:''};}
  function solved(E,p,s){
    if(!P.evaluate(E,p,s.game))return null;
    const authored=linesAt(p,s),grade=authored.some(line=>line.grade==='best')?'best':'valid';
    return{...s,phase:'solved',grade,stars:stars(s),refutation:[],feedback:grade==='valid'?'有效解，已完成目标；参考变化可能更简洁。':'成功，已按真实棋局完成题目目标。'};
  }
  function refute(E,p,s,move){
    const ref=p.refutations?.[move];
    if(!ref||s.path.length!==1||!Array.isArray(ref.moves)||!ref.goal)return null;
    let game=s.game;const original=game.board.slice(),captured=[];
    for(const reply of ref.moves){const next=reply===null?E.pass(game):E.play(game,reply);if(!next.ok)return null;captured.push(...next.captured);game=next.game;}
    if(Local.evaluateGoal(game,ref.goal,{initialBoard:original,capturedTargets:captured}).status!=='win')return null;
    return{...s,phase:'failed',errors:s.errors+1,refutation:ref.moves.slice(),feedback:ref.explanation||'对手存在已验证的反驳，请查看变化后重算。'};
  }
  function finishStep(E,p,s,move){
    const done=solved(E,p,s);if(done)return done;
    const following=linesAt(p,s).filter(line=>line.moves.length>s.path.length);
    if(following.length)return{...s,phase:s.game.turn===p.turn?'playing':'opponent',feedback:s.game.turn===p.turn?'对手已应手，请继续计算。':'对手将按题目变化应手；目标尚未完成。'};
    const failure=refute(E,p,s,move);if(failure)return failure;
    return{...s,phase:'unknown',feedback:'这条变化尚未验证，不计成功或错误；可以回到上一决策点重新计算。'};
  }
  function attempt(E,p,s,index){
    if(!s||s.puzzleId!==p.id||s.phase!=='playing'||s.game.turn!==p.turn||s.path.length>=MAX_PATH)return{ok:false,session:s,error:'当前不是你的解题回合。'};
    if(!Number.isInteger(index))return{ok:false,session:s,error:'请在空交叉点落子。'};
    const next=E.play(s.game,index);if(!next.ok)return{ok:false,session:s,error:next.error};
    const updated={...s,game:next.game,path:s.path.concat(index),refutation:[],feedback:'',grade:null,stars:0};
    return{ok:true,session:finishStep(E,p,updated,index)};
  }
  function opponent(E,p,s,requested){
    if(!s||s.puzzleId!==p.id||s.phase!=='opponent'||s.game.turn===p.turn)return{ok:false,session:s,error:'当前没有待执行的题目应手。'};
    const following=linesAt(p,s).filter(line=>line.moves.length>s.path.length);
    const move=requested===undefined?following[0]?.moves[s.path.length]:requested;
    if(!following.some(line=>line.moves[s.path.length]===move))return{ok:false,session:s,error:'题目没有验证这条应手。'};
    const next=move===null?E.pass(s.game):E.play(s.game,move);if(!next.ok)return{ok:false,session:s,error:next.error};
    return{ok:true,session:finishStep(E,p,{...s,game:next.game,path:s.path.concat(move),feedback:'',refutation:[]},move)};
  }
  function advanceOpponent(E,p,s){return opponent(E,p,s);}
  function useHint(s,level){const hintLevel=Math.max(s.hintLevel,Math.max(0,Math.min(3,Number.isInteger(level)?level:0))),next={...s,hintLevel};return s.phase==='solved'?{...next,stars:stars(next)}:next;}
  function hint(p,s,level){
    const following=linesAt(p,s).filter(line=>line.moves.length>s.path.length),line=following[0]?.moves.slice(s.path.length)||[];
    const points=[...new Set(following.map(item=>item.moves[s.path.length]).filter(i=>Number.isInteger(i)&&!s.game.board[i]))];
    if(level<=1)return{text:p.hints[0],points:[],line:[]};
    if(level===2){
      // Include neighboring alternatives, so the region is not an answer marker.
      const candidates=points.length?points.slice(0,2):[];
      const center=points[0]??p.targets[0]??Math.floor(s.game.board.length/2),size=p.size;
      const empties=s.game.board.map((value,i)=>({value,i,d:Math.abs(Math.floor(i/size)-Math.floor(center/size))+Math.abs(i%size-center%size)})).filter(x=>!x.value&&!candidates.includes(x.i)).sort((a,b)=>a.d-b.d||a.i-b.i);
      for(const item of empties){if(candidates.length>=3)break;candidates.push(item.i);}
      return{text:p.hints[1],points:candidates,line:[]};
    }
    return{text:p.hints[2],points,line};
  }
  function replay(E,p,path){
    let s=create(E,p);
    for(const move of path){const result=s.phase==='playing'?attempt(E,p,s,move):s.phase==='opponent'?opponent(E,p,s,move):null;if(!result?.ok)return null;s=result.session;}
    return s;
  }
  function undo(E,p,s){
    if(!s?.path.length)return null;
    // Remove the last player decision and any reply that followed it.
    let before=P.makeGame(E,p),last=0;
    for(let i=0;i<s.path.length;i++){if(before.turn===p.turn)last=i;const next=s.path[i]===null?E.pass(before):E.play(before,s.path[i]);if(!next.ok)return null;before=next.game;}
    const previous=replay(E,p,s.path.slice(0,last));
    return previous?{...previous,errors:s.errors,hintLevel:s.hintLevel,feedback:'已回到上一决策点；本次错误与已用提示仍保留。'}:null;
  }
  function serialize(s){return JSON.stringify({version:VERSION,puzzleId:s.puzzleId,puzzleVersion:s.puzzleVersion,path:s.path,errors:s.errors,hintLevel:s.hintLevel});}
  function restore(E,p,input){
    try{
      const raw=typeof input==='string'?JSON.parse(input):input;
      if(!raw||![1,VERSION].includes(raw.version)||raw.puzzleId!==p.id||raw.puzzleVersion!==p.version||!Array.isArray(raw.path)||raw.path.length>MAX_PATH||raw.path.some(i=>i!==null&&(!Number.isInteger(i)||i<0||i>=p.size*p.size))||!Number.isSafeInteger(raw.errors)||raw.errors<0||raw.errors>MAX_COUNT||!Number.isInteger(raw.hintLevel)||raw.hintLevel<0||raw.hintLevel>3)return null;
      const s=replay(E,p,raw.path);if(!s||raw.version===VERSION&&raw.errors<s.errors)return null;
      // v1 could call a now-proved refutation "unknown". Retain the legal path
      // and migrate its classification once; never trust a stored success flag.
      const errors=Math.max(raw.errors,s.errors),restored={...s,errors,hintLevel:raw.hintLevel,migratedErrors:errors-raw.errors};
      return restored.phase==='solved'?{...restored,stars:stars(restored)}:restored;
    }catch{return null;}
  }
  return Object.freeze({VERSION,create,attempt,advanceOpponent,useHint,hint,undo,serialize,restore});
});
