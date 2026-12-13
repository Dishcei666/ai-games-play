'use strict';

const fs = require('node:fs');
const path = require('node:path');
const A = require('../games/go/ai.js');
const E = require('../games/go/engine.js');
const { qualify } = require('./benchmark-go-material.cjs');
const { lockPath, apply, assertSources, hash, read, write } = require('./record-go-material-holdout.cjs');
const { replay, urgentTest } = require('../games/go/benchmarks/freeze-material-holdout.cjs');

const docs = path.dirname(lockPath);
const rootsPath = path.join(docs, 'go-material-holdout-roots-20261112.json');
const continuationPath = path.join(docs, 'go-material-holdout-continuation-20261112.json');
const digest = file => hash(fs.readFileSync(file));

function inputs() {
  const lock = read(lockPath);
  assertSources(lock.runtimeSources);
  const batches = [];
  for (const prefix of ['go-material-holdout', 'go-material-holdout-contact']) {
    const sourcePath = path.join(docs, `${prefix}-sources-20261112.json`);
    const positionPath = path.join(docs, `${prefix}-positions-20261112.json`);
    const source = read(sourcePath), positions = read(positionPath);
    if (source.lockSha256 !== digest(lockPath) || positions.sourceSha256 !== digest(sourcePath)) throw Error(`Broken freeze chain ${prefix}`);
    if (positions.rulesSha256 !== lock.runtimeSources['engine.js']) throw Error(`Rules differ from qualification lock ${prefix}`);
    const cases = positions.positions.filter(item => item.sourcePartition === 'holdout').map(item => {
      const ledger = source.games.find(game => game.id === item.sourceId);
      if (!ledger || ledger.partition !== 'holdout') throw Error(`Invalid partition ${item.id}`);
      const game = replay(ledger, item.ply);
      if (game.phase !== 'playing' || hash(E.serialize(game)) !== item.positionSha256) throw Error(`Position differs from freeze ${item.id}`);
      return { item, game };
    });
    batches.push({ name: prefix.endsWith('-contact') ? 'contact' : 'ordinary', sourceSha256: digest(sourcePath), positionsSha256: digest(positionPath), cases });
  }
  return { lock, batches };
}

async function search(game, lock, variant, includeProofs) {
  const result = await A.chooseMove(game, { ...lock.limits, ...(variant === 'candidate' ? lock.candidateOptions : lock.stableOptions), includeProofs });
  const next = apply(game, result.move);
  const { stats } = result;
  return {
    result, game: next.game,
    trace: {
      variant, move: result.move, color: game.turn, captured: next.captured, elapsedMs: stats.elapsedMs,
      depth: stats.depth, nodes: stats.nodes, stop: stats.stopReason, reason: stats.reason,
      materialSelected: stats.priorityPolicy?.reason === 'verified-material-priority',
      verifiedLongProofs: stats.localProofs.filter(proof => proof.verified && proof.maxPlies > 3).map(({ move, maxPlies, minNetCaptureDelta }) => ({ move, maxPlies, minNetCaptureDelta }))
    }
  };
}

