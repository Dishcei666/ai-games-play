'use strict';

// Position selection imports only the rules and the independent material oracle.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { compileFunction } = require('node:vm');
const E = require('../engine.js');

const oraclePath = require.resolve('./material-atari-oracle-v2.cjs');
const oracleLimit = 50000;
const stopped = Symbol('rule transition limit');
let checks = 0;
function count(fn) {
  return (...args) => {
    if (++checks > oracleLimit) throw stopped;
    return fn(...args);
  };
}
const oracleModule = { exports: {} };
const boundedRules = { ...E, play: count(E.play), pass: count(E.pass) };
compileFunction(fs.readFileSync(oraclePath, 'utf8'), ['require', 'module'], { filename: oraclePath })(request => {
  if (request !== '../engine.js') throw Error(`Unexpected oracle import ${request}`);
  return boundedRules;
}, oracleModule);

const docs = path.resolve(__dirname, '../../../docs');
const sourcePath = path.join(docs, 'go-material-holdout-sources-20261112.json');
const outputPath = path.join(docs, 'go-material-holdout-positions-20261112.json');
const hash = data => createHash('sha256').update(data).digest('hex');
const ownColor = (game, point) => game.board[point] === game.turn;
const otherColor = (game, point) => game.board[point] === 3 - game.turn;
const distance = (a, b, size) => Math.abs(Math.floor(a / size) - Math.floor(b / size)) + Math.abs(a % size - b % size);

function groups(game) {
  const seen = new Set(), found = [];
  for (let point = 0; point < game.board.length; point++) {
    if (!game.board[point] || seen.has(point)) continue;
    const group = E.groupAt(game.board, point, game.size);
    for (const stone of group.stones) seen.add(stone);
    found.push(group);
  }
  return found;
}

function captureMoves(game, allGroups = groups(game)) {
  const roots = new Set(allGroups.filter(group => otherColor(game, group.stones[0]) && group.liberties.length === 1).map(group => group.liberties[0]));
  const captures = [];
  for (const move of roots) {
    const next = E.play(game, move);
    if (next.ok && next.captured.length) captures.push({ move, next });
  }
  return captures;
}

function urgentTest(game, move, targets) {
  const next = move === null ? E.pass(game) : E.play(game, move);
  if (!next.ok) throw Error(`Illegal urgent-test root ${move}`);
  const counter = captureMoves(next.game).find(reply => targets.some(point => reply.next.captured.includes(point)));
  return { preventsImmediateCapture: !counter, reply: counter?.move ?? null, lostTargets: counter?.next.captured.filter(point => targets.includes(point)) ?? [] };
}

function urgentControl(game, allGroups, captures) {
  // Require a concrete, distant material distraction and a larger own chain
  // that can be captured immediately. The goal measures only one-reply safety.
  for (const threatened of allGroups.filter(group => ownColor(game, group.stones[0]) && group.stones.length >= 3 && group.liberties.length === 1)) {
    const targets = threatened.stones.slice().sort((a, b) => a - b);
    const distraction = captures.find(({ move, next }) => targets.length - next.captured.length >= 2 && targets.every(point => distance(point, move, game.size) >= 6) && !urgentTest(game, move, targets).preventsImmediateCapture);
    if (!distraction) continue;
    const saves = E.legalMoves(game).filter(move => urgentTest(game, move, targets).preventsImmediateCapture);
    if (!saves.length) continue;
    return { control: 'distant-urgent-rescue', targets, distraction: { move: distraction.move, captured: distraction.next.captured, ...urgentTest(game, distraction.move, targets) }, preferredMoves: saves };
  }
  return null;
}

function longMaterial(game, group, captures) {
  const targets = group.stones.slice().sort((a, b) => a - b);
  const rootMoves = group.liberties.filter(move => E.play(game, move).ok);
  if (!rootMoves.length) return null;
  const attackRegion = [...game.board.keys()].filter(point => game.board[point] === 0)
    .map(point => ({ point, gap: Math.min(...targets.map(target => distance(point, target, game.size))) }))
    .filter(({ gap }) => gap <= 5).sort((a, b) => a.gap - b.gap || a.point - b.point).slice(0, 40).map(({ point }) => point);
  for (const move of rootMoves) if (!attackRegion.includes(move)) attackRegion.push(move);
  const goal = { type: 'capture', mode: 'all', targets, color: game.turn, minNetGain: targets.length };
  const immediate = captures.map(({ move, next }) => {
    const maxReply = Math.max(0, ...captureMoves(next.game).map(reply => reply.next.captured.length));
    return { move, captured: next.captured, maxReply, net: next.captured.length - maxReply };
  });
  const bestImmediate = Math.max(...immediate.map(move => move.net));
  if (bestImmediate >= goal.minNetGain || bestImmediate < 1) return null;
  checks = 0;
  let oracle;
  try {
    oracle = oracleModule.exports.answer(game, { ...goal, region: attackRegion, rootMoves, maxPlies: 9 });
  } catch (error) {
    if (error === stopped) return 'unknown-transition-limit';
    throw error;
  }
  if (!oracle.acceptedMoves.length || oracle.unknownMoves.length || oracle.roots.some(root => root.shortestDepth === 3)) return null;
  return { control: 'long-proof-versus-immediate', goal, attackRegion, rootMoves, maxPlies: 9, proofPlies: Math.min(...oracle.roots.filter(root => root.shortestDepth).map(root => root.shortestDepth)), preferredMoves: oracle.acceptedMoves, immediate, bestImmediate, oracle };
}

