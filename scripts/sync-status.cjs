'use strict';
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const catalog=require('../assets/catalog.js');
const {discover}=require('./test.cjs');
const source=path.join(root,'docs','项目状态.json'), target=path.join(root,'docs','项目状态.md');
function readStatus(){
  const status=JSON.parse(fs.readFileSync(source,'utf8'));
  if(status.format!==1||!/^\d{4}-\d{2}-\d{2}$/.test(status.updated)||!Array.isArray(status.games)||status.games.length!==catalog.length||new Set(status.games.map(g=>g.id)).size!==catalog.length)throw Error('项目状态清单格式无效');
  for(const game of catalog){const record=status.games.find(r=>r.id===game.id);if(!record||typeof record.rules!=='string'||!(record.save===null||Number.isInteger(record.save)&&record.save>0)||!['features','limits','next','worker'].every(k=>typeof record[k]==='string'&&record[k]))throw Error('项目状态缺少有效字段：'+game.id);}
  return status;
}
function render(){
  const data=readStatus(),pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')),suites=discover();
  const escape=value=>String(value).replace(/\|/g,'／').replace(/\r?\n/g,' ');
  const lines=['# 项目当前状态','','本文件由 `docs/项目状态.json` 生成；当前事实以此为准。历史验收记录仅用于追溯，不覆盖本表。','','平台版本：**'+pkg.version+'** · 更新日期：'+data.updated+'。规则、存档、每日算法独立版本管理；平台升级不自动重置游戏存档。','','| 游戏 | 规则 / 存档 | 当前能力 | Worker | 已知边界 | Node 套件 | 下一优先级 |','|---|---|---|---|---|---|---|'];
  if(data.focus)lines.splice(6,0,'当前重心：**'+data.focus.primary+'**。'+data.focus.retained,'','推进顺序：'+data.focus.priorities.join(' → ')+'。','');
  for(const game of catalog){const r=data.games.find(r=>r.id===game.id);lines.push('| '+[game.name,(r.ruleVariants?Object.values(r.ruleVariants).join('、'):r.rules)+' / '+(r.save===null?'无动态存档':'v'+r.save),r.features,r.worker,r.limits,suites.filter(s=>s.group===game.id).length,r.next].map(escape).join(' | ')+' |');}
  lines.push('','## 兼容与验证','','- '+data.verification.node,'- '+data.verification.browser,'- 每日算法保持原命名空间：`2048-daily-v1`、`sliding-daily-v1`、`bj-s17-daily-v1`。修改算法必须明确升级命名空间，不能悄悄改变既有日期的题目。','- 军棋战报 v2 与实时存档 v1 是不同用途；旧 v1 战报不凭空生成历史。数独旧进度继续可用，旧难度记录保留来源说明。','- 浏览器禁用 Worker 或直接文件打开受限时允许有界兼容计算，不能声称它仍在后台线程。','- 生产资源由 `npm run build` 生成到 `dist/`，只含大厅、共享资源和游戏资源；发布清单带版本与 SHA-256。','- 运行 `npm run check:status` 检查本文与清单一致；维护时修改 JSON 后运行 `npm run sync:status`。','');
  return lines.join('\n');
}
if(require.main===module){try{const text=render();if(process.argv.includes('--check')){if(!fs.existsSync(target)||fs.readFileSync(target,'utf8')!==text)throw Error('项目状态文档过期，请运行 npm run sync:status');console.log('Project status is in sync.');}else{fs.writeFileSync(target,text);console.log('Project status generated.');}}catch(error){console.error(error.message);process.exitCode=1;}}
module.exports={readStatus,render};
