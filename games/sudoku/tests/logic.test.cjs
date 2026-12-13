'use strict';
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const grids = [
  '005700090100800530700000800060090100000000005001040060003000008872001009010003600',
  '200700080004000170008002000007020008020507010500090000000970000085000600030008009',
  '000300000500007100900500070062080040090000050010020930080009207009100004000004000',
  '010408000000020019000900420050309000002000300400006080027005000530060000000002060'
].map(text => [...text].map(Number));
const seen = new Set();
const peers = (a,b) => Math.floor(a/9)===Math.floor(b/9)||a%9===b%9||Math.floor(a/27)===Math.floor(b/27)&&Math.floor(a%9/3)===Math.floor(b%9/3);
for (const puzzle of grids) {
  const before = puzzle.slice(), answer = E.solve(puzzle), result = E.analyzeLogic(Object.freeze(puzzle.slice()), { includeSteps:true });
  assert(E.validatePuzzle(puzzle,answer));assert.deepEqual(puzzle,before);
  const values=puzzle.slice(),candidates=values.map((v,i)=>new Set(v?[]:E.candidates(values,i)));
  for(const step of result.steps){
    seen.add(step.techniqueId);assert(step.explanation.length>12);assert(step.focusCells.length);assert(step.unitCells.length);
    if(step.action==='place'){
      assert.equal(values[step.index],0);assert.equal(step.value,answer[step.index]);assert(candidates[step.index].has(step.value));
      if(step.techniqueId==='naked-single')assert.equal(candidates[step.index].size,1);
      values[step.index]=step.value;candidates[step.index].clear();for(let i=0;i<81;i++)if(peers(i,step.index))candidates[i].delete(step.value);
    }else{
      assert(step.eliminations.length);for(const removed of step.eliminations){assert.equal(values[removed.index],0);assert(removed.values.length);for(const d of removed.values){assert(candidates[removed.index].has(d),'eliminations must remove a currently possible candidate');assert.notEqual(d,answer[removed.index],'logical deductions must preserve the unique answer');candidates[removed.index].delete(d);}assert(candidates[removed.index].size>0);}
    }
  }
  assert.equal(result.stepCount,result.steps.length);assert.equal(result.solved,E.isComplete(values));if(!result.solved)assert.match(result.label,/超出当前逻辑技巧/);
  let current=puzzle.slice();for(let n=0;n<81;n++){const h=E.hint(puzzle,current);if(!h)break;assert.equal(h.value,answer[h.index]);if(h.kind==='answer'){assert.match(h.explanation,/答案辅助/);break;}assert.equal(h.kind,'logic');assert(h.steps.every(step=>step.action==='place'||step.eliminations.length));current[h.index]=h.value;}
}
for(const id of ['naked-single','hidden-single','locked-candidate','naked-pair','hidden-pair','naked-triple','hidden-triple','x-wing'])assert(seen.has(id),'missing real-puzzle coverage for '+id);
const equalClueEasy=[...'000030000400800960030200074000000016010907040250000000860005030091046002000090000'].map(Number);
const equalClueMedium=[...'860030000025001000000507200300000980090070030082000004001208000000700560000010023'].map(Number);
assert.equal(equalClueEasy.filter(Boolean).length,equalClueMedium.filter(Boolean).length);assert.equal(E.analyzeLogic(equalClueEasy).difficulty,'easy');assert.equal(E.analyzeLogic(equalClueMedium).difficulty,'medium');
assert.equal(E.hint(Array(81).fill(0),Array(81).fill(0)),null,'ambiguous puzzles cannot receive an arbitrary answer');
const invalid=grids[0].slice();invalid[0]=invalid[1]=1;assert.equal(E.analyzeLogic(invalid).status,'invalid');
const easy=E.generate('easy',42);assert.equal(easy.rating.solved,true);assert.equal(easy.rating.level,1);
console.log('Sudoku logic passed: all eight real techniques, trace deductions preserve unique answers, immutable input, logical hints vs explicit answer assistance, same-density different grades and ambiguous/invalid inputs.');
