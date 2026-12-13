'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createContext } = require('../games/junqi/tests/ai-fixture.cjs');
const { load, key, createFlagOracle, publicWorlds } = require('../games/junqi/benchmarks/flag-horizon-8102.cjs');

const root = path.resolve(__dirname, '..');
const aiPath = 'games/junqi/js/ai.js';
const measure = new Set(['red-167', 'red-169', 'blue-122', 'blue-128']);
const workerOptions = { timeLimitMs: 900, maxDepth: 3, beliefSamples: 4, nodeLimit: 120000 };
const fallbackOptions = { timeLimitMs: 120, maxDepth: 2, beliefSamples: 2, nodeLimit: 3000 };
const readRevision = revision => execFileSync('git', ['show', `${revision}:${aiPath}`], { cwd: root, encoding: 'utf8' });
const hash = content => createHash('sha256').update(content).digest('hex');

function makeVariant(id, source) {
  const context = createContext();
  vm.runInContext(source, context, { filename: `${id}-junqi-ai.js` });
  return { id, sha256: hash(source), ai: context.JunqiAI };
}

function run(includeCandidate = true) {
  const current = createContext();
  const { positions, sha256 } = load(current);
  const oracle = createFlagOracle(current);
  const exact = readRevision('db98e0e');
  const enumeration = 'const exact=enumerateSmallWorlds(state,model,deadline);';
  assert.equal(exact.split(enumeration).length, 2, 'The dedup-only intervention must replace one line');
  const variants = [
    makeVariant('dedup-only', exact.replace(enumeration, 'const exact={samples:null,nodes:0};')),
    makeVariant('enumeration', exact)
  ];
  if (includeCandidate) variants.push(makeVariant('candidate', fs.readFileSync(path.join(root, aiPath), 'utf8')));

  const probes = [], results = [];
  for (const probe of positions) {
    const recorded = key(probe.recorded);
    const audit = oracle.audit(probe.state);
    const request = current.JunqiAI.createRequest(probe.state, probe.state.turn, false);
    const publicPosition = JSON.stringify(request);
    const worlds = publicWorlds(current, request.state);
    const publicAudits = worlds?.map(world => oracle.audit(world));
    const safeInEveryWorld = publicAudits?.length ? publicAudits[0].safe.filter(move => publicAudits.every(audit => audit.safe.includes(move))) : null;
    probes.push({ id: probe.id, historyLength: probe.state.moveCount, requestSha256: hash(publicPosition), recorded,
      recordedMetrics: probe.sample, recordedForcedReply: audit.failures.get(recorded) ?? null, distinctLegal: audit.moves.length,
      safeInRecordedLayout: audit.safe, independentlyEnumeratedWorlds: worlds?.length ?? null, safeInEveryWorld });
    if (!measure.has(probe.id)) continue;

    const rounds = probe.id === 'blue-128' ? 3 : 1;
    const profiles = [['worker-budget', workerOptions], ['file-fallback-budget', fallbackOptions]];
    if (probe.id === 'blue-128') profiles.push(['worker-depth-2', { ...workerOptions, maxDepth: 2 }]);
    for (const [profile, options] of profiles) {
      for (let round = 0; round < rounds; round++) {
        for (const { id, ai } of round % 2 ? variants.slice().reverse() : variants) {
          const start = performance.now();
          const result = ai.decide(JSON.parse(publicPosition), options);
          const wallMs = +(performance.now() - start).toFixed(2);
          const move = key(result.move);
          assert(audit.moves.some(candidate => key(candidate) === move), `${probe.id} returned an illegal move`);
          const metrics = result.metrics;
          results.push({ probe: probe.id, profile, variant: id, round, move, wallMs, safeInRecordedLayout: audit.safe.includes(move),
            safeInEveryWorld: safeInEveryWorld?.includes(move) ?? null, forcedReply: audit.failures.get(move) ?? null,
            metrics: { depth: metrics.depth, nodes: metrics.nodes, beliefSamples: metrics.beliefSamples,
              beliefUniqueSamples: metrics.beliefUniqueSamples, beliefComplete: metrics.beliefComplete ?? null,
              samplingNodes: metrics.samplingNodes, timedOut: metrics.timedOut, flagSafety: metrics.flagSafety ?? null } });
        }
      }
    }
  }
  return { version: 1, createdAt: new Date().toISOString(), replaySha256: sha256, node: process.version, platform: process.platform,
    cpu: require('node:os').cpus()[0]?.model, rulesSha256: hash(fs.readFileSync(path.join(root, 'games/junqi/js/rules.js'))),
    fixtureSha256: hash(fs.readFileSync(require.resolve('../games/junqi/benchmarks/flag-horizon-8102.cjs'))),
    sourceSha256: Object.fromEntries(variants.map(variant => [variant.id, variant.sha256])), workerOptions, fallbackOptions,
    note: 'Replayed development positions, not a holdout or a match. All searches receive only the public request. Safety tests two opposing turns leading to flag capture, not the game result. The dedup-only variant skips the enumeration call of public baseline db98e0e.', probes, results };
}

if (require.main === module) {
  const [flag, filename, variant] = process.argv.slice(2);
  if (flag !== '--output' || !/^junqi-flag-horizon-[a-z0-9-]+\.json$/.test(filename || '') || (variant && variant !== '--historical-only')) throw Error('Usage: --output junqi-flag-horizon-<name>.json [--historical-only]');
  const report = run(!variant);
  fs.writeFileSync(path.join(root, 'docs', filename), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  for (const row of report.results.filter(row => row.probe === 'blue-128')) console.log(row.profile, row.variant, row.round, row.move, row.safeInEveryWorld, row.metrics.depth, row.metrics.beliefComplete, row.wallMs);
}

module.exports = { run };
