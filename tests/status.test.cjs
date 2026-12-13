'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {readStatus,render}=require('../scripts/sync-status.cjs');
const root=path.resolve(__dirname,'..'),status=readStatus();
const pkg=require('../package.json'),lock=require('../package-lock.json');
assert.equal(pkg.version,lock.version);assert.equal(pkg.version,lock.packages[''].version);
assert.equal(fs.readFileSync(path.join(root,'docs/项目状态.md'),'utf8'),render(),'Current status document must be generated from one source');
for(const id of ['2048','minesweeper','blackjack','sliding-puzzle','spider','zuma','tetris','arrow-clear','snake','chinese-checkers']){
  const engine=require('../games/'+id+'/js/engine.js');
  const record=status.games.find(game=>game.id===id);
  if(record.save!==null)assert.equal(record.save,engine.VERSION,id+' runtime schema version');
}
assert.equal(status.games.find(game=>game.id==='tank-arena').rules,require('../games/tank-arena/engine.js').RULE_VERSION);
const gomoku=require('../games/gomoku/engine.js');assert.equal(status.games.find(game=>game.id==='gomoku').rules,gomoku.RULE_VERSION);
const go=require('../games/go/engine.js');assert.equal(status.games.find(game=>game.id==='go').rules,go.RULE_VERSION);assert.equal(status.games.find(game=>game.id==='go').save,go.VERSION);
assert.equal(status.games.find(game=>game.id==='go').clock,require('../games/go/clock.js').VERSION);
assert.equal(status.games.find(game=>game.id==='go').levels,require('../games/go/puzzles.js').VERSION,'Go course version is independent of game saves');
assert.equal(status.games.find(game=>game.id==='go').puzzleSession,require('../games/go/puzzle-session.js').VERSION,'Go practice sessions have their own replay schema');
assert.equal(status.games.find(game=>game.id==='gomoku').clock,gomoku.deserializeState(gomoku.serializeState(gomoku.createGame())).meta.playerClockVersion,'Gomoku clock metadata has an independent version');
assert.deepEqual(status.games.find(game=>game.id==='gomoku').ruleVariants,gomoku.RULE_VERSIONS,'Gomoku release/status must enumerate both actual rule variants');
const junqi=fs.readFileSync(path.join(root,'games/junqi/js/config.js'),'utf8');assert(junqi.includes("ruleVersion: '"+status.games.find(game=>game.id==='junqi').rules+"'"));
const levelSpec=require('../games/zuma/js/levels.js');assert.equal(status.games.find(game=>game.id==='zuma').levels,levelSpec.VERSION);
assert.equal(status.games.find(game=>game.id==='arrow-clear').levels,require('../games/arrow-clear/js/levels.js').VERSION);
for(const id of ['arrow-clear','snake','chinese-checkers'])assert.equal(status.games.find(game=>game.id===id).rules,require('../games/'+id+'/js/engine.js').RULE_VERSION);
for(const id of ['2048','sliding-puzzle','blackjack']){
  const game=status.games.find(game=>game.id===id),file=id==='blackjack'?'coach.js':'app.js';
  assert(fs.readFileSync(path.join(root,'games',id,'js',file),'utf8').includes(game.daily+':'),id+' daily namespace must not drift');
}
for(const id of ['sudoku','minesweeper'])assert(fs.readFileSync(path.join(root,'games',id,'index.html'),'utf8').includes('../../assets/shared/tasks.js'),'Shared helper must have real consumers: '+id);
console.log('Status checks passed: one current matrix, platform lock, runtime schemas, rule version, level version, daily namespaces and shared helper consumers.');
