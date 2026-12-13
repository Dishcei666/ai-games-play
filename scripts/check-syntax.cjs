'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname,'..');
const skip = new Set(['.git','.codex','.agents','node_modules','archive','dist','coverage','playwright-report','test-results']);
let count = 0;
function visit(dir) {
  for (const entry of fs.readdirSync(dir,{withFileTypes:true})) {
    if (entry.name.startsWith('.') || skip.has(entry.name) || entry.name.startsWith('AI 游戏集')) continue;
    const file = path.join(dir,entry.name);
    if (entry.isDirectory()) visit(file);
    else if (entry.isFile() && /\.(?:js|cjs)$/.test(entry.name)) { new vm.Script(fs.readFileSync(file,'utf8'),{filename:path.relative(root,file)});count++; }
  }
}
try { visit(root);console.log(`Syntax checked: ${count} JavaScript files.`); } catch(error) { console.error(error);process.exitCode=1; }
