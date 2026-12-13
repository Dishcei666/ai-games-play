'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { createContext } = require('../games/junqi/tests/ai-fixture.cjs');
const { key } = require('../games/junqi/benchmarks/flag-horizon-8102.cjs');
const fixture = require.resolve('../games/junqi/benchmarks/flag-safety-qualification-20261112.cjs');
const { cases, profiles, qualifyRules } = require(fixture);

const root = path.resolve(__dirname, '..');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const fingerprint = file => hash(fs.readFileSync(path.resolve(root, file), 'utf8').replace(/\r\n/g, '\n'));

function run() {
  const context = createContext();
  const ai = context.JunqiAI;
  const expected = cases.map(spec => ({ id: spec.id, ...qualifyRules(context, spec) }));
  const rows = [];
  for (const { id, game, legal, safe } of expected) {
    const request = JSON.stringify(ai.createRequest(game, game.turn, false));
    for (let round = 0; round < 3; round++) {
      const entries = Object.entries(profiles);
      if (round % 2) entries.reverse();
      for (const [profile, options] of entries) {
        const input = JSON.parse(request), started = performance.now();
        const { move, metrics } = ai.decide(input, options);
        const wallMs = +(performance.now() - started).toFixed(2);
        const action = key(move);
        const passed = legal.includes(action) && metrics.publicInformationOnly && metrics.beliefComplete &&
          metrics.beliefUniqueSamples === 2 && metrics.nodes <= options.nodeLimit &&
          (safe.length ? safe.includes(action) && metrics.flagSafety?.status === 'applied' : metrics.flagSafety?.status === 'no-filter');
        rows.push({ id, profile, round: round + 1, action, passed, wallMs, ...metrics });
      }
    }
  }
  return {
    format: 1, date: new Date().toISOString(), node: process.version, platform: process.platform, cpu: os.cpus()[0]?.model,
    sources: Object.fromEntries([fixture, __filename, 'games/junqi/js/ai.js', 'games/junqi/js/rules.js',
      'games/junqi/js/board-spec.js', 'games/junqi/benchmarks/flag-horizon-8102.cjs'].map(file => [path.basename(file), fingerprint(file)])),
    profiles, note: 'Two engine parameter sets from real Worker and file-client modes. These are timed Node calls; browser I/O is not measured. Constructed positions and repeated calls do not measure match strength.',
    cases: expected.map(({ game, ...item }) => item), rows
  };
}

if (require.main === module) {
  const [flag, output, ...rest] = process.argv.slice(2);
  if (flag && (flag !== '--output' || !/^junqi-flag-qualification-[a-z0-9-]+\.json$/.test(output || '') || rest.length)) {
    throw Error('Usage: node scripts/benchmark-junqi-flag-qualification.cjs [--output junqi-flag-qualification-<name>.json]');
  }
  const report = run();
  if (output) fs.writeFileSync(path.join(root, 'docs', output), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  const passed = report.rows.filter(row => row.passed).length;
  console.log(`Junqi qualification: ${passed}/${report.rows.length} timed decisions passed`);
  for (const [id, rows] of Map.groupBy(report.rows, row => `${row.id} ${row.profile}`)) {
    console.log(id, rows.map(row => `${row.action} ${row.wallMs}ms ${row.flagSafety?.status || 'skipped'}`).join(' | '));
  }
  assert.equal(passed, report.rows.length);
}
