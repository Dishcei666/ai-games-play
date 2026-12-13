'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
const {performance} = require('node:perf_hooks');
const {createHash} = require('node:crypto');
const E = require('../games/xiangqi/js/engine.js');
const suite = require('../games/xiangqi/benchmarks/suite.cjs');
const holdout = require('../games/xiangqi/benchmarks/holdout.cjs');
const defense = require('../games/xiangqi/benchmarks/search-holdout.cjs');
const {verifyMateProof} = require('../games/xiangqi/benchmarks/mate-oracle.cjs');

const root = path.resolve(__dirname, '..');
const sourcePath = 'games/xiangqi/js/ai.js';
const hash = source => createHash('sha256').update(source).digest('hex');

function load(source, clock) {
  const module = {exports:{}};
  vm.compileFunction(source, ['module','require','performance'], {filename:sourcePath})(module, name => {
    if (name !== './engine.js') throw Error('Unexpected Xiangqi dependency: ' + name);
    return E;
  }, clock === 'frozen' ? {now:()=>0} : performance);
  return module.exports;
}

async function run({budgetMs = 3300, rounds = 2, mode = 'fixed', compare = 'db98e0e', matrix = 'cache', maxDepth = mode === 'fixed' ? 3 : 7, nodeLimit = 240000, clock = 'wall', tableCapacity = 50000} = {}) {
  if (!/^[a-z0-9][a-z0-9_./-]*$/i.test(compare)) throw Error('Invalid compare revision');
  if (clock === 'frozen' && !['fixed','nodes'].includes(mode)) throw Error('Frozen clock is only valid for bounded fixed-depth or fixed-node runs');
  if (mode === 'pairs' && matrix !== 'cache') throw Error('Paired mode compares the current default to the selected Git revision');
  const revision = execFileSync('git', ['rev-parse', '--verify', `${compare}^{commit}`], {cwd:root, encoding:'utf8', windowsHide:true}).trim();
  const oldSource = execFileSync('git', ['show', `${revision}:${sourcePath}`], {cwd:root, encoding:'utf8', windowsHide:true});
  const newSource = fs.readFileSync(path.join(root, sourcePath), 'utf8');
  const old = load(oldSource, clock), current = load(newSource, clock);
  const options = {difficulty:'hard', thinkingTime:'deep', maxDepth, nodeLimit, cooperative:false, collectTiming:clock === 'wall'};
  const variants = [{id:'baseline', engine:old, options:{}}];
  if (matrix === 'cache' || matrix === 'all') variants.push(
    {id:'cache-off', engine:current, options:{geometryCache:false}},
    {id:'cache-on', engine:current, options:{geometryCache:true}}
  );
  if (matrix === 'exchange' || matrix === 'all') variants.push(
    {id:'exchange-off', engine:current, options:{orderExchanges:false}},
    {id:'exchange-on', engine:current, options:{orderExchanges:true}}
  );
  if (matrix === 'search' || matrix === 'all') variants.push(
    {id:'stable', engine:current, options:{ttPolicy:'legacy', useRootPvs:false, ttCapacity:tableCapacity}},
    {id:'two-slot', engine:current, options:{ttPolicy:'two-slot', useRootPvs:false, ttCapacity:tableCapacity}},
    {id:'root-pvs', engine:current, options:{ttPolicy:'legacy', useRootPvs:true, ttCapacity:tableCapacity}}
  );
  const samples = [];
  let validationFailure = false;
  const positions = mode === 'pairs' ? suite.openings.slice(0, 2)
    : mode === 'corpus' ? [...suite.cases,...holdout.cases,...defense.cases]
    : ['fixed','nodes'].includes(mode) ? [...suite.openings, ...defense.cases]
    : defense.cases;
  const fixtures = positions.map(item => ({item, game:item.createGame()}));
  const rawMetrics = result => ({
    depth:result.depth, nodes:result.nodes, engineMs:clock === 'wall' ? result.elapsedMs : null,
    stopReason:result.stopReason ?? (result.budgetReached ? 'budget-unspecified-by-baseline' : null),
    move:result.move, score:result.score, proofNodes:result.proofNodes ?? null,
    proofMs:result.proofMs ?? null, proofStopReason:result.proofStopReason ?? null, ordinaryMs:result.ordinaryMs ?? null,
    matePlies:result.matePlies ?? null, geometryHits:result.geometryCacheHits ?? null, evaluationHits:result.evaluationCacheHits ?? null,
    tableEntries:result.tableEntries ?? null, tableHits:result.tableHits ?? null, tableHitsByDepth:result.tableHitsByDepth ?? null,
    tableWrites:result.tableWrites ?? null, tableReplacements:result.tableReplacements ?? null, tableSameKeyUpdates:result.tableSameKeyUpdates ?? null,
    rootPvsProbes:result.rootPvsProbes ?? null, rootPvsResearches:result.rootPvsResearches ?? null
  });
  if (mode === 'pairs') {
    for (const {item:opening, game:initial} of fixtures) for (const candidateSide of ['red','black']) {
      let game = initial, plies = 0;
      const moves = [];
      while (game.status === 'playing' && plies < 30) {
        const engine = game.turn === candidateSide ? current : old;
        const result = await engine.search(game, {...options, timeLimitMs:budgetMs});
        const next = result.move && E.applyMove(game, result.move.from, result.move.to);
        const certificate = result.forcedWin ? verifyMateProof(game, result) : null;
        const legal = !!next;
        moves.push({side:game.turn, variant:engine === current ? 'current' : 'baseline', legal, certificate, ...rawMetrics(result)});
        if (!legal || certificate === false) { validationFailure = true; break; }
        game = next;
        plies++;
      }
      samples.push({opening:opening.id, candidateSide, plies, outcome:validationFailure ? 'validation-failure' : game.status !== 'ended' ? 'undecided' : !game.winner ? 'draw' : game.winner === candidateSide ? 'win' : 'loss', reason:game.reason, moves});
      if (validationFailure) break;
    }
  } else {
    measurements: for (const {item, game} of fixtures) {
      for (let round = 0; round < rounds; round++) {
        for (const variant of round % 2 ? [...variants].reverse() : variants) {
          const start = performance.now();
          const result = await variant.engine.search(game, {
            ...options, timeLimitMs:budgetMs, ...variant.options,
            ...(['fixed','nodes'].includes(mode) ? {forcingSearch:false} : {})
          });
          const wallMs = performance.now() - start;
          const legal = !!result.move && !!E.applyMove(game, result.move.from, result.move.to);
          const certificate = result.forcedWin ? verifyMateProof(game, result) : null;
          samples.push({id:item.id, variant:variant.id, round, wallMs:+wallMs.toFixed(2), legal,
            pass:item.accept ? legal && certificate !== false && !!item.accept(game, result) : null, certificate, ...rawMetrics(result),
            ...(certificate === false ? {invalidMateProof:result.mateProof} : {})});
          if (!legal || certificate === false) { validationFailure = true; break measurements; }
        }
      }
    }
  }
  const summary = {};
  for (const {id} of variants) {
    const rows = samples.filter(row => row.variant === id);
    if (!rows.length) continue;
    summary[id] = {
      count:rows.length, passed:rows.filter(row=>row.pass).length, scored:rows.filter(row=>row.pass!==null).length,
      meanMs:+(rows.reduce((sum,row)=>sum+row.wallMs,0)/rows.length).toFixed(2),
      meanNodes:Math.round(rows.reduce((sum,row)=>sum+row.nodes,0)/rows.length),
      meanDepth:+(rows.reduce((sum,row)=>sum+row.depth,0)/rows.length).toFixed(2),
      stopReasons:rows.reduce((counts,row)=>{const key=row.stopReason ?? 'unreported'; counts[key]=(counts[key] || 0)+1; return counts;},{})
    };
  }
  return {
    baseline:compare, revision, fingerprints:{baseline:hash(oldSource), current:hash(newSource), rules:hash(fs.readFileSync(path.join(root,'games/xiangqi/js/engine.js'))),
      dataset:hash(JSON.stringify(fixtures.map(({item,game})=>({id:item.id,game})))),
      oracles:Object.fromEntries(['suite','holdout','search-holdout','mate-oracle'].map(id=>[id,hash(fs.readFileSync(path.join(root,'games/xiangqi/benchmarks',id+'.cjs')))]))},
    node:process.version, platform:process.platform, cpu:os.cpus()[0]?.model ?? null,
    mode, clock, budgetMs, rounds, validationFailure,
    searchOptions:{...options, ...(mode === 'fixed' || mode === 'nodes' ? {forcingSearch:false} : {})},
    variants:variants.map(({id,options:configuration})=>({id, configuration})),
    nodeDefinition:'negamax, quiescence and proof checkpoints; root-only rule adjudication does not increment checkpoints',
    fixtures:fixtures.map(({item,game})=>({id:item.id,game})), summary, samples
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const config = {};
  let output;
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i], value = args[i + 1];
    if (value === undefined) throw Error('Missing benchmark option');
    if (flag === '--mode' && ['fixed','nodes','corpus','holdout','pairs'].includes(value)) config.mode = value;
    else if (flag === '--compare' && /^[a-z0-9][a-z0-9_./-]*$/i.test(value)) config.compare = value;
    else if (flag === '--matrix' && ['cache','search','exchange','all'].includes(value)) config.matrix = value;
    else if (flag === '--clock' && ['wall','frozen'].includes(value)) config.clock = value;
    else if (flag === '--depth' && /^[1-8]$/.test(value)) config.maxDepth = Number(value);
    else if (flag === '--nodes' && /^[0-9]+$/.test(value) && Number(value) >= 1 && Number(value) <= 1000000) config.nodeLimit = Number(value);
    else if (flag === '--table-capacity' && /^[0-9]+$/.test(value) && Number(value) >= 2 && Number(value) <= 50000) config.tableCapacity = Number(value);
    else if (flag === '--budget' && /^[0-9]+$/.test(value) && Number(value) >= 1 && Number(value) <= 10000) config.budgetMs = Number(value);
    else if (flag === '--rounds' && /^[1-5]$/.test(value)) config.rounds = Number(value);
    else if (flag === '--output' && /^(docs|test-results)[/\\][a-z0-9-]+\.json$/i.test(value)) output = path.resolve(root, value);
    else throw Error('Invalid benchmark option: ' + flag);
  }
  run(config).then(report => {
    if (output) fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report.mode === 'pairs' ? report.samples : report.summary, null, 2));
    if (report.validationFailure) process.exitCode = 1;
  }).catch(error => { console.error(error); process.exitCode = 1; });
}

module.exports = {run};
