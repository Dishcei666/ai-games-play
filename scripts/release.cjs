'use strict';
// 发布目录只从白名单生成；它不包含源码仓库、测试、文档和开发依赖。
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const {isDeepStrictEqual} = require('node:util');
const DEFAULT_ROOT = path.resolve(__dirname, '..');
const EXTENSIONS = new Set(['.html','.js','.css','.json','.svg','.png','.jpg','.jpeg','.webp','.ico','.wav','.mp3','.ogg','.woff','.woff2','.ttf']);
const PRIVATE = /^(?:tests?|benchmarks?|docs?|scripts?|archive|node_modules|coverage|dist|\.git|\.agents|\.codex)$/i;
const SECRET = /-----BEGIN (?:(?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY|PGP PRIVATE KEY BLOCK)-----|\b(?:ghp|gho|github_pat)_[A-Za-z0-9_]{30,}|\bAKIA[0-9A-Z]{16}\b|\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}/;
const slash = text => text.split(path.sep).join('/');
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
function runtimeFiles(root = DEFAULT_ROOT) {
  root = fs.realpathSync(root);
  const files = [];
  function visit(relative) {
    const absolute = path.join(root, relative), info = fs.lstatSync(absolute);
    if (info.isSymbolicLink()) throw Error('发布资源不能是符号链接：'+relative);
    if (info.isDirectory()) {
      for (const name of fs.readdirSync(absolute).sort()) {
        if (name.startsWith('.') || PRIVATE.test(name)) continue;
        visit(path.join(relative,name));
      }
    } else if (info.isFile() && EXTENSIONS.has(path.extname(relative).toLowerCase())) {
      const publicName = slash(relative);
      if (/\.html$/i.test(relative) && publicName!=='index.html' && !/^games\/[^/]+\/index\.html$/.test(publicName)) return;
      if (/(?:^|\/)(?:package(?:-lock)?\.json|.*\.(?:test|integration)\.js|.*\.map|release-manifest\.json)$/i.test(publicName)) return;
      const data = fs.readFileSync(absolute);
      if (['.html','.js','.css','.json','.svg'].includes(path.extname(relative).toLowerCase())) {
        if (SECRET.test(data.toString('utf8'))) throw Error('发布资源疑似包含凭据：'+publicName);
      }
      files.push({path:publicName,bytes:data.length,sha256:hash(data),data});
    }
  }
  for (const name of ['index.html','assets','games']) visit(name);
  return files.sort((a,b)=>a.path.localeCompare(b.path));
}
function validateFiles(files) {
  const names = new Set(files.map(file=>file.path));
  function reference(file, raw) {
    if (!raw || /^(?:#|data:|blob:|mailto:|https?:|\/\/)/i.test(raw)) return;
    let target;
    try { target = decodeURIComponent(raw.split(/[?#]/)[0]); } catch (_) { throw Error('资源地址编码无效：'+file.path); }
    if (!target) return;
    if (target.includes('\\') || /^[a-z]+:/i.test(target)) throw Error('资源地址无效：'+file.path+' -> '+raw);
    target = path.posix.normalize(target.startsWith('/')?target.slice(1):path.posix.join(path.posix.dirname(file.path),target));
    if (target.endsWith('/')) target+='index.html';
    if (!names.has(target) && !names.has(target+'/index.html')) throw Error('发布后资源不存在：'+file.path+' -> '+raw);
  }
  for (const file of files) {
    const content = file.data.toString('utf8');
    if (file.path.endsWith('.html')) for (const match of content.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/g)) reference(file,match[1]);
    if (/\.(?:css|svg)$/.test(file.path)) for (const match of content.matchAll(/url\(\s*["']?([^\s)"']+)["']?\s*\)/g)) reference(file,match[1]);
    if (file.path.endsWith('.js')) {
      new vm.Script(content,{filename:file.path});
      for (const call of content.matchAll(/\bimportScripts\s*\(([^)]+)\)/g)) for (const match of call[1].matchAll(/["']([^"']+)["']/g)) reference(file,match[1]);
      // Worker 的字符串 URL 相对于文档，而 importScripts 相对于 Worker 文件。
      for (const match of content.matchAll(/(?:new\s+(?:(?:window|globalThis)\.)?Worker\s*\(\s*|\bworkerUrl\s*:\s*)["']([^"']+)["']/g)) {
        const page=file.path.startsWith('games/')?file.path.split('/').slice(0,2).join('/')+'/index.html':'index.html';
        reference({path:page},match[1]);
      }
      // 象棋以当前脚本 URL 为基准构造 Worker，故此类地址相对于 JS 文件。
      for(const match of content.matchAll(/new\s+(?:(?:window|globalThis)\.)?Worker\s*\(\s*new\s+URL\(\s*["']([^"']+)["']\s*,\s*scriptURL\s*\)/g))reference(file,match[1]);
    }
  }
  const games = files.filter(file=>/^games\/[^/]+\/index\.html$/.test(file.path)).map(file=>file.path.split('/')[1]).sort();
  if (!names.has('index.html') || !games.length) throw Error('发布目录缺少大厅或游戏入口');
  return games;
}
function plan(root = DEFAULT_ROOT) {
  const files = runtimeFiles(root), games = validateFiles(files);
  const pkg = JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
  const statusPath=path.join(root,'docs','项目状态.json');
  let versions={};
  if(fs.existsSync(statusPath)){
    const status=JSON.parse(fs.readFileSync(statusPath,'utf8'));
    if(status.format!==1||!Array.isArray(status.games)||JSON.stringify(status.games.map(game=>game.id).sort())!==JSON.stringify(games))throw Error('发布版本清单与游戏入口不一致');
    versions=Object.fromEntries(status.games.map(({id,rules,ruleVariants,save,clock,report,daily,generation,levels,learning,puzzleSession,records,stats,ai})=>[id,Object.fromEntries(Object.entries({rules,ruleVariants,save,clock,report,daily,generation,levels,learning,puzzleSession,records,stats,ai}).filter(([,value])=>value!==undefined))]));
  }
  return {files,manifest:{format:1,platformVersion:pkg.version,games,versions,files:files.map(({path,bytes,sha256})=>({path,bytes,sha256}))}};
}
function build(root = DEFAULT_ROOT) {
  root = fs.realpathSync(root);
  const result = plan(root), output = path.resolve(root,'dist');
  // 删除前校验固定的生成目录，并拒绝 junction/symlink，绝不接受任意输出路径。
  if (path.dirname(output)!==root || path.basename(output)!=='dist') throw Error('生成目录越界');
  if (fs.existsSync(output) && (fs.lstatSync(output).isSymbolicLink() || fs.realpathSync(output)!==output)) throw Error('生成目录不能是链接');
  fs.rmSync(output,{recursive:true,force:true});
  for (const file of result.files) {
    const target = path.join(output,file.path); fs.mkdirSync(path.dirname(target),{recursive:true}); fs.writeFileSync(target,file.data);
  }
  fs.writeFileSync(path.join(output,'assets','release-manifest.json'),JSON.stringify(result.manifest,null,2)+'\n');
  verify(root, result.manifest);
  return result.manifest;
}
function verify(root = DEFAULT_ROOT, sourceManifest) {
  const output = path.join(fs.realpathSync(root),'dist');
  if (fs.lstatSync(output).isSymbolicLink()) throw Error('生成目录不能是链接');
  const manifest = JSON.parse(fs.readFileSync(path.join(output,'assets','release-manifest.json'),'utf8'));
  if (manifest.format!==1 || !Array.isArray(manifest.files) || !manifest.files.length) throw Error('发布清单无效');
  const actual = [];
  function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
      const absolute = path.join(dir,name), relative = slash(path.relative(output,absolute)), info = fs.lstatSync(absolute);
      if (info.isSymbolicLink()) throw Error('生成目录含链接：'+relative);
      if (info.isDirectory()) walk(absolute);
      else actual.push(relative);
    }
  }
  walk(output);
  const expected = manifest.files.map(file=>file.path).concat('assets/release-manifest.json').sort();
  if (new Set(expected).size!==expected.length || JSON.stringify(actual.sort())!==JSON.stringify(expected)) throw Error('发布目录存在遗漏或额外文件');
  const files = manifest.files.map(file=>{
    if (typeof file.path!=='string' || file.path.includes('\\') || path.posix.normalize(file.path)!==file.path || file.path.startsWith('../') || file.path.startsWith('/') || !/^(?:index\.html|(?:assets|games)\/)/.test(file.path) || file.path.split('/').some(part=>part.startsWith('.')||PRIVATE.test(part)) || !EXTENSIONS.has(path.extname(file.path))) throw Error('发布清单路径无效');
    const data = fs.readFileSync(path.join(output,file.path));
    if (data.length!==file.bytes || hash(data)!==file.sha256) throw Error('发布文件校验失败：'+file.path);
    if (['.html','.js','.css','.json','.svg'].includes(path.extname(file.path)) && SECRET.test(data.toString('utf8'))) throw Error('发布资源疑似包含凭据：'+file.path);
    return {...file,data};
  });
  const games = validateFiles(files);
  if (JSON.stringify(games)!==JSON.stringify(manifest.games)) throw Error('发布清单游戏入口不一致');
  if (!isDeepStrictEqual(manifest, sourceManifest ?? plan(root).manifest)) {
    throw Error('dist 与当前源码不一致，请运行 npm run build 后再发布');
  }
  return manifest;
}
if (require.main===module) {
  try {
    const arg = process.argv[2];
    if (process.argv.length>3 || arg && !['--check','--verify'].includes(arg)) throw Error('用法：node scripts/release.cjs [--check|--verify]');
    const manifest = arg==='--check'?plan().manifest:arg==='--verify'?verify():build();
    console.log(`Release ${manifest.platformVersion}: ${manifest.games.length} game entries, ${manifest.files.length} runtime files; ${arg==='--check'?'source checked':arg==='--verify'?'dist verified':'dist built and verified'}.`);
  } catch(error) { console.error(error.message);process.exitCode=1; }
}
module.exports = {runtimeFiles,validateFiles,plan,build,verify};
