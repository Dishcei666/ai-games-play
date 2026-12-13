'use strict';
const assert=require('node:assert/strict'),E=require('../js/engine.js');
const id=(q,r)=>E.at(q,r),empty=()=>new Array(121).fill(0);
assert.equal(E.nodes.length,121);assert.equal(new Set(E.nodes.map(n=>n.q+','+n.r)).size,121);assert.equal(E.home(1).length,10);assert.equal(E.home(2).length,10);
let game=E.createGame();assert.equal(game.board.filter(v=>v===1).length,10);assert.equal(game.board.filter(v=>v===2).length,10);assert.equal(E.legalMoves(game.board,1).length,14);
for(const side of[1,2])for(const move of E.legalMoves(game.board,side))assert(E.validatePath(game.board,side,move.path));
{
  const b=empty();b[id(0,0)]=1;
  const moves=E.getLegalMovesFrom(b,id(0,0));assert.equal(moves.length,6);assert(moves.every(m=>m.kind==='step'));assert.equal(E.validatePath(b,1,[id(0,0),id(1,0),id(2,0)]),false);
  assert.equal(E.validatePath(b,0,[id(1,1),id(1,2)]),false);assert.equal(E.getLegalMovesFrom(b,-1).length,0);
}
{
  const b=empty();b[id(0,0)]=1;b[id(1,0)]=2;b[id(2,1)]=1;
  const move=E.getLegalMovesFrom(b,id(0,0)).find(m=>m.to===id(2,2));assert(move);assert.deepEqual(move.path,[id(0,0),id(2,0),id(2,2)]);assert(E.validatePath(b,1,move.path));
  const immediate=E.continuations(b,1,[id(0,0)]);assert(immediate.some(m=>m.to===id(2,0)));assert(!immediate.some(m=>m.to===id(2,2)),'Interactive next dots are one hop only');
  assert(E.continuations(b,1,[id(0,0),id(2,0)]).some(m=>m.to===id(2,2)));
  assert(!E.validatePath(b,1,[id(0,0),id(2,0),id(0,0)]),'No loop in one turn');
  const after=E.applyBoard(b,move);assert.equal(after[id(1,0)],2);assert.equal(after[id(2,1)],1,'Jumps never capture');assert.equal(after.filter(Boolean).length,3);
}
{
  const b=empty(),from=id(-3,4),to=id(-3,5),back=[from,to];b[from]=1;
  assert(E.validatePath(b,1,back),'The new rule allows returning to your start camp');
  assert(E.getLegalMovesFrom(b,from,1).some(move=>move.to===to));
  assert(E.continuations(b,1,[from]).some(move=>move.to===to));
  assert(!E.validatePath(b,1,back,E.LEGACY_RULE_VERSION),'Legacy saves keep the original home-camp restriction');
  assert(!E.getLegalMovesFrom(b,from,1,E.LEGACY_RULE_VERSION).some(move=>move.to===to));
  assert(!E.continuations(b,1,[from],E.LEGACY_RULE_VERSION).some(move=>move.to===to));
  b.fill(0);b[id(3,-5)]=1;assert(!E.validatePath(b,1,[id(3,-5),id(3,-4)]),'Cannot leave goal');
  b.fill(0);b[id(2,-4)]=1;b[id(2,-5)]=2;b[id(1,-5)]=2;
  const into=[id(2,-4),id(2,-6)],out=id(0,-4);
  assert(E.validatePath(b,1,into));
  assert(!E.validatePath(b,1,[...into,out]),'Entering the goal locks it for the remaining jumps of the same turn');
  assert(!E.continuations(b,1,into).some(move=>move.to===out));
  const sideCorner=E.nodes.find(n=>n.q>4);b.fill(0);b[sideCorner.id]=1;assert(E.getLegalMovesFrom(b,sideCorner.id).length,'Four unused star points are traversable');
}
{
  const before=JSON.stringify(game),move=E.legalMoves(game.board,game.turn)[0],next=E.play(game,move);assert.equal(JSON.stringify(game),before);assert.equal(next.turn,2);assert.equal(next.moves.length,1);assert.equal(E.play(game,{...move,to:move.from}),null);game=next;
  const meta={mode:'ai',playerSide:1,difficulty:'hard',elapsed:3456,paused:true,id:'one'};const save=E.serializeState(game,meta),restored=E.deserializeState(save);assert.deepEqual(restored.game,game);assert.deepEqual(restored.meta,meta);assert.deepEqual(E.undo(game),E.createGame());
  assert.equal(E.deserializeState(E.serializeState(game,{...meta,difficulty:'master'})).meta.difficulty,'master');
  for(const edit of[d=>d.version=2,d=>d.ruleVersion='other',d=>delete d.first,d=>delete d.moves,d=>d.elapsed=-1,d=>d.paused='yes',d=>d.playerSide=3,d=>d.difficulty='unknown',d=>d.moves[0].path.push(d.moves[0].from),d=>d.moves[0].side=2,d=>d.reason='goal']){const d=JSON.parse(save);edit(d);assert.throws(()=>E.deserializeState(JSON.stringify(d)));}
  const ended=E.forfeit(game);assert.equal(ended.winner,1);assert.equal(ended.reason,'resign');assert.deepEqual(E.deserializeState(E.serializeState(ended,meta)).game,ended);assert.equal(E.play(ended,move),null);assert.equal(E.forfeit(ended),null);
}
{
  const b=empty();for(const g of E.goal(1))b[g]=1;const target=E.goal(1).find(g=>E.nodes[g].r===-5),n=E.nodes[target],from=id(n.q,n.r+1);b[target]=0;b[from]=1;for(const h of E.home(1))if(!b[h])b[h]=2;
  const custom={...E.createGame(),board:b},move={from,to:target,path:[from,target]},won=E.play(custom,move);assert(won);assert.equal(won.winner,1);assert.equal(won.reason,'goal');assert.equal(won.status,'won');
}
{
  const first=2,from=id(2,-4),target=id(2,-5),camp=E.goal(1);
  let current=E.createGame({first});
  assert.equal(E.goalResult(current.board,1),null,'A full enemy camp with no friendly marble does not win');
  const step=(q,r,nq,nr)=>{
    const start=id(q,r),to=id(nq,nr);
    const next=E.play(current,{from:start,to,path:[start,to]});
    assert(next,`Illegal fixture step ${q},${r} → ${nq},${nr}`);
    current=next;
  };
  step(2,-5,1,-4);
  const route=[[-2,5],[-2,4],[-2,3],[-2,2],[-2,1],[-2,0],[-1,-1],[0,-2],[1,-3],[2,-4],[2,-5]];
  for(let i=1;i<route.length;i++){
    step(...route[i-1],...route[i]);
    if(i<route.length-1)step(i%2, -4, (i+1)%2, -4);
  }
  assert.equal(current.winner,1);
  assert.equal(current.reason,'anti-block');
  assert.equal(camp.filter(id=>current.board[id]===1).length,1,'Even one friendly marble can break a camp block');
  assert.deepEqual(E.deserializeState(E.serializeState(current)).game,current,'A genuine anti-block win survives save/replay');
  const legacy=E.replay(first,current.moves,E.LEGACY_RULE_VERSION);
  assert.equal(legacy.status,'playing','The same recorded sequence was still unfinished under old rules');
  assert.equal(E.goalResult(current.board,1,E.LEGACY_RULE_VERSION),null);
  const before=E.undo(current);
  assert.equal(before.board[from],1);assert.equal(before.board[target],0);assert.equal(before.status,'playing');
}
{
  const board=empty(),camp=E.goal(1),target=id(2,-5),from=id(2,-4);
  for(const hole of camp)board[hole]=2;
  board[camp[0]]=1;board[target]=0;board[from]=2;
  assert.equal(E.goalResult(board,1),null,'A single unfilled hole prevents the win');
  const game={...E.createGame({first:2}),board},move={from,to:target,path:[from,target]};
  const won=E.play(game,move);
  assert.equal(won.winner,1,'Blue returning to its start camp can complete red’s anti-block win');
  assert.equal(won.reason,'anti-block');assert.equal(won.status,'won');
  assert.equal(E.play({...game,ruleVersion:E.LEGACY_RULE_VERSION},move),null);
}
{
  let current=E.createGame();
  const backAndForth=[[-3,5,-3,4],[2,-5,2,-4],[-3,4,-3,5],[2,-4,2,-5]];
  for(const [q,r,nq,nr] of [...backAndForth,...backAndForth]){
    const from=id(q,r),to=id(nq,nr);
    current=E.play(current,{from,to,path:[from,to]});assert(current);
  }
  assert.equal(current.reason,'repetition','Repetition protection also applies to newly legal home returns');
}
{
  const legacyRule=E.LEGACY_RULE_VERSION;
  let current=E.createGame({ruleVersion:legacyRule}),seed=30461;
  assert.equal(E.moveLimit(),600);assert.equal(E.moveLimit(legacyRule),1200);
  for(let ply=0;ply<1200;ply++){
    assert.equal(current.status,'playing');
    const moves=E.legalMoves(current.board,current.turn,legacyRule);
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    current=E.play(current,moves[seed%moves.length]);assert(current);
    if(ply===599){
      const restored=E.deserializeState(E.serializeState(current)).game;
      assert.equal(restored.ruleVersion,legacyRule);assert.equal(restored.status,'playing');assert.equal(restored.moves.length,600);
      const newGame=E.replay(current.first,current.moves);
      assert.equal(newGame.status,'draw');assert.equal(newGame.reason,'move-limit');
    }
  }
  assert.equal(current.reason,'move-limit');assert.equal(current.moves.length,1200);
  assert.deepEqual(E.deserializeState(E.serializeState(current)).game,current);
  assert.equal(E.undo(current).ruleVersion,legacyRule);assert.equal(E.undo(current).status,'playing');
  assert.throws(()=>E.replay(current.first,current.moves.slice(0,601)));
}
{
  let current=E.createGame();for(let ply=0;ply<150&&current.status==='playing';ply++){const moves=E.legalMoves(current.board,current.turn);assert(moves.length);const move=moves[(ply*17+3)%moves.length];assert(E.validatePath(current.board,current.turn,move.path));const next=E.play(current,move);assert(next);assert.equal(next.board.filter(v=>v===1).length,10);assert.equal(next.board.filter(v=>v===2).length,10);current=next;}
  assert.deepEqual(E.deserializeState(E.serializeState(current)).game,current,'Long legal ledger replays strictly');
}
console.log('Chinese checkers engine passed: 121-hole geometry, chained hops, home return and locked goals, anti-block and classic victories, repetition, exact 600/1200-move limits, and versioned replay/save/undo.');
