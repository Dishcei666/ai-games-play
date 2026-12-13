'use strict';
const assert=require('node:assert/strict');
const E=require('../engine.js'),AI=require('../ai.js');
const clone=value=>JSON.parse(JSON.stringify(value));
const legalPoints=(board,piece,rule='freestyle')=>board.flatMap((row,r)=>row.flatMap((p,c)=>!p&&E.isLegalMove(board,r,c,piece,rule)?[{r,c}]:[]));
const wins=(board,piece,rule='freestyle')=>legalPoints(board,piece,rule).filter(({r,c})=>E.analyzeMove(board,r,c,piece,rule).winningCells.length);

// Construct an AND/OR certificate using a complete rule-only reply list and
// two specified fork continuations. No AI move scores or pruned lists are used.
const black=[[4,2],[4,5],[2,4],[5,4]],white=[[0,0],[0,8],[8,0],[8,8]];
const history=black.flatMap((move,i)=>[move,white[i]]).map(([r,c],i)=>({r,c,piece:i%2+1}));
const quiet=E.replay(9,history),board=quiet.grid.map(row=>row.slice()),proof={move:{r:4,c:4},replies:[]};
board[4][4]=1;assert.equal(wins(board,1).length,0);
for(const reply of legalPoints(board,2)){
  board[reply.r][reply.c]=2;
  let child=null;
  for(const move of [{r:4,c:3},{r:3,c:4}])if(!board[move.r][move.c]){
    board[move.r][move.c]=1;
    const forced=!!E.winningLine(board,move.r,move.c,1)||wins(board,1).length>=2&&wins(board,2).length===0;
    board[move.r][move.c]=0;if(forced){child={move};break;}
  }
  assert(child,'Every legal defender placement needs its own winning continuation');
  proof.replies.push({reply,child});board[reply.r][reply.c]=0;
}
const before=JSON.stringify(quiet.grid);
assert(AI.verifyForcedLine(quiet.grid,1,proof));
assert.equal(JSON.stringify(quiet.grid),before);
const omitted=clone(proof);omitted.replies.shift();assert(!AI.verifyForcedLine(quiet.grid,1,omitted),'A missing quiet defender edge cannot certify a win');
const duplicate=clone(proof);duplicate.replies.push(duplicate.replies[0]);assert(!AI.verifyForcedLine(quiet.grid,1,duplicate),'Repeated edges cannot impersonate complete defense coverage');
const malformed=clone(proof);malformed.replies[0].child.move={r:4,c:4};assert(!AI.verifyForcedLine(quiet.grid,1,malformed),'A continuation cannot reuse the occupied root');
assert(!AI.verifyForcedLine(quiet.grid,1,{move:{r:4,c:4},pass:proof.replies[0].child}),'A defender with legal placements cannot be forced to pass');
assert(!AI.verifyForcedLine(quiet.grid,1,proof,{maxNodes:1}),'An incomplete bounded verification is never a proof');
assert(!AI.verifyForcedLine(quiet.grid,1,proof,{rule:'renju'}),'The same black double-three root is forbidden under Renju');
const counter=clone(quiet.grid);for(const c of [1,2,3])counter[0][c]=2;
assert(!AI.verifyForcedLine(counter,1,proof),'A defender may win immediately instead of following the nominal response tree');

// White has no winning move when the root is played. A remote defense can
// create one before the black child, even though Black has two five points.
const delayedCounter=clone(quiet.grid);delayedCounter[0][1]=delayedCounter[0][2]=2;
const counterProof=clone(proof);
counterProof.replies=counterProof.replies.filter(({reply})=>!delayedCounter[reply.r][reply.c]);
const branch=counterProof.replies.find(({reply})=>reply.r===0&&reply.c===3);
const resultingBoard=clone(delayedCounter);resultingBoard[4][4]=1;
assert.equal(wins(resultingBoard,2).length,0);
resultingBoard[branch.reply.r][branch.reply.c]=2;
resultingBoard[branch.child.move.r][branch.child.move.c]=1;
assert(wins(resultingBoard,1).length>=2);
assert.deepEqual(wins(resultingBoard,2),[{r:0,c:4}]);
assert.equal(AI.inspectForcedLine(delayedCounter,1,counterProof).status,'refuted','A distant reply that creates a winning point refutes the quiet certificate');

// Both near-full boards below have genuine alternating legal Renju histories.
// The first requires Black to pass and then White wins; the second requires
// the same pass but ends in a full-board draw, which must reject a win proof.
const passWin=[7,67,79,14,1,60,8,62,75,35,39,61,45,68,18,22,12,16,37,78,20,23,30,52,69,11,71,56,9,32,6,34,38,66,43,28,58,59,33,13,24,25,77,15,0,27,49,2,53,47,10,26,50,70,65,63,74,48,17,31,46,29,80,21,64,5,51,76,44,4,72,55,42,57,19,73,54,36,41];
const passDraw=[19,2,54,5,6,16,58,70,46,73,49,78,51,29,74,62,42,25,75,23,72,27,20,34,12,60,43,55,53,63,80,67,7,28,31,26,30,66,79,61,45,59,9,47,44,22,41,0,8,48,18,21,65,11,13,50,10,35,38,68,64,36,71,52,24,14,37,15,33,76,77,56,39,17,69,57,1,32,4];
const replay=list=>E.replay(9,list.map((index,i)=>({r:Math.floor(index/9),c:index%9,piece:i%2+1})),'renju');
const winning=replay(passWin),drawing=replay(passDraw),passProof={move:{r:0,c:3},pass:{move:{r:4,c:4}}};
for(const game of [winning,drawing]){
  assert.equal(game.turn,2);const after=E.play(game,0,3);assert(after&&!after.gameOver);
  assert.equal(after.turn,1);assert(!E.hasLegalMove(after));assert(E.pass(after));
  const final=E.play(E.pass(after),4,4);assert(final&&final.gameOver);
  assert.equal(final.winner,game===winning?2:0);
}
assert(AI.verifyForcedLine(winning.grid,2,passProof,{rule:'renju'}),'A necessary black pass must preserve a real white winning proof');
assert(AI.verifyForcedLine(winning.grid,2,{move:{r:0,c:3}},{rule:'renju'}),'An immediate white win at an un-blockable forbidden black point needs no redundant pass branch');
assert(!AI.verifyForcedLine(drawing.grid,2,passProof,{rule:'renju'}),'Filling the last point after a black pass is a draw, not a forced win');
console.log('Gomoku forcing proof passed: full quiet defense coverage, forged/missing/duplicate branches, illegal/counter-winning replies, bounded verification, necessary Black pass and full-board draw.');