function replay(ledger, plies = ledger.moves.length) {
  let game = E.createGame({ size: ledger.size });
  for (const move of ledger.moves.slice(0, plies)) {
    const next = move === null ? E.pass(game) : E.play(game, move);
    if (!next.ok) throw Error(`Invalid source ${ledger.id} at ${game.history.length}`);
    game = next.game;
  }
  return game;
}

function freeze(contact = false) {
  const input = contact ? path.join(docs, 'go-material-holdout-contact-sources-20261112.json') : sourcePath;
  const output = contact ? path.join(docs, 'go-material-holdout-contact-positions-20261112.json') : outputPath;
  if (fs.existsSync(output)) throw Error('Frozen holdout already exists');
  const raw = fs.readFileSync(input), source = JSON.parse(raw);
  const positions = [], scanned = [];
  for (const ledger of source.games) {
    const history = replay(ledger);
    if (hash(E.serialize(history)) !== ledger.finalKey) throw Error(`Source replay digest mismatch ${ledger.id}`);
    let game = E.createGame({ size: ledger.size }), positive = false, urgent = false, examined = 0, oracleTrials = 0, unknownTrials = 0;
    const add = (control, ply) => positions.push({ ...control, id: `${ledger.id}-${control.control}`, sourceId: ledger.id, sourcePartition: ledger.partition, ply, size: game.size, turn: game.turn, positionSha256: hash(E.serialize(game)) });
    for (const [ply, move] of ledger.moves.entries()) {
      if (ply >= 12 && game.phase === 'playing' && (!positive || !urgent)) {
        examined++;
        const allGroups = groups(game), captures = captureMoves(game, allGroups);
        if (captures.length) {
          if (!urgent) {
            const control = urgentControl(game, allGroups, captures);
            if (control) { add(control, ply); urgent = true; }
          }
          if (!positive && oracleTrials < 10) {
            for (const group of allGroups.filter(item => otherColor(game, item.stones[0]) && item.stones.length >= 2 && item.liberties.length === 2)) {
              oracleTrials++;
              const control = longMaterial(game, group, captures);
              if (control === 'unknown-transition-limit') unknownTrials++;
              else if (control) { add(control, ply); positive = true; break; }
              if (oracleTrials >= 10) break;
            }
          }
        }
      }
      game = (move === null ? E.pass(game) : E.play(game, move)).game;
    }
    scanned.push({ id: ledger.id, size: ledger.size, partition: ledger.partition, examined, oracleTrials, unknownTrials, positive, urgent });
    console.log(scanned.at(-1));
  }
  // For every holdout source also freeze one ordinary 19/13/9-board position.
  // Its role is tracking changes in move selection and elapsed time; no oracle
  // ranks this move. Leave 16 plies before the end so the sample is replayable
  // even when the source settled before the nominal limit.
  for (const ledger of source.games.filter(ledger => ledger.partition === 'holdout' && !contact)) {
    const ply = Math.min(48, ledger.moves.length - 16);
    if (ply < 12) continue;
    const game = replay(ledger, ply);
    positions.push({ control: 'ordinary-observation', id: `${ledger.id}-ordinary`, sourceId: ledger.id, sourcePartition: ledger.partition, ply, size: game.size, turn: game.turn, positionSha256: hash(E.serialize(game)) });
  }
  const data = { format: 1, createdAt: new Date().toISOString(), sourceSha256: hash(raw), rulesSha256: hash(fs.readFileSync(require.resolve('../engine.js'))), oracleSha256: hash(fs.readFileSync(oraclePath)), selectorSha256: hash(fs.readFileSync(__filename)), oracleLimit, policy: 'First rules-qualified material and urgent control per whole source game, selected before either qualification arm. Attack restricted to continuous atari in the fixed region. At most 50,000 rule transitions per target; an interrupted oracle is unknown and never scored. Urgent controls verify survival against all immediate captures only. Ordinary observations have no scored answer.', scanned, positions };
  fs.writeFileSync(output, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
  console.log(positions.map(({ id, sourcePartition, ply }) => ({ id, sourcePartition, ply })));
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--contact')) throw Error('Usage: node freeze-material-holdout.cjs [--contact]');
  freeze(args[0] === '--contact');
}
module.exports = { captureMoves, hash, outputPath, replay, urgentTest };
