const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const htmlPath = path.join(__dirname, 'smoke-browser.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
async function run(missing) {
  const summaries = [], out = { textContent: '', after(el) { summaries.push(el); } };
  const document = { getElementById(id) { assert.equal(id, 'out'); return out; }, createElement() { return {}; } };
  const fetch = async relative => ({ ok: !missing, async text() { return fs.readFileSync(path.resolve(__dirname, relative), 'utf8'); } });
  await new AsyncFunction('fetch', 'document', script)(fetch, document);
  return { summaries, out };
}
(async () => {
  const success = await run(false);
  assert.match(success.out.textContent, /final audited military-chess checks: 43 groups total/);
  assert.match(success.out.textContent, /✔ 全部通过/);
  assert.equal(success.summaries[0].className, 'summary-ok');
  const failed = await run(true);
  assert.match(failed.out.textContent, /无法加载 js\/config.js/);
  assert.equal(failed.summaries[0].className, 'summary-fail');
  console.log('Junqi browser smoke harness passed: shared assertion implementation, global module wiring, preloading failure feedback.');
})().catch(error => { console.error(error); process.exitCode = 1; });
