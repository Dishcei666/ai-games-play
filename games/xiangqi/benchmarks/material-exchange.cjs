'use strict';

const E = require('../js/engine.js');
const {VALUE} = require('./suite.cjs');

const TERMINAL_VALUE = 1000000;
const LIMIT = Symbol('material audit limit');

function material(board, side) {
  return board.reduce((sum, piece) => piece
    ? sum + (E.pieceSide(piece) === side ? 1 : -1) * VALUE[piece[1]]
    : sum, 0);
}

// This audit explores all legal replies within the declared horizon, using the
// rules engine and a material-only leaf score. Its scores measure a fixed-depth
// exchange, and a principal variation alone does not certify a forced mate.
function auditMaterial(game, move, {plies=5, maxNodes=120000, timeMs=12000}={}) {
  if (!Number.isInteger(plies) || plies < 1 || plies > 7 ||
      !Number.isSafeInteger(maxNodes) || maxNodes < 1 ||
      !Number.isFinite(timeMs) || timeMs < 0) throw new RangeError('Invalid material audit bounds');
  const first = E.applyMove(game, move.from, move.to);
  if (!first) return {status:'illegal', plies, nodes:0};

  const side = game.turn;
  const start = performance.now();
  let nodes = 0, stop = null;
  function score(state) {
    if (state.status === 'playing') return material(state.board, side);
    if (state.winner === null) return 0;
    return state.winner === side ? TERMINAL_VALUE : -TERMINAL_VALUE;
  }
  function search(state, left, alpha, beta) {
    if (nodes >= maxNodes || performance.now() - start >= timeMs) {
      stop = nodes >= maxNodes ? 'node-limit' : 'deadline';
      throw LIMIT;
    }
    nodes++;
    if (!left || state.status !== 'playing') return {value:score(state), line:[]};
    const maximize = state.turn === side;
    const moves = E.getLegalMoves(state.board, state.turn);
    moves.sort((a,b) => (VALUE[b.captured?.[1]] ?? 0) - (VALUE[a.captured?.[1]] ?? 0));
    let best = null;
    for (const action of moves) {
      const next = E.applyMove(state, action.from, action.to);
      if (!next) throw new Error('The rules rejected an enumerated legal move');
      const reply = search(next, left - 1, alpha, beta);
      if (!best || (maximize ? reply.value > best.value : reply.value < best.value)) {
        best = {value:reply.value, line:[next.moves.at(-1), ...reply.line]};
      }
      if (maximize) alpha = Math.max(alpha,best.value);
      else beta = Math.min(beta,best.value);
      if (alpha >= beta) break;
    }
    if (!best) throw new Error('Playing state has no legal response');
    return best;
  }

  try {
    const result = search(first,plies-1,-Infinity,Infinity);
    const line = [first.moves.at(-1), ...result.line];
    const leaf = line.slice(1).reduce((state, step) => E.applyMove(state,step.from,step.to),first);
    const terminal = leaf.status === 'ended' ? {winner:leaf.winner, reason:leaf.reason} : null;
    return {status:'complete', plies, nodes, elapsedMs:Math.round(performance.now()-start),
      score:result.value, line,
      leaf:{terminal, inCheck:terminal === null && E.isInCheck(leaf.board,leaf.turn),
        capturesAvailable:terminal === null && E.getLegalCaptures(leaf.board,leaf.turn).length > 0}};
  } catch (error) {
    if (error !== LIMIT) throw error;
    return {status:'unknown', reason:stop, plies, nodes, elapsedMs:Math.round(performance.now()-start)};
  }
}

module.exports = {auditMaterial};
