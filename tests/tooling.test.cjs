'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const {spawnSync} = require('node:child_process');
const root = path.resolve(__dirname,'..');
const games = require('../assets/catalog.js');
const {validateCatalog,plannedChanges} = require('../scripts/sync-catalog.cjs');
const {discover} = require('../scripts/test.cjs');
const {createPreviewServer} = require('../scripts/serve.cjs');

async function main() {
  validateCatalog();
  assert.equal(plannedChanges().length,0,'Catalog and generated pages must stay in sync');
  assert(Object.isFrozen(games)); assert(games.every(Object.isFrozen));
  const browser = {};
  vm.runInNewContext(fs.readFileSync(path.join(root,'assets/catalog.js'),'utf8'),browser);
  assert.equal(JSON.stringify(browser.GameCatalog),JSON.stringify(games),'Offline browser and Node must use the same catalog');
  const folders = fs.readdirSync(path.join(root,'games'),{withFileTypes:true}).filter(e=>e.isDirectory()&&fs.existsSync(path.join(root,'games',e.name,'index.html'))).map(e=>e.name).sort();
  assert.deepEqual(games.map(g=>g.id).sort(),folders,'Every game page must be registered exactly once');
  const suites = discover();
  assert.equal(new Set(suites.map(s=>s.file)).size,suites.length);
  for (const game of games.filter(g=>g.ready)) assert(suites.some(s=>s.group===game.id),'Playable game missing tests: '+game.id);
  assert(suites.some(s=>s.file.endsWith(path.join('junqi','tests','smoke.js'))),'Discover legacy smoke entry without changing cwd manually');
  const listed = spawnSync(process.execPath,[path.join(root,'scripts/test.cjs'),'--list','minesweeper'],{encoding:'utf8',windowsHide:true});
  assert.equal(listed.status,0); assert.deepEqual(listed.stdout.trim().split(/\r?\n/),suites.filter(s=>s.group==='minesweeper').map(s=>path.relative(root,s.file)));
  const invalid = spawnSync(process.execPath,[path.join(root,'scripts/test.cjs'),'missing-group'],{encoding:'utf8',windowsHide:true});
  assert.equal(invalid.status,1); assert.match(invalid.stderr,/未知测试分组/);

  // Junction/symlink regression without requiring elevated link-creation privileges.
  for (const target of [path.join(root,'docs','private.js'),path.join(root,'.git','private.js'),path.resolve(root,'..','outside.js')]) {
    let reads=0;
    const sandbox={module:{exports:{}},URL,Buffer,__dirname:path.join(root,'scripts'),require:id=>id==='node:fs'?{realpathSync:file=>file===root?root:target,statSync:()=>({isDirectory:()=>false,isFile:()=>true}),readFileSync:()=>{reads++;return Buffer.from('private');}}:id==='node:http'?{createServer:handle=>({handle})}:require(id)};
    vm.runInNewContext(fs.readFileSync(path.join(root,'scripts/serve.cjs'),'utf8'),sandbox);
    let status,body;const response={setHeader(){},writeHead(value){status=value;},end(value){body=value;}};
    sandbox.module.exports.createPreviewServer().handle({method:'GET',url:'/assets/link.js'},response);
    assert.equal(status,404,'A resource link must not expose '+target);assert.equal(reads,0);assert.equal(body,'Not found');
  }

  const server = createPreviewServer();
  const address = await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve(server.address()));});
  const get = (url,method='GET') => new Promise((resolve,reject)=>{
    const req = http.request({host:'127.0.0.1',port:address.port,path:url,method},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));});
    req.on('error',reject);req.end();
  });
  try {
    for (const url of ['/','/index.html',...games.map(g=>'/games/'+g.id+'/')]) {
      const response = await get(url);assert.equal(response.status,200,url);assert.equal(response.headers['cache-control'],'no-store');assert.match(response.headers['content-type'],/^text\/html/);assert(response.body.includes(Buffer.from('siteHeader')));
    }
    const script = await get('/assets/catalog.js');assert.equal(script.status,200);assert.match(script.headers['content-type'],/^text\/javascript/);
    const head = await get('/assets/catalog.js','HEAD');assert.equal(head.status,200);assert.equal(head.body.length,0);assert.equal(Number(head.headers['content-length']),script.body.length);
    for (const url of ['/.git/config','/archive/test.zip','/docs/README.md','/scripts/test.cjs','/package.json','/games/../../.git/config','/games/%2e%2e%2f%2e%2e%2fsecret','/games/..%5c..%5csecret','/games/minesweeper/tests/engine.test.cjs','/games/junqi/tests/smoke.js','/games/junqi/tests/smoke-browser.html','/assets/absent.svg']) assert.equal((await get(url)).status,404,url);
    assert.equal((await get('/assets/%not-valid')).status,400);
    assert.equal((await get('/','POST')).status,405);
  } finally { await new Promise(resolve=>server.close(resolve)); }
  console.log('Tooling checks passed: one catalog, generated pages, suite discovery/filtering, loopback preview, no-cache, HEAD and blocked private paths.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
