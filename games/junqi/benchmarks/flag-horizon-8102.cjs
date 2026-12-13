'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const sourcePath = path.resolve(__dirname, '../../../docs/军棋小世界精确枚举900ms长局-20261111.json');
const sourceSha256 = '3701399db18667ff12034c479abbfcb8e9959eb587c4d1f586cc88f7fb3ad8b3';
const other = side => side === 'red' ? 'blue' : 'red';
const key = move => move ? `${move.from}>${move.to}` : null;

// Numbered moves in the original 900ms trace, excluding the seeded prefix.
// Select both final approaches, including the no-safe-reply controls, before
// comparing AI variants. This replay is development evidence, not a holdout.
const probes = Object.freeze({
  red: [161, 163, 165, 167, 169, 171],
  blue: [122, 124, 126, 128, 130, 132, 134]
});

function nextPosition(state, move, rules) {
  const next = {
    ...state,
    pieces: state.pieces.map(piece => ({ ...piece })),
    captures: { red: [], blue: [] },
    replay: (state.replay || []).slice()
  };
  const result = rules.apply(next, move);
  assert(result);
  next.replay.push({ action: move.action, from: move.from, to: move.to, result: result.result, ply: next.moveCount, turn: state.turn });
  next.moveCount = (state.moveCount || 0) + 1;
  next.turn = other(state.turn);
  return next;
}

function load(context) {
  const bytes = fs.readFileSync(sourcePath);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sourceSha256, 'Frozen replay digest mismatch');
  const document = JSON.parse(bytes.toString('utf8'));
  const rules = context.JunqiRules;
  const positions = [];
  assert.equal(document.budgetMs, 900);
  assert.equal(document.baseline, 'cc5ce6e');
  const games = document.games.junqi.matches.games.filter(game => game.openingSource.seed === 8102);
  assert.equal(games.length, 2);
  assert.deepEqual(games[0].opening, games[1].opening);
  for (const game of games) {
    let state = game.opening;
    for (const [index, action] of game.actions.entries()) {
      const move = rules.moves(state, state.turn).find(candidate => key(candidate) === key(action));
      assert(move, `Illegal recorded move at ${game.candidateSide}:${index + 1}`);
      if (state.turn === game.candidateSide && probes[game.candidateSide].includes(index + 1)) {
        positions.push({ id: `${game.candidateSide}-${index + 1}`, state, recorded: move, sample: game.samples[index] });
      }
      state = nextPosition(state, move, rules);
    }
    assert.equal(state.result?.winner, other(game.candidateSide));
  }
  assert.equal(positions.length, 13);
  return { positions, sha256: sourceSha256 };
}

function createFlagOracle({ JunqiRules: rules, JunqiBoard: board, JunqiConfig: config }) {
  function flagAttack(position, attacker) {
    const flag = position.pieces.find(piece => piece.alive && piece.side === other(attacker) && piece.kind === 'flag');
    if (!flag) return null;
    assert(board.isHQ(flag.position) && !board.isRail(flag.position), 'The oracle is for stationary, nonrail flags');
    for (const source of board.orth(flag.position)) {
      const piece = rules.at(position, source);
      if (piece?.side !== attacker) continue;
      const attack = rules.legalFor(position, piece).find(move => move.to === flag.position);
      if (attack) return attack;
    }
    return null;
  }

  function forcingReply(position, defender) {
    const attacker = other(defender);
    if (position.result || position.noCapturePlies >= config.drawNoCapturePlies) return null;
    const direct = flagAttack(position, attacker);
    if (direct) return direct;
    for (const move of rules.moves(position, attacker)) {
      const next = nextPosition(position, move, rules);
      // No road move by the defender can create a new adjacent attacker of a
      // fixed headquarters. Search every reply if the setup creates a threat.
      if (next.noCapturePlies >= config.drawNoCapturePlies || !flagAttack(next, attacker)) continue;
      const canSave = rules.moves(next, defender).some(reply => {
        const defended = nextPosition(next, reply, rules);
        return defended.result?.winner === defender || defended.noCapturePlies >= config.drawNoCapturePlies || !flagAttack(defended, attacker);
      });
      if (!canSave) return move;
    }
    return null;
  }

  function audit(position) {
    const moves = Array.from(new Map(rules.moves(position, position.turn).map(move => [key(move), move])).values());
    const failures = new Map();
    for (const move of moves) {
      const reply = forcingReply(nextPosition(position, move, rules), position.turn);
      if (reply) failures.set(key(move), key(reply));
    }
    return { moves, failures, safe: moves.map(key).filter(move => !failures.has(move)) };
  }

  return { audit, flagAttack };
}

// Enumerate tiny dark-mode fixtures directly from inventory and legal setup
// slots. No production domains, sample frequencies, or true IDs are used.
function publicWorlds(context, publicState) {
  const { JunqiBoard: board, JunqiState: rulesState } = context;
  const hidden = publicState.pieces.filter(piece => piece.kind === 'unknown');
  if (hidden.length > 4 || publicState.mode !== '暗棋') return null;
  const template = rulesState.template;
  const counts = Object.fromEntries(['red', 'blue'].map(side => [side, Object.fromEntries(template.map(([kind, , , count]) => [kind, count]))]));
  for (const piece of publicState.pieces) if (piece.kind !== 'unknown') counts[piece.side][piece.kind]--;
  const worlds = [];
  const assigned = new Map();

  function allowed(piece, kind) {
    if (!piece.alive) return true;
    let origin = piece.position;
    let moved = false;
    for (const event of publicState.publicEvents.slice().reverse()) {
      if (event.action !== 'move' || event.to !== origin) continue;
      moved = true;
      const from = board.byId[event.from], to = board.byId[event.to];
      if (kind !== 'engineer' && from.rail && to.rail && from.row !== to.row && from.col !== to.col) return false;
      origin = event.from;
    }
    if (moved && (kind === 'flag' || kind === 'mine')) return false;
    if (kind === 'flag' && !board.hq[piece.side].includes(piece.position)) return false;
    if (kind === 'mine' && (piece.side === 'red' ? board.byId[piece.position].row < 11 : board.byId[piece.position].row > 2)) return false;
    return !publicState.publicHistoryComplete || rulesState.setupAllowed({ ...piece, kind }, origin);
  }

  function enumerate(index) {
    if (index === hidden.length) {
      if (Object.values(counts).some(inventory => Object.values(inventory).some(count => count !== 0))) return;
      worlds.push({ ...publicState, pieces: publicState.pieces.map(piece => ({ ...piece, ...assigned.get(piece.id) })) });
      return;
    }
    const piece = hidden[index];
    for (const [kind, , rank] of template) {
      if (counts[piece.side][kind] <= 0 || !allowed(piece, kind)) continue;
      counts[piece.side][kind]--;
      assigned.set(piece.id, { kind, rank });
      enumerate(index + 1);
      assigned.delete(piece.id);
      counts[piece.side][kind]++;
    }
  }

  enumerate(0);
  return worlds;
}

module.exports = { load, key, createFlagOracle, publicWorlds };
