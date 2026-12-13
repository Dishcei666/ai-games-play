'use strict';
const fs = require('node:fs');
const path = require('node:path');
const games = require('../assets/catalog.js');
const root = path.resolve(__dirname, '..');
const escapeHtml = text => String(text).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function validateCatalog() {
  const ids = new Set();
  if (!Array.isArray(games) || !games.length) throw Error('游戏清单不能为空');
  for (const game of games) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(game.id) || ids.has(game.id)) throw Error('游戏 ID 无效或重复：' + game.id);
    ids.add(game.id);
    for (const key of ['name','summary','description','detail','imageAlt','action','category']) if (typeof game[key] !== 'string' || !game[key].trim()) throw Error('游戏字段缺失：' + game.id + '.' + key);
    if (!game.name || !game.summary || !game.description || !game.action || typeof game.ready !== 'boolean') throw Error('游戏元数据无效：' + game.id);
    for (const file of ['games/' + game.id + '/index.html', 'assets/' + game.id + '-preview.svg']) if (!fs.existsSync(path.join(root,file))) throw Error('游戏入口或预览缺失：' + file);
  }
}
function card(game) {
  const id = game.id, name = escapeHtml(game.name), description = escapeHtml(game.description);
  if (!game.ready) return `      <a class="upcoming-card" href="games/${id}/index.html"><img src="assets/${id}-preview.svg" alt="${escapeHtml(game.imageAlt)}" width="90" height="68"><div><h3>${name}</h3><p>${description}</p></div><span>筹备中 →</span></a>`;
  return `      <a class="game-card" href="games/${id}/index.html" data-game="${id}"><div class="game-cover"><img src="assets/${id}-preview.svg" alt="${escapeHtml(game.imageAlt)}" width="550" height="230"></div><div class="game-card-body"><h3>${name}</h3><p>${escapeHtml(game.summary)}</p><span aria-hidden="true">→</span></div></a>`;
}
function replaceRegion(html, kind, content) {
  const start = `<!-- catalog:${kind}:start -->`, end = `<!-- catalog:${kind}:end -->`;
  const from = html.indexOf(start), to = html.indexOf(end);
  if (from < 0 || to < from) throw Error('首页缺少生成区域：' + kind);
  return html.slice(0,from+start.length) + '\n' + content + '\n      ' + html.slice(to);
}
function htmlFiles(dir) {
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry => entry.isDirectory() ? htmlFiles(path.join(dir,entry.name)) : entry.name.endsWith('.html') ? [path.join(dir,entry.name)] : []);
}
function plannedChanges() {
  validateCatalog();
  const homePath = path.join(root,'index.html');
  let home = fs.readFileSync(homePath,'utf8');
  home = replaceRegion(home,'ready',games.filter(g=>g.ready).map(card).join('\n'));
  home = replaceRegion(home,'upcoming',games.filter(g=>!g.ready).map(card).join('\n'));
  if (!/<section id="upcomingSection"(?: hidden)?>/.test(home)) throw Error('首页缺少筹备区域容器');
  home = home.replace(/<section id="upcomingSection"(?: hidden)?>/, '<section id="upcomingSection"' + (games.some(g=>!g.ready)?'':' hidden') + '>');
  const changes = [];
  for (const file of [homePath,...htmlFiles(path.join(root,'games'))]) {
    const original = fs.readFileSync(file,'utf8');
    let content = file === homePath ? home : original;
    const catalogPath = path.relative(path.dirname(file),path.join(root,'assets','catalog.js')).split(path.sep).join('/');
    if (!content.includes('src="' + catalogPath + '"')) {
      const script = /<script\s+src="[^"]*\bsite\.js"\s*><\/script>/;
      if (!script.test(content)) throw Error('页面缺少共享导航脚本：' + path.relative(root,file));
      content = content.replace(script,'<script src="' + catalogPath + '"></script>$&');
    }
    if (content !== original) changes.push({file,content});
  }
  return changes;
}
if (require.main === module) {
  try {
    if (process.argv.slice(2).some(arg=>arg!=='--check')) throw Error('用法：node scripts/sync-catalog.cjs [--check]');
    const changes = plannedChanges();
    if (process.argv.includes('--check')) {
      if (changes.length) throw Error('清单与页面不同步，请运行 npm run sync:catalog：\n' + changes.map(c=>path.relative(root,c.file)).join('\n'));
      console.log('Catalog pages are in sync.');
    } else {
      for (const change of changes) fs.writeFileSync(change.file,change.content,'utf8');
      console.log('Catalog synchronized: ' + changes.length + ' page(s).');
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { validateCatalog, plannedChanges };
