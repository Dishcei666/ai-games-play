'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const isTest = name => name === 'smoke.js' || /\.(?:test|integration)\.cjs$/.test(name);
function discover() {
  const dirs = [path.join(root,'tests'),...fs.readdirSync(path.join(root,'games'),{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>path.join(root,'games',e.name,'tests'))];
  return dirs.filter(dir=>fs.existsSync(dir)).flatMap(dir=>fs.readdirSync(dir).filter(isTest).sort().map(name=>({file:path.join(dir,name),group:dir===path.join(root,'tests')?'site':path.basename(path.dirname(dir)),cwd:path.dirname(dir)})));
}
function main(args) {
  const all = discover(), list = args.includes('--list'), groups = args.filter(arg=>arg!=='--list');
  for (const group of groups) if (!all.some(test=>test.group===group)) throw Error('未知测试分组：' + group + '。可用：' + [...new Set(all.map(t=>t.group))].join(', '));
  const tests = all.filter(test=>!groups.length || groups.includes(test.group));
  if (!tests.length) throw Error('未发现测试');
  if (list) { for (const test of tests) console.log(path.relative(root,test.file)); return; }
  let failed = 0;
  for (const test of tests) {
    console.log('\n[test] ' + path.relative(root,test.file));
    const result = spawnSync(process.execPath,[test.file],{cwd:test.cwd,stdio:'inherit',timeout:180000,windowsHide:true});
    if (result.status !== 0 || result.error) { failed++; console.error('[FAIL] ' + path.relative(root,test.file) + (result.error ? ': ' + result.error.message : '')); }
  }
  console.log('\nTest suites: ' + (tests.length-failed) + ' passed, ' + failed + ' failed, ' + tests.length + ' total.');
  if (failed) process.exitCode = 1;
}
if (require.main === module) { try { main(process.argv.slice(2)); } catch(error) { console.error(error.message); process.exitCode = 1; } }
module.exports = { discover };
