'use strict';
const {execFileSync} = require('node:child_process');
const git = (args,input) => execFileSync('git', args, {input,cwd:require('node:path').resolve(__dirname,'..'),maxBuffer:64*1024*1024});
const items = git(['ls-files','-s','-z']).toString().split('\0').filter(Boolean);

const patterns = [
  ['private path', /(?:[a-z]:[\\/]+(?:users|documents and settings)[\\/]+|\/(?:Users|home)\/[^/\s]+\/)/i],
  ['personal email', /\b[\w.+-]+@(?![\w.-]*users\.noreply\.github\.com\b)[\w-]+(?:\.[\w-]+)+\b/i],
  ['credential', /(?:gh[pousr]_|github_pat_|sk-(?:proj-)?)[a-zA-Z0-9_-]{25,}|AKIA[A-Z0-9]{16}|-----BEGIN (?:[\w ]+ )?PRIVATE KEY-----/],
  ['private network', /\b(?:192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/]
];
const failed = [];
const batch = git(['cat-file','--batch'],items.map(item=>item.split(' ')[1]).join('\n')+'\n');
let offset=0;
for (const item of items) {
  const [meta, file] = item.split('\t');
  const [mode, oid, stage] = meta.split(' ');
  const end=batch.indexOf(10,offset);
  const [identity,type,size]=batch.toString('utf8',offset,end).split(' ');
  if(identity!==oid || type!=='blob') throw Error('Invalid staged object: '+file);
  const bytes=batch.subarray(end+1,end+1+Number(size));
  offset=end+2+Number(size);
  if (!/^100(644|755)$/.test(mode) || stage!=='0' || /(?:^|\/)(?:archive|working files|dist|node_modules|test-results|playwright-report|\.env[^/]*)(?:\/|$)|\.(?:zip|bak|docx?|mp4|pem|key)$/i.test(file)) {
    failed.push([file,'excluded file']); continue;
  }
  if (bytes.includes(0)) {
    if (!/\.(?:webp|png|jpe?g|woff2?)$/i.test(file)) failed.push([file,'unexpected binary']);
    continue;
  }
  const source = bytes.toString('utf8');
  for (const [label,pattern] of patterns) if(pattern.test(source)) failed.push([file,label]);
}
if (failed.length) {
  console.error(failed);
  process.exitCode = 1;
} else console.log('Checked '+items.length+' files in the Git index.');
