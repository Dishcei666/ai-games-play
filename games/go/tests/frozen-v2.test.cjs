'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../engine.js'),Oracle=require('../benchmarks/frozen-oracle.cjs'),raw=require('../benchmarks/frozen-v2.json'),suite=require('../benchmarks/frozen-v2.cjs'),{randomPosition}=require('../benchmarks/freeze-v2-generator.cjs');
const root=path.resolve(__dirname,'../../..'),hash=file=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n')).digest('hex');
const files={data:'games/go/benchmarks/frozen-v2.json',loader:'games/go/benchmarks/frozen-v2.cjs',generator:'games/go/benchmarks/freeze-v2-generator.cjs',oracle:'games/go/benchmarks/frozen-oracle.cjs',rules:'games/go/engine.js'};
for(const [key,file]of Object.entries(files))assert.equal(hash(file),suite.metadata.sha256[key],'Frozen V2 source/data fingerprint '+key);
assert.equal(raw.cases.length,6);assert.equal(raw.openings.length,8);assert.equal(suite.cases.length,6);assert.equal(suite.openings.length,8);assert.equal(raw.rules,E.RULE_VERSION);
assert.equal(raw.selection.usesAI,false);assert.equal(raw.selection.usesEvaluation,false);assert.equal(raw.selection.transformsPriorSet,false);
const boards=new Set();
for(const item of [...raw.cases,...raw.openings]){
  const game=E.restore(item.game);assert(game,'Strict legal full-history restore');assert.equal(game.phase,'playing');assert.equal(game.size,9);
  assert.equal(E.serialize(randomPosition(item.provenance.seed,item.provenance.requestedPlies)),E.serialize(game),'Entire original legal trajectory is reproducible');
  const key=game.board.join('');assert(!boards.has(key),'Different base positions');boards.add(key);
}
for(let index=0;index<raw.cases.length;index++){
  const item=raw.cases[index],game=E.restore(item.game),actual=Oracle.solve(game,item.goal),before=E.serialize(game);
  assert.deepEqual(actual,item.oracle,'Recompute every legal root and defender action using independent rule oracle');assert(actual.best>0);assert(actual.accepted.length>0&&actual.accepted.length<=6);
  assert(actual.values.some(v=>v.value<actual.best),'At least one legal action fails the declared best objective');
  for(const value of actual.values)assert.equal(suite.cases[index].accept(game,{move:value.move}),value.value===actual.best,'Public acceptance agrees with complete oracle');
  assert.equal(E.serialize(game),before,'Independent enumeration leaves source immutable');
  if(item.goal.type==='capture-horizon'&&item.goal.plies===3)assert(actual.accepted.every(move=>move===null||!item.goal.targets.every(i=>E.play(game,move).game.board[i]!==game.board[i])),'Longer finite-goal case has no accepted immediate capture');
}
console.log('Frozen V2 rule-only verification passed: 6 unseen finite-goal cases, 8 independent legal-play openings, complete action/pass oracle, reproducible histories and immutable fingerprints; no AI was executed.');
