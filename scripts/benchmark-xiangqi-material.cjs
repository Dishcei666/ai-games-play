'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const E = require('../games/xiangqi/js/engine.js');
const A = require('../games/xiangqi/js/ai.js');
const {seededOpening, safetyEnvelope} = require('../games/xiangqi/benchmarks/suite.cjs');
const {auditMaterial} = require('../games/xiangqi/benchmarks/material-exchange.cjs');
const {verifyMateProof} = require('../games/xiangqi/benchmarks/mate-oracle.cjs');

const root = path.resolve(__dirname, '..');
const fixtures = [
  {seed:112, openingPlies:29, previous:[39, 66]},
  {seed:1091, openingPlies:47, previous:[71, 67]},
  {seed:1897, openingPlies:56},
  {seed:2819, openingPlies:60}
];
const auditBounds = {maxNodes:120000, timeMs:12000};
const key = move => move.from + ':' + move.to;

async function run(budgets=[1000, 10000]) {
  const sources = ['games/xiangqi/js/engine.js','games/xiangqi/js/ai.js',
    'games/xiangqi/benchmarks/suite.cjs','games/xiangqi/benchmarks/material-exchange.cjs',
    'games/xiangqi/benchmarks/mate-oracle.cjs','scripts/benchmark-xiangqi-material.cjs'];
  const report = {
    revision:execFileSync('git',['rev-parse','HEAD'],{cwd:root, encoding:'utf8', windowsHide:true}).trim(),
    fingerprints:Object.fromEntries(sources.map(source => [
      source, createHash('sha256').update(fs.readFileSync(path.join(root,source))).digest('hex')
    ])),
    node:process.version, budgets, auditBounds, cases:[]
  };

  for (const {seed, openingPlies, previous} of fixtures) {
    const game = seededOpening(seed, openingPlies);
    const envelope = safetyEnvelope(game);
    const candidates = [];
    function add(move, label) {
      if (!E.applyMove(game,move.from,move.to)) throw new Error('Illegal candidate in seed '+seed);
      const existing = candidates.find(item => key(item.move) === key(move));
      if (existing) existing.labels.push(label);
      else candidates.push({move, labels:[label]});
    }
    for (const [coordinates, score] of envelope.scores) {
      if (score < envelope.best - 100) continue;
      const [from,to] = coordinates.split(':').map(Number);
      add({from,to},'short-envelope');
    }
    if (previous) add({from:previous[0],to:previous[1]},'previous-recorded');
    const searches = [];
    for (const timeLimitMs of budgets) {
      const result = await A.search(game,{difficulty:'hard',thinkingTime:'deep',cooperative:false,timeLimitMs});
      if (!result.move || (result.forcedWin && !verifyMateProof(game,result))) {
        throw new Error('Unverified search result in seed '+seed);
      }
      add(result.move,'search-'+timeLimitMs);
      const {move,elapsedMs,depth,nodes,score,stopReason,matePlies,proofStopReason} = result;
      searches.push({budgetMs:timeLimitMs,move,elapsedMs,depth,nodes,score,stopReason,matePlies,proofStopReason});
    }

    for (const candidate of candidates) {
      candidate.shortEnvelope = envelope.scores.get(key(candidate.move));
      candidate.audits = [3,5].map(plies => auditMaterial(game,candidate.move,{...auditBounds,plies}));
    }
    report.cases.push({seed,openingPlies,turn:game.turn,opening:game.moves.map(({from,to}) => ({from,to})),
      shortEnvelopeBest:envelope.best,searches,candidates});
  }
  return report;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && !/^docs[\\/][a-z0-9-]+\.json$/.test(args[0]))) {
    console.error('Usage: node scripts/benchmark-xiangqi-material.cjs [docs/file.json]');
    process.exitCode = 1;
  } else {
    run().then(report => {
      const json = JSON.stringify(report,null,2)+'\n';
      if (args.length) {
        fs.writeFileSync(path.join(root,args[0]),json);
        for (const item of report.cases) console.log(item.seed,
          item.candidates.map(({move,labels,audits}) =>
            move.from+'→'+move.to+' '+labels.join('/')+' '+audits.map(audit => audit.score ?? audit.reason).join(':')
          ).join(' | '));
      } else process.stdout.write(json);
    }).catch(error => {console.error(error);process.exitCode = 1;});
  }
}