async function roots() {
  if (fs.existsSync(rootsPath)) throw Error('Root report already exists');
  const { lock, batches } = inputs();
  const tests = [];
  for (const batch of batches) {
    // The natural-source sample has one observation per size. The other 19x19
    // positions remain frozen but this first pass does not spend 10s on each.
    const selected = batch.name === 'ordinary'
      ? [19, 13, 9].map(size => batch.cases.find(test => test.item.size === size && test.item.control === 'ordinary-observation')).filter(Boolean).concat(batch.cases.filter(test => test.item.control !== 'ordinary-observation').slice(0, 2))
      : batch.cases.slice(0, 3);
    for (const { item, game } of selected) tests.push({ item, game, batch: batch.name });
  }
  const rows = [];
  for (const [index, { item, game, batch }] of tests.entries()) {
    const order = index % 2 ? ['candidate', 'stable'] : ['stable', 'candidate'];
    for (const variant of order) {
      const measured = await search(game, lock, variant, item.control === 'long-proof-versus-immediate');
      let check = null;
      if (item.control === 'long-proof-versus-immediate') check = await qualify({ record: item, proofRequired: true }, game, measured.result);
      if (item.control === 'distant-urgent-rescue') check = urgentTest(game, measured.trace.move, item.targets);
      rows.push({ id: item.id, size: item.size, control: item.control, batch, sourceId: item.sourceId, ply: item.ply, ...measured.trace, check });
      console.log(item.id, variant, measured.trace.move, measured.trace.elapsedMs, measured.trace.materialSelected, check?.pass ?? check?.preventsImmediateCapture ?? 'ungraded');
    }
  }
  const evidence = batches.map(({ name, sourceSha256, positionsSha256 }) => ({ name, sourceSha256, positionsSha256 }));
  write(rootsPath, { format: 1, createdAt: new Date().toISOString(), node: process.version, lockSha256: digest(lockPath), toolSha256: digest(__filename), limits: lock.limits, sourceBatches: evidence, rows });
}

async function continueSample() {
  if (fs.existsSync(continuationPath)) throw Error('Continuation report already exists');
  const { lock, batches } = inputs(), report = read(rootsPath);
  if (report.lockSha256 !== digest(lockPath)) throw Error('Root report differs from lock');
  for (const batch of batches) {
    const prior = report.sourceBatches.find(item => item.name === batch.name);
    if (prior?.sourceSha256 !== batch.sourceSha256 || prior?.positionsSha256 !== batch.positionsSha256) throw Error(`Source differs from root report ${batch.name}`);
  }
  const measured = report.rows.filter(row => row.variant === 'stable');
  const changed = measured.filter(row => report.rows.find(other => other.id === row.id && other.variant === 'candidate').move !== row.move);
  const start = changed.find(row => row.control === 'long-proof-versus-immediate') || changed.find(row => row.size === 19) || changed[0] || measured.find(row => row.size === 19);
  const { game: initial } = batches.flatMap(batch => batch.cases).find(test => test.item.id === start.id);
  const branches = [];
  for (const variant of ['stable', 'candidate']) {
    const root = report.rows.find(row => row.id === start.id && row.variant === variant);
    let game = apply(initial, root.move).game;
    const trace = [root];
    // The opponent uses the stable policy in both branches. At most three
    // additional plies let the recorded first move face real legal replies.
    for (let ply = 1; ply < 4 && game.phase === 'playing'; ply++) {
      const arm = game.turn === initial.turn ? variant : 'stable';
      const response = await search(game, lock, arm, false);
      game = response.game;
      trace.push(response.trace);
      console.log(start.id, variant, ply + 1, response.trace.move, response.trace.elapsedMs);
    }
    const color = initial.turn;
    const ownCaptures = game.captures[color] - initial.captures[color];
    const opponentCaptures = game.captures[3 - color] - initial.captures[3 - color];
    branches.push({ variant, phase: game.phase, ownCaptures, opponentCaptures, netCaptures: ownCaptures - opponentCaptures, trace });
  }
  write(continuationPath, { format: 1, createdAt: new Date().toISOString(), rootReportSha256: digest(rootsPath), lockSha256: digest(lockPath), toolSha256: digest(__filename), limits: lock.limits, startingCase: start.id, rootChanged: changed.some(row => row.id === start.id), note: 'Four-ply legal continuation diagnostic. Stable opponent on both branches. Net captures within this trace are not a full-board value, WDL, or independent answer.', branches });
}

if (require.main === module) {
  const action = process.argv[2];
  if (process.argv.length !== 3 || !['roots', 'continue'].includes(action)) throw Error('Usage: node benchmark-go-material-holdout.cjs roots|continue');
  (action === 'roots' ? roots() : continueSample()).catch(error => { console.error(error); process.exitCode = 1; });
}
