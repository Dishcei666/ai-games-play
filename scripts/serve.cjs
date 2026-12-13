'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const root = fs.realpathSync(path.resolve(__dirname,'..'));
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.ico':'image/x-icon','.wav':'audio/wav','.mp3':'audio/mpeg','.ogg':'audio/ogg'};
const isPublicPath = pathname => !pathname.includes('\0') && !pathname.includes('\\') && !pathname.split('/').some(part=>part.startsWith('.') || /^(?:tests?|benchmarks?|docs?|scripts?|archive|node_modules|coverage)$/i.test(part)) && (pathname==='/' || pathname==='/index.html' || pathname.startsWith('/assets/') || pathname.startsWith('/games/'));
function createPreviewServer() {
  return http.createServer((request,response)=>{
    response.setHeader('Cache-Control','no-store');
    response.setHeader('X-Content-Type-Options','nosniff');
    const fail = (status,message) => { response.writeHead(status,{'Content-Type':'text/plain; charset=utf-8'}); response.end(request.method==='HEAD'?undefined:message); };
    if (!['GET','HEAD'].includes(request.method)) { response.setHeader('Allow','GET, HEAD'); fail(405,'Method not allowed'); return; }
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url,'http://127.0.0.1').pathname); } catch (_) { fail(400,'Invalid URL'); return; }
    // 只提供网页所需资源；不公开版本库、备份、文档或服务器脚本。
    if (!isPublicPath(pathname)) { fail(404,'Not found'); return; }
    let file = path.resolve(root,'.'+pathname);
    if (file!==root && !file.startsWith(root+path.sep)) { fail(404,'Not found'); return; }
    try {
      if (fs.statSync(file).isDirectory()) file = path.join(file,'index.html');
      file = fs.realpathSync(file);
      const realPath = '/' + path.relative(root,file).split(path.sep).join('/');
      if (!file.startsWith(root+path.sep) || !isPublicPath(realPath) || !fs.statSync(file).isFile() || !mime[path.extname(file).toLowerCase()]) { fail(404,'Not found'); return; }
      const data = fs.readFileSync(file);
      response.writeHead(200,{'Content-Type':mime[path.extname(file).toLowerCase()],'Content-Length':data.length});
      response.end(request.method==='HEAD'?undefined:data);
    } catch (_) { fail(404,'Not found'); }
  });
}
if (require.main === module) {
  const args = process.argv.slice(2);
  const portText = args.length===0?'4173':args.length===2&&args[0]==='--port'?args[1]:args.length===1&&args[0].startsWith('--port=')?args[0].slice(7):'';
  if (!/^\d+$/.test(portText) || Number(portText)>65535) { console.error('用法：npm start -- --port 4173（0–65535）'); process.exitCode=1; }
  else {
    const server = createPreviewServer();
    server.on('error',error=>{ console.error('无法启动本机预览：'+error.message); process.exitCode=1; });
    server.listen(Number(portText),'127.0.0.1',()=>console.log('Local: http://127.0.0.1:'+server.address().port+'/'));
    for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>server.close());
  }
}
module.exports = {createPreviewServer};
