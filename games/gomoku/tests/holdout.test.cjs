'use strict';
const assert=require('node:assert/strict');
const E=require('../engine.js'),AI=require('../ai.js');
const {cases,diagnose}=require('../benchmarks/holdout-20261101.cjs');
(async()=>{
  for(const item of cases){
    const game=item.createGame(),before=JSON.stringify(game);
    assert(!game.gameOver&&game.turn===1,item.id+' must be an ongoing black-to-move position');
    assert.deepEqual(E.replay(game.size,game.history).grid,game.grid,item.id+' legal alternating history');
    assert(item.validate(game),item.id+' independent oracle must certify its claim');
    for(const move of item.knownAnswers)assert(item.accept(game,{move}),item.id+' recorded answer must actually satisfy its oracle');
    assert.equal(JSON.stringify(game),before,item.id+' oracle must leave input unchanged');
  }
  const report=await diagnose(AI);
  for(const result of report.results){
    const item=cases.find(c=>c.id===result.id),game=item.createGame();
    assert(result.move&&E.play(game,result.move.r,result.move.c),result.id+' must return a legal move');
    assert(Array.isArray(result.candidates)&&result.candidates.length>0,result.id+' must expose opt-in actual root candidates');
    assert(result.candidates.every(move=>game.grid[move.r]?.[move.c]===0),result.id+' candidates must be legal empty squares');
    assert.notEqual(result.certificateVerified,false,result.id+' every emitted certificate must cover every legal defense');
    if(['VCF','VCT'].includes(result.source))assert.equal(result.certificateVerified,true,result.id+' a forcing label must carry a verified certificate');
    if(result.category==='unique-defense')assert(result.accepted&&result.knownAnswerInCandidates,result.id+' exact one-step safety is a rule-level requirement');
  }
  // Planning scores remain diagnostic: freezing a holdout must not turn an
  // unsolved, soundly labelled measurement gap into a fake pass or tuned answer.
  console.log('Gomoku frozen holdout: '+report.passed+'/'+report.total+' accepted; unique immediate defenses, legal histories and candidate diagnostics passed.');
  console.log('Known independently certified answer present in '+report.results.filter(r=>r.knownAnswerInCandidates).length+'/'+report.total+' root candidate sets; this does not claim exhaustive answer sets outside unique defenses.');
})().catch(error=>{console.error(error);process.exitCode=1;});
