'use strict';
const assert=require('node:assert/strict');
const E=require('../js/engine.js'),A=require('../js/ai.js');
const {cases,openings,forcedMate,noMateInOne,position,mirrored,safetyEnvelope}=require('../benchmarks/suite.cjs');
(async()=>{
  for(const item of [...cases.filter(c=>c.category),...openings])assert(E.validateGame(item.createGame()),item.id+'必须是物理位置和历史均合法的局面');
  for(const side of ['red','black']){
    const game=cases.find(c=>c.id==='unique-countercheck-'+side).createGame();
    const all=E.getLegalMoves(game.board,side),safe=all.filter(move=>noMateInOne(E.applyMove(game,move.from,move.to)));
    assert(all.length>10);assert.equal(safe.length,1,'唯一防守标签必须独立枚举所有根着验证');
    assert(!safe[0].captured);assert(!E.isInCheck(game.board,side),'该题考察反先解杀，而非只生成解将合法着');
    const result=await A.search(game,{difficulty:'hard',timeLimitMs:1100,cooperative:false});
    assert.deepEqual(result.move,{from:safe[0].from,to:safe[0].to});
    const forced=E.applyMove(game,safe[0].from,safe[0].to);assert.equal(E.getLegalMoves(forced.board,forced.turn).length,1);
    const fast=await A.search(forced,{difficulty:'hard',thinkingTime:'deep',cooperative:false});
    assert(fast.forcedMove);assert.equal(fast.depth,0,'唯一应着快速返回不冒充完成深度');assert(!fast.budgetReached);assert.equal(fast.requestedTimeMs,10000);
    const restricted=await A.search(forced,{difficulty:'hard',rootMove:fast.move,maxDepth:2,timeLimitMs:500,cooperative:false});
    assert(!restricted.forcedMove);assert(restricted.depth>=1,'受限根着分析必须继续搜索，保留同深度比较语义');
    for(const length of [5,7]){
      const item=cases.find(c=>c.id==='mate-'+(length===5?'five':'seven')+'-plies-'+side),puzzle=item.createGame();
      assert(!forcedMate(puzzle,side,length-2),'连续计划题不能退化成更短的已知杀');
      assert(forcedMate(puzzle,side,length),'独立规则全分支验证连续将杀长度');
    }
  }
  for(const item of cases.filter(c=>c.category==='planning')){
    const game=item.createGame(),envelope=safetyEnvelope(game),scores=[...envelope.scores.values()];
    assert(!E.isInCheck(game.board,game.turn));assert(scores.some(v=>v<envelope.best-100),'中局子力下界必须能排除实际送子着法，不能只验证返回合法着');
  }
  const connected=position([[3,'bK'],[85,'rK'],[28,'rP'],[29,'rP']]);
  const separated=position([[3,'bK'],[85,'rK'],[28,'rP'],[30,'rP']]);
  const horse=position([[3,'bK'],[85,'rK'],[40,'rH']]),cannon=position([[3,'bK'],[85,'rK'],[40,'rC']]);
  for(const game of [connected,separated,horse,cannon,...openings.map(o=>o.createGame())]){
    const entries=game.board.flatMap((p,i)=>p?[[i,p]]:[]),rotated=position(mirrored(entries),E.opposite(game.turn));
    assert.equal(A.evaluate(game.board,'red'),-A.evaluate(rotated.board,'red'),'保留的评估在中残局与兵形上保持旋转换色对称');
  }
  console.log('Xiangqi advanced quality passed: legal complex fixtures, independently unique quiet defense, complete 5/7-ply mate trees, nontrivial full-reply material envelopes, evaluation symmetry and honest forced-move fast path.');
})().catch(error=>{console.error(error);process.exitCode=1;});
