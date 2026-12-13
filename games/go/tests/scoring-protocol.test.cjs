'use strict';
const assert = require('node:assert/strict');
const E = require('../engine.js'), Life = require('../life-death.js'), S = require('../scoring.js');
function position(black, white, turn = 1) {
  const board = Array(81).fill(0); for (const i of black) board[i] = 1; for (const i of white) board[i] = 2;
  return E.createPosition({ size: 9, board, turn });
}
const scoring = game => E.pass(E.pass(game).game).game;
const confirm = game => E.confirmScore(E.confirmScore(game, 1).game, 2).game;
function legacy(game) {
  const copy = JSON.parse(E.serialize(game)); copy.version = 1;
  for (const field of ['originVersion', 'proposal', 'forfeitedBy', 'legacyResult']) delete copy[field];
  return copy;
}
(async function () {
  let game = scoring(position([0, 1, 9], [70, 71, 80])), original = E.serialize(game);
  assert.equal(E.finish(game).ok, false, '未确认不能结束');
  assert.equal(E.proposeDead(game, [70]).ok, true);
  game = E.proposeDead(game, [70]).game;
  assert.deepEqual(game.proposal.dead, [70, 71, 80], '提案整块展开');
  assert.equal(E.finish(game).ok, false, '单方标死对手棋不能直接获胜');
  const rejected = await S.inspectProposal(game);
  assert.equal(rejected.accepted, false); assert.deepEqual(rejected.disputed, [70, 71, 80]);
  assert.equal(E.groupAt(game.board, 70, 9).liberties.length, 4);
  game = E.confirmScore(game, 1).game; assert.equal(E.finish(game).ok, false, '一方同意仍不能结束');
  const firstRevision = game.proposal.revision;
  game = E.proposeDead(game, []).game;
  assert.equal(game.proposal.revision, firstRevision + 1);
  assert.deepEqual(game.proposal.accepted, { 1: false, 2: false }, '改标清空双方旧确认');
  const noDead = await S.inspectProposal(game); assert.equal(noDead.accepted, false, '空提案不代表尚未解决的棋局可以结束');assert.equal(noDead.status,'unsettled');
  assert.equal((await S.inspectProposal({ ...game, proposal: { ...game.proposal, dead: [80, 70] } })).accepted, false, '未规范的提案不能获得电脑确认');
  game = confirm(game); const finished = E.finish(game);
  assert.equal(finished.ok, true); assert.equal(finished.game.result.black, 3); assert.equal(finished.game.result.white, 9.5);
  assert.equal(finished.game.legacyResult, false);
  assert.deepEqual(E.restore(E.serialize(finished.game)), finished.game);
  assert.equal(E.finish(game, [70]).code, 'proposal', '确认后不能夹带另一份死子');
  assert.equal(E.confirmScore(game, 3).ok, false);
  const resumed = E.resume(game).game; assert.equal(resumed.proposal, null); assert.deepEqual(resumed.positions, game.positions);
  assert.equal(E.serialize(scoring(position([0, 1, 9], [70, 71, 80]))), original, '点目提案不修改输入');

  const aliveBoard = Array(81).fill(1); for (const i of [10, 16, 64, 70]) aliveBoard[i] = 0;
  const alive = E.createPosition({ size: 9, board: aliveBoard });
  const aliveAnalysis = Life.analyze(alive); assert.equal(aliveAnalysis.alive.length, 77); assert.equal(aliveAnalysis.groups[0].status, 'alive');
  assert(aliveAnalysis.groups[0].eyes.length >= 2, '无条件活需要至少两个存续眼区');
  const markedAlive = E.proposeDead(scoring(alive), [0]).game;
  assert.equal((await S.inspectProposal(markedAlive)).accepted, false, '不能删除已证双眼活棋');
  const cross = Life.analyze(position([31, 39, 41, 49], []));
  assert.equal(cross.alive.length, 0, '四个未连接棋子围住一点不能被错当无条件活');
  assert(cross.groups.every(group => group.status === 'unknown'));
  const oneEyeBoard = Array(81).fill(1); oneEyeBoard[40] = 0;
  assert.equal(Life.analyze(E.createPosition({ size: 9, board: oneEyeBoard })).alive.length, 0, '一眼大块仍未知');

  // White at the corner has one liberty and cannot legally extend there. Every
  // legal white defense on the whole board still permits immediate capture.
  const capturable = E.proposeDead(scoring(position([2, 9, 10], [0])), [0]).game;
  const proved = await S.inspectProposal(capturable, { budgetMs: 1000 });
  assert.equal(proved.accepted, false, '死子证明有效仍须核查剩余棋块和空场');assert.deepEqual(proved.proven,[0]);assert.equal(proved.status,'unsettled');
  const settledDeadBoard=Array(81).fill(1);settledDeadBoard[0]=2;[1,40,60].forEach(i=>settledDeadBoard[i]=0);
  const settledDead=E.proposeDead(scoring(E.createPosition({size:9,board:settledDeadBoard})),[0]).game;
  const settledProof=await S.inspectProposal(settledDead,{budgetMs:1000});assert.equal(settledProof.accepted,true);assert.equal(settledProof.status,'proved-capture');
  const emptyProposal=await S.inspectProposal(scoring(E.createGame()));assert.equal(emptyProposal.accepted,false,'空盘双停不能获得人机正式终局确认');
  const loneProposal=await S.inspectProposal(scoring(position([40],[])));assert.equal(loneProposal.accepted,false,'单棋占满整盘的试算不能获得AI同意');
  assert.equal((await S.inspectProposal(scoring(alive))).accepted,true,'全存续棋块已证活且无收益点的空提案可以确认');
  const canEscape = E.proposeDead(scoring(position([31, 39, 41], [40])), [40]).game;
  assert.equal((await S.inspectProposal(canEscape)).accepted, false, '一气可以长出，不可轻率判死');
  assert.equal((await S.inspectProposal(capturable, { budgetMs: 0 })).accepted, false, '超预算保持未知');
  const pre = new AbortController(); pre.abort(); await assert.rejects(S.inspectProposal(capturable, { signal: pre.signal }), { name: 'AbortError' });
  const running = new AbortController(); const checking = S.inspectProposal(capturable, { signal: running.signal }); running.abort();
  await assert.rejects(checking, { name: 'AbortError' });

  const initial = E.createGame(), old = legacy(E.play(initial, 20).game), oldBefore = JSON.stringify(old);
  const migrated = E.restore(old); assert(migrated); assert.equal(migrated.version, 2); assert.equal(migrated.originVersion, 1);
  assert.equal(migrated.legacyResult, false); assert.equal(JSON.stringify(old), oldBefore);
  assert.deepEqual(E.restore(E.serialize(migrated)), migrated);
  const oldScoring = legacy(scoring(position([0, 1, 9], [70, 71, 80]))), score = E.score(oldScoring, [70]);
  const oldFinish = { ...oldScoring, phase: 'finished', reason: 'score', winner: score.winner, result: score, dead: score.dead,
    history: oldScoring.history.concat({ type: 'finish', player: oldScoring.turn, dead: score.dead }) };
  const migratedFinish = E.restore(oldFinish); assert(migratedFinish);
  assert.equal(migratedFinish.legacyResult, true); assert.equal(migratedFinish.proposal, null);
  assert.equal(migratedFinish.history.at(-1).type, 'legacy-finish'); assert.equal(migratedFinish.winner, oldFinish.winner);
  assert.deepEqual(E.restore(E.serialize(migratedFinish)), migratedFinish);
  assert.equal(E.undo(migratedFinish).phase, 'scoring');
  const oldResign = legacy(E.resign(E.createGame()).game), migratedResign = E.restore(oldResign);
  assert(migratedResign); assert.equal(migratedResign.legacyResult, true); assert.deepEqual(E.restore(E.serialize(migratedResign)), migratedResign);
  const badOld = JSON.parse(JSON.stringify(oldFinish)); badOld.result.black++;
  assert.equal(E.restore(badOld), null, '旧终局也完整重放验证，不能只靠旧版本绕过');
  const newBad = JSON.parse(E.serialize(finished.game)); newBad.proposal.accepted[1] = false;
  assert.equal(E.restore(newBad), null, '新版确认派生字段必须匹配记录');
  const dup = JSON.parse(E.serialize(game)); dup.history.push({ ...dup.history.at(-1) });
  assert.equal(E.restore(dup), null, '拒绝重复确认记录');
  const foreignLegacy = JSON.parse(E.serialize(finished.game)); foreignLegacy.history.at(-1).type = 'legacy-finish';
  assert.equal(E.restore(foreignLegacy), null, '原生新版棋局不能混入旧版未确认结算');

  assert.equal(E.forfeit(initial, 2).ok, false); assert.equal(E.forfeit(initial, 1, 'other').ok, false);
  const timeout = E.forfeit(initial, 1).game;
  assert.equal(timeout.reason, 'timeout'); assert.equal(timeout.winner, 2); assert.equal(timeout.forfeitedBy, 1);
  assert.deepEqual(E.restore(E.serialize(timeout)), timeout); assert.deepEqual(E.undo(timeout), initial);
  assert.equal(E.forfeit(timeout, 1).ok, false); assert.equal(E.forfeit(scoring(initial), 1).ok, false);
  console.log('Go scoring protocol: same-proposal double consent, reset, disputes, conservative life, capture proof, cancellation, timeout and v1/v2 replay passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
