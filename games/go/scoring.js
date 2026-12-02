/* Score proposals are reviewed separately from move selection. */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'), require('./life-death.js'), require('./local-solver.js'));
  else root.GoScoring = factory(root.GoEngine, root.GoLifeDeath, root.GoLocalSolver);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E, Life, Local) {
  'use strict';
  const now = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
  const yieldTask = () => new Promise(resolve => setTimeout(resolve, 0));
  function abort() { const error = new Error('点目核对已取消'); error.name = 'AbortError'; return error; }
  async function inspectProposal(game, options = {}) {
    const start = now(), limit = Number.isFinite(options.budgetMs) ? Math.max(0, Math.min(3000, options.budgetMs)) : 350;
    function cancelled() { if (options.signal?.aborted) throw abort(); }
    cancelled(); await yieldTask(); cancelled();
    if (!game || game.phase !== 'scoring' || !game.proposal) return { accepted: false, disputed: [], reason: '当前不在点目确认阶段。', status: 'unknown' };
    const proposal = game.proposal, dead = proposal.dead;
    try {
      const checked = E.score(game, dead).dead;
      if (JSON.stringify(checked) !== JSON.stringify(dead)) return { accepted: false, disputed: [], reason: '死子提案格式无效，请重新标记。', status: 'unknown' };
    } catch (_) { return { accepted: false, disputed: [], reason: '死子提案格式无效，请重新标记。', status: 'unknown' }; }
    if (!dead.length) {
      const settlement=Local.inspectSettlement(game,{dead:[]});
      return{accepted:settlement.canFinish,disputed:settlement.unknownGroups.flat(),reason:settlement.reason,
        status:settlement.canFinish?'settled':'unsettled',checkedRevision:proposal.revision,settlement};
    }
    const analysis = Life.analyze(game), alive = new Set(analysis.alive), selected = new Set(dead), disputed = [], proven = [];
    // Deliberately strict: prove only immediate, unanswerable captures. For a
    // marked chain, the defender is allowed every legal board move (and pass).
    // If any defense escapes capture, or history creates a ko, leave unknown.
    // This is a sufficient capture proof, not a complete life-and-death solver.
    for (const chain of analysis.groups.filter(group => group.stones.some(stone => selected.has(stone)))) {
      cancelled();
      if (chain.stones.some(stone => alive.has(stone)) || chain.liberties.length !== 1 || now() - start >= limit) {
        disputed.push(...chain.stones); continue;
      }
      const anchor = chain.stones[0], defender = chain.color, attacker = E.opponent(defender);
      let allDefensesLose = true, complete = true;
      // Resume preserves all whole-board repetitions. Set the actual side by
      // legal passes only; a pass itself does not remove superko history.
      let defense = E.resume(game).game;
      if (defense.turn !== defender) defense = E.pass(defense).game;
      for (let index = -1; index < game.board.length; index++) {
        if (index % 12 === 0) { await yieldTask(); cancelled(); }
        if (now() - start >= limit) { complete = false; break; }
        let response;
        if (index === -1) {
          // Analyze the defender declining to save the chain without allowing
          // a second pass to end the temporary proof board.
          response = { ...defense, turn: attacker, passes: 0 };
        } else {
          if (defense.board[index]) continue;
          const move = E.play(defense, index); if (!move.ok) continue; response = move.game;
        }
        if (!response.board[anchor]) continue;
        const remaining = E.groupAt(response.board, anchor, response.size);
        if (remaining.liberties.length !== 1) { allDefensesLose = false; break; }
        const capture = E.play(response, remaining.liberties[0]);
        if (!capture.ok || capture.game.board[anchor] === defender) { allDefensesLose = false; break; }
      }
      if (complete && allDefensesLose) proven.push(...chain.stones); else disputed.push(...chain.stones);
    }
    cancelled();
    if(disputed.length)return { accepted:false,disputed:[...new Set(disputed)].sort((a,b)=>a-b),proven,
      reason:'部分标记棋块尚未证明为死子，请取消标记或继续行棋解决争议。',status:'unknown',checkedRevision:proposal.revision,elapsedMs:Math.round(now()-start)};
    const settlement=Local.inspectSettlement(game,{dead});
    return { accepted:settlement.canFinish,disputed:settlement.unknownGroups.flat(),proven,
      reason:settlement.canFinish?'已核对死子，剩余棋块均已证活，可以按正式面积计分。':settlement.reason,
      status:settlement.canFinish?'proved-capture':'unsettled',settlement,checkedRevision:proposal.revision,elapsedMs:Math.round(now()-start) };
  }
  return Object.freeze({ inspectProposal });
});
