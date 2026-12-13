'use strict';

// Records new stable self-play. Neither the candidate nor the oracle sees these
// positions until the complete histories have been saved.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const E = require('../games/go/engine.js');
const A = require('../games/go/ai.js');
const { sourceHashes } = require('./benchmark-go.cjs');

const docs = path.resolve(__dirname, '../docs');
const lockPath = path.join(docs, 'go-material-holdout-lock-20261112.json');
const sourcePath = path.join(docs, 'go-material-holdout-sources-20261112.json');
const hash = data => createHash('sha256').update(data).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const write = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const plans = [
  { id: 'g19-a', partition: 'development', size: 19, plies: 116, opening: [[3, 3], [15, 15]] },
  { id: 'g19-b', partition: 'holdout', size: 19, plies: 122, opening: [[3, 15], [15, 3]] },
  { id: 'g19-c', partition: 'holdout', size: 19, plies: 120, opening: [[15, 15], [3, 3], [3, 14], [4, 5]] },
  { id: 'g19-d', partition: 'holdout', size: 19, plies: 120, opening: [[15, 3], [3, 15], [14, 14], [5, 14]] },
  { id: 'g19-e', partition: 'holdout', size: 19, plies: 120, opening: [[4, 3], [14, 15], [5, 15], [13, 4]] },
  { id: 'g13-a', partition: 'development', size: 13, plies: 98, opening: [[3, 9], [9, 3]] },
  { id: 'g13-b', partition: 'holdout', size: 13, plies: 100, opening: [[9, 9], [3, 3], [2, 9], [4, 5]] },
  { id: 'g9-a', partition: 'holdout', size: 9, plies: 90, opening: [[2, 6], [6, 2], [6, 6], [2, 3]] },
];
const contactPlans = [
  { id: 'g19-contact-a', partition: 'holdout', size: 19, plies: 112, easySide: 2, opening: [[3, 3], [2, 3], [3, 4], [2, 4], [3, 2], [2, 2], [14, 14], [14, 13]] },
  { id: 'g19-contact-b', partition: 'holdout', size: 19, plies: 116, easySide: 1, opening: [[15, 15], [16, 15], [14, 15], [16, 14], [15, 16], [16, 16], [3, 3], [4, 3]] },
  { id: 'g13-contact-a', partition: 'holdout', size: 13, plies: 106, easySide: 2, opening: [[3, 3], [2, 3], [3, 4], [2, 4], [3, 2], [2, 2], [9, 9], [9, 8]] },
  { id: 'g9-contact-a', partition: 'holdout', size: 9, plies: 84, easySide: 2, opening: [[2, 2], [1, 2], [2, 3], [1, 3], [2, 1], [1, 1], [6, 6], [6, 5]] },
];

function apply(game, move) {
  const next = move === null ? E.pass(game) : E.play(game, move);
  if (!next.ok) throw Error(`Illegal move ${move} at ply ${game.history.length}: ${next.code}`);
  return next;
}

function createLock() {
  const experiment = read(path.join(docs, 'go-material-real-v2-dev-final-10s-20261111.json'));
  const locked = read(path.join(docs, 'go-material-candidate-lock-20261111.json'));
  assertSources(locked.sources);
  const lock = {
    format: 1,
    createdAt: new Date().toISOString(),
    strategy: 'proof-guided-stable-v6',
    runtimeSources: sourceHashes(),
    priorExperiment: { name: experiment.config.dataset, summary: experiment.summary, sha256: hash(fs.readFileSync(path.join(docs, 'go-material-real-v2-dev-final-10s-20261111.json'))) },
    limits: { difficulty: 'hard', budgetMs: 10000, maxDepth: 7, nodeLimit: 45000 },
    stableOptions: {},
    candidateOptions: experiment.config.currentOptions,
    recorder: { difficulty: 'hard', budgetMs: 120, maxDepth: 5, nodeLimit: 12000 },
    plans,
    policy: 'The locked runtime is used in both arms. Only declared candidate options differ. All sources are from stable self-play after a short legal opening. Whole source games are assigned to development or holdout before any play. No holdout answers or candidate results were available at this lock.'
  };
  write(lockPath, lock);
  return lock;
}

function assertSources(expected) {
  const current = sourceHashes();
  for (const [name, digest] of Object.entries(expected)) {
    if (current[name] !== digest) throw Error(`Go runtime differs from the locked candidate: ${name}`);
  }
}

async function record(contact = false) {
  const target = contact ? path.join(docs, 'go-material-holdout-contact-sources-20261112.json') : sourcePath;
  if (fs.existsSync(target)) throw Error('Frozen sources exist. Use a new dataset to record again.');
  const lock = fs.existsSync(lockPath) ? read(lockPath) : createLock();
  assertSources(lock.runtimeSources);
  const easy = { difficulty: 'easy', budgetMs: 75, maxDepth: 1, nodeLimit: 3000 };
  const batch = contact ? contactPlans : lock.plans;
  const specification = contact ? path.join(docs, 'go-material-holdout-contact-plan-20261112.json') : null;
  const lockSha256 = hash(fs.readFileSync(lockPath));
  if (contact && !fs.existsSync(specification)) write(specification, { format: 1, createdAt: new Date().toISOString(), lockSha256, plans: batch, easy, policy: 'Separate prespecified contact-opening stress sources after the ordinary screening found no tactics. The qualification candidate was not run before this plan was frozen.' });
  if (contact && JSON.stringify(read(specification).plans) !== JSON.stringify(batch)) throw Error('Contact plan differs from the frozen plan');
  const games = [];
  for (const spec of batch) {
    let game = E.createGame({ size: spec.size });
    const moves = spec.opening.map(([row, col]) => row * spec.size + col);
    for (const move of moves) game = apply(game, move).game;
    while (game.phase === 'playing' && moves.length < spec.plies) {
      const decision = await A.chooseMove(game, game.turn === spec.easySide ? easy : lock.recorder);
      if (decision.stats.strategy !== lock.strategy) throw Error('Source generation must use the stable AI');
      moves.push(decision.move);
      game = apply(game, decision.move).game;
    }
    games.push({ id: spec.id, partition: spec.partition, size: spec.size, openingPlies: spec.opening.length, easySide: spec.easySide, moves, finalPhase: game.phase, finalKey: hash(E.serialize(game)) });
    console.log(spec.id, spec.partition, moves.length, game.phase);
  }
  write(target, { format: 1, createdAt: new Date().toISOString(), lockSha256, contactPlanSha256: specification ? hash(fs.readFileSync(specification)) : undefined, policy: 'Replay ledgers of independent source games. A source capped before settlement is a legal prefix, not a finished outcome.', node: process.version, games });
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--contact')) throw Error('Usage: node record-go-material-holdout.cjs [--contact]');
  record(args[0] === '--contact').catch(error => { console.error(error); process.exitCode = 1; });
}
module.exports = { lockPath, sourcePath, apply, assertSources, hash, read, write };
