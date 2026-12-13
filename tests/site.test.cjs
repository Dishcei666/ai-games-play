const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {pathToFileURL, fileURLToPath} = require('node:url');
const root = path.resolve(__dirname, '..');
const catalog = require('../assets/catalog.js');
function walk(dir) { return fs.readdirSync(dir, {withFileTypes:true}).flatMap(e => e.isDirectory() ? walk(path.join(dir,e.name)) : [path.join(dir,e.name)]); }
const files = [path.join(root,'index.html'),...walk(path.join(root,'games')),...walk(path.join(root,'assets'))];
let links = 0, scripts = 0;
for (const file of files.filter(f => f.endsWith('.html'))) {
  const text = fs.readFileSync(file,'utf8');
  const ids = [...text.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(ids.length,new Set(ids).size,'Duplicate ids: '+path.relative(root,file));
  assert(text.includes('id="siteHeader"'),'Shared header missing: '+file);
  assert(text.includes('site.js'),'Shared navigation missing: '+file);
  assert(text.includes('catalog.js'),'Shared catalog missing: '+file);
  assert(text.indexOf('catalog.js')<text.indexOf('site.js'),'Catalog must load before navigation: '+file);
  for (const [,raw] of text.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (/^(?:#|https?:|data:|mailto:)/.test(raw)) continue;
    const target = path.resolve(path.dirname(file),decodeURIComponent(raw.split(/[?#]/)[0]));
    assert(target.startsWith(root+path.sep),'Link escapes collection: '+raw);
    assert(fs.existsSync(target),'Broken reference '+path.relative(root,file)+' -> '+raw);
    links++;
  }
}
for (const file of files.filter(f=>f.endsWith('.js')&&!f.includes(path.sep+'tests'+path.sep))) {
  new Function(fs.readFileSync(file,'utf8')); scripts++;
}
const readyGames = catalog.filter(g=>g.ready).map(g=>g.id);
const upcomingGames = catalog.filter(g=>!g.ready).map(g=>g.id);
const gameIds = [...readyGames,...upcomingGames];
for (const id of gameIds) {
  assert(fs.existsSync(path.join(root,'games',id,'index.html')));
  assert(fs.existsSync(path.join(root,'assets',id+'-preview.svg')));
  const page = fs.readFileSync(path.join(root,'games',id,'index.html'),'utf8');
  assert(page.includes('data-page="'+id+'"'),'Game page must identify the active route: '+id);
}
for (const id of upcomingGames) {
  const page = fs.readFileSync(path.join(root,'games',id,'index.html'),'utf8');
  assert(page.includes('尚未开放游玩'),'Future game must be clearly unavailable');
  assert(!/<button\b/i.test(page),'Future game must not show nonfunctional play buttons: '+id);
}
const home = fs.readFileSync(path.join(root,'index.html'),'utf8');
assert(!home.includes('catalogCount'),'The retired lobby ready-count banner must not return');
assert.equal(/<section id="upcomingSection" hidden>/.test(home),upcomingGames.length===0,'Empty upcoming section must be hidden');
assert.equal((home.match(/class="game-card"/g)||[]).length,readyGames.length,'Playable card count');
assert.equal((home.match(/class="upcoming-card"/g)||[]).length,upcomingGames.length,'Upcoming card count');
for (const id of readyGames) {
  assert.match(home,new RegExp('<a class="game-card" href="games/'+id+'/index\\.html"'),'Ready game missing from playable cards: '+id);
  const page = fs.readFileSync(path.join(root,'games',id,'index.html'),'utf8');
  assert(!page.includes('尚未开放游玩'),'Ready game must provide a playable page: '+id);
}
for (const id of upcomingGames) {
  assert.match(home,new RegExp('<a class="upcoming-card" href="games/'+id+'/index\\.html"'),'Future game missing from upcoming cards: '+id);
}
const navigation = fs.readFileSync(path.join(root,'assets','site.js'),'utf8');
for (const page of ['home',...gameIds]) {
  const lifecycle = [];
  class CustomEvent {
    constructor(type, options = {}) { this.type = String(type); this.detail = options.detail ?? null; }
  }
  const navFixture = {
    scrollLeft:0,clientWidth:300,scrollWidth:1100,events:{},
    children:[{offsetLeft:0,offsetWidth:100},{offsetLeft:1000,offsetWidth:100}],
    getBoundingClientRect(){return {left:0,right:300};},
    querySelector(){return {getBoundingClientRect(){return page==='arrow-clear'?{left:380,right:480}:{left:20,right:120};}};},
    addEventListener(name,fn){this.events[name]=fn;},
    scrollBy({left}){this.scrollLeft=Math.max(0,Math.min(this.scrollWidth-this.clientWidth,this.scrollLeft+left));this.events.scroll();}
  };
  const rail={clientWidth:300};
  const previous={addEventListener(name,fn){this[name]=fn;}},next={addEventListener(name,fn){this[name]=fn;}};
  const header = {innerHTML:'',querySelector(selector){assert.equal(selector,'.site-nav');return navFixture;}};
  const button = {events:{},attrs:{},addEventListener(name,fn){this.events[name]=fn;},setAttribute(name,value){this.attrs[name]=value;},focus(){this.focused=true;}};
  const close = {addEventListener(name,fn){this[name]=fn;}};
  const dialog = {events:{},innerHTML:'',open:false,setAttribute(){},addEventListener(name,fn){this.events[name]=fn;},querySelector(){return close;},showModal(){this.open=true;lifecycle.push('dialog:open');},close(){this.open=false;lifecycle.push('dialog:closed');this.events.close();}};
  const document = {currentScript:{src:pathToFileURL(path.join(root,'assets','site.js')).href},body:{dataset:{page},append(node){assert.equal(node,dialog);}},getElementById(id){return {siteHeader:header,allGamesButton:button,siteNavRail:rail,navPrevious:previous,navNext:next}[id]??null;},querySelectorAll(){return [];},createElement(tag){assert.equal(tag,'dialog');return dialog;},dispatchEvent(event){assert(event instanceof CustomEvent);assert.equal(event.type,'collection-menu-change');assert.equal(typeof event.detail.open,'boolean');lifecycle.push('event:'+(event.detail.open?'open':'close')+':'+(dialog.open?'open':'closed'));return true;}};
  vm.runInNewContext(navigation,{document,URL,CustomEvent,GameCatalog:catalog});
  assert.equal(navFixture.scrollLeft,page==='arrow-clear'?180:0,'Current page should scroll fully into the navigation viewport');
  assert(!header.innerHTML.includes('离线也能玩'));
  assert.equal(previous.hidden,false);
  assert.equal(next.hidden,false);
  const beforeScroll=navFixture.scrollLeft;
  next.click();
  assert(navFixture.scrollLeft>beforeScroll,'Next arrow must browse later games');
  previous.click();
  assert.equal(navFixture.scrollLeft,beforeScroll,'Previous arrow must browse earlier games');
  rail.clientWidth=1200;
  navFixture.events.scroll();
  assert.equal(previous.hidden,true,'Arrows disappear when all links fit');
  assert.equal(next.hidden,true);
  assert(dialog.innerHTML.includes(readyGames.length+' 款已开放'),'Menu counts must reflect availability');
  assert.equal(dialog.innerHTML.includes('款筹备中'),upcomingGames.length>0);
  if(upcomingGames.length)assert(dialog.innerHTML.includes(upcomingGames.length+' 款筹备中'));
  assert.equal((header.innerHTML.match(/aria-current="page"/g)||[]).length,1,'Exactly one active navigation item: '+page);
  for (const id of gameIds) {
    const target = pathToFileURL(path.join(root,'games',id,'index.html')).href;
    assert(header.innerHTML.includes('href="'+target+'"'),'Missing navigation route: '+id);
    assert(dialog.innerHTML.includes('href="'+target+'"'),'Missing menu route: '+id);
    const anchor = [...header.innerHTML.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].find(match=>match[1]===target);
    assert(anchor,'Navigation anchor must exist: '+id);
    assert.equal(anchor[2].includes('class="nav-soon"'),upcomingGames.includes(id),'Navigation availability badge: '+id);
  }
  for (const html of [header.innerHTML,dialog.innerHTML]) {
    for (const [,raw] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      assert.equal(new URL(raw).protocol,'file:','Shared navigation must work offline');
      assert(fs.existsSync(fileURLToPath(raw)),'Broken generated reference: '+raw);
    }
  }
  assert.equal((header.innerHTML.match(/class="nav-soon"/g)||[]).length,upcomingGames.length);
  button.events.click();
  assert.equal(dialog.open,true);
  assert.equal(button.attrs['aria-expanded'],'true');
  close.click();
  assert.equal(dialog.open,false);
  assert.equal(button.attrs['aria-expanded'],'false');
  assert.equal(button.focused,true,'Closing the menu must restore keyboard focus');
  button.focused=false;
  document.activeElement={id:'board1'};
  dialog.events.close();
  assert.equal(button.focused,false,'A delayed close must not steal focus from the game');
  assert.deepEqual(lifecycle,['event:open:closed','dialog:open','dialog:closed','event:close:closed'],'Menu must pause games before opening and resume them after closing: '+page);
  button.events.click();
  dialog.events.close();
  assert.equal(button.attrs['aria-expanded'],'true','A stale close cannot resume a game under a reopened menu');
  dialog.close();
  assert.equal(button.focused,false,'Keep a newly focused board when the native close event arrives');
}
console.log(`Site checks passed: ${links} local references, ${scripts} JS files, ${gameIds.length} game routes, unique IDs, offline navigation and game menu.`);
