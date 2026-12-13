const fs=require('fs'),vm=require('vm'),assert=require('assert');
const context={window:{},console,Date,JSON,Math};vm.createContext(context);
for(const f of ['js/config.js','js/board-spec.js','js/game-state.js','js/rules.js','js/ai.js','js/replay.js'])vm.runInContext(fs.readFileSync(f,'utf8'),context,{filename:f});
const {JunqiBoard:B,JunqiState:S,JunqiRules:R,JunqiAI:AI}=context.window;
let passed=0;function test(name,fn){fn();passed++;console.log(`✓ ${name}`)}
test('竖向棋盘规格',()=>{assert.equal(B.nodes.length,60);assert.equal(B.hq.red.length+B.hq.blue.length,4);assert.equal(B.camp.red.length+B.camp.blue.length,10)});
const state=S.createState('明棋','ai','medium');
test('双方棋子数量与布阵',()=>{assert.equal(state.pieces.length,50);assert.equal(R.validateSetup(state,'red').valid,true);assert.equal(R.validateSetup(state,'blue').valid,true)});
test('军旗位置校验',()=>{const p=state.pieces.find(x=>x.side==='red'&&x.kind==='flag');p.position='r05c01';assert.equal(R.validateSetup(state,'red').valid,false);p.position=B.hq.red[0]});
test('地雷布阵约束',()=>{const p=state.pieces.find(x=>x.side==='red'&&x.kind==='mine');p.position='r10c01';assert.equal(R.validateSetup(state,'red').valid,false);p.position='r11c01'});
test('炸弹与军旗战斗',()=>{assert.equal(R.resolve({kind:'bomb'},{kind:'flag'}).result,'both')});
test('工兵排雷',()=>{assert.equal(R.resolve({kind:'engineer'},{kind:'mine'}).result,'attacker')});
test('等级比较',()=>{assert.equal(R.resolve({kind:'commander',rank:10},{kind:'general',rank:9}).result,'attacker');assert.equal(R.resolve({kind:'general',rank:9},{kind:'general',rank:9}).result,'both')});
test('行营不可攻击',()=>{const s=S.createState('明棋','local');s.pieces.forEach(p=>{p.position=null});const camp=B.camp.red[0];const from=B.orth(camp).find(x=>B.owner(x)==='red');const enemy=s.pieces.find(p=>p.side==='blue'&&p.kind==='engineer');const defender=s.pieces.find(p=>p.side==='red'&&p.kind==='engineer');enemy.position=from;defender.position=camp;assert(!R.legalFor(s,enemy).some(m=>m.to===camp))});
test('工兵铁路转弯与普通棋子阻挡',()=>{const s=S.createState('明棋','local');s.pieces.forEach(p=>{p.position=null});const engineer=s.pieces.find(p=>p.side==='red'&&p.kind==='engineer');engineer.position='r06c01';const path=R.getLegalPath(s,engineer,'r11c05');assert(path&&path.length>2);const commander=s.pieces.find(p=>p.side==='red'&&p.kind==='commander');commander.position='r06c01';const blocker=s.pieces.find(p=>p.side==='blue'&&p.kind==='engineer');blocker.position='r06c03';assert(!R.legalFor(s,commander).some(m=>m.to==='r06c05'))});
test('序列化与恢复',()=>{const raw=R.serializeState(state);const copy=R.deserializeState(raw);assert.equal(copy.pieces.length,50);assert.equal(copy.ruleVersion,'2.0')});
test('翻翻棋首次翻子分阵营',()=>{const s=S.createState('翻翻棋','ai');const hidden=s.pieces.find(p=>p.position);const r=R.flipAt(s,hidden.position);assert.equal(r.first,true);assert.equal(s.flipAssigned,true);assert.equal(s.pieces.filter(p=>p.side==='red').length,25);assert.equal(s.pieces.filter(p=>p.side==='blue').length,25)});
test('暗棋 AI 只使用公开信息',()=>{const s=S.createState('暗棋','ai','medium');assert(AI.choose(s,'blue'));assert(s.aiDecision.publicInformationOnly)});
test('终局旗帜判断',()=>{const s=S.createState('明棋','ai');const flag=s.pieces.find(p=>p.side==='blue'&&p.kind==='flag');flag.alive=false;assert.equal(R.checkVictory(s).winner,'red')});
test('无吃子计数和棋',()=>{const s=S.createState('明棋','ai');s.noCapturePlies=100;assert.equal(R.checkVictory(s).draw,true)});
test('无合法走法判胜',()=>{const s=S.createState('明棋','ai');s.pieces.filter(p=>p.side==='blue'&&p.kind!=='flag').forEach(p=>{p.alive=false;p.position=null});assert.equal(R.checkVictory(s).winner,'red')});
test('独立快照可连续悔棋',()=>{const s=S.createState('明棋','ai');const first=S.snapshot(s);s.history.push(first);s.turn='blue';const second=S.snapshot(s);s.history.push(second);const restored=S.restorePrevious(s);assert.equal(restored.history.length,1);const earlier=S.deserializeState(restored.history[0]);assert.equal(earlier.turn,'red')});
console.log(`rules tests passed: ${passed}`);

test('军旗可在己方大本营互换，普通棋子可布置大本营',()=>{const s=S.createState();const flag=s.pieces.find(p=>p.side==='red'&&p.kind==='flag'),soldier=s.pieces.find(p=>p.side==='red'&&p.kind==='engineer');assert(S.setupAllowed(flag,B.hq.red[1]));assert(!S.setupAllowed(flag,B.hq.blue[0]));assert(S.setupAllowed(soldier,B.hq.red[1]))});
test('随机布局持续满足规则及位置唯一性',()=>{for(let seed=1;seed<=100;seed++){const s=S.createState('暗棋','ai','medium',seed);assert.equal(new Set(s.pieces.map(p=>p.position)).size,50);for(const p of s.pieces)assert(S.setupAllowed(p,p.position));assert(R.validateSetup(s,'red').valid);assert(R.validateSetup(s,'blue').valid)}});

test('行营斜线可达，山界只允许三条连接',()=>{const s=S.createState();s.pieces.forEach(p=>p.alive=false);const p=s.pieces.find(p=>p.kind==='engineer'&&p.side==='red');p.alive=true;p.position='r07c01';assert(R.legalFor(s,p).some(m=>m.to==='r08c02'));assert(!B.orth('r06c02').includes('r07c02'));assert(B.orth('r06c03').includes('r07c03'))});
test('进入大本营的棋子不能移动',()=>{const s=S.createState();const p=s.pieces.find(p=>p.side==='red'&&p.position===B.hq.red[1]);assert(p);assert.equal(R.legalFor(s,p).length,0)});
test('暗棋战报不导出未公开军衔',()=>{const s=S.createState('暗棋');const text=context.window.JunqiReplay.exportText(s);assert(!text.includes('blue-commander'));assert(text.includes('unknown'))});
// Regressions discovered while integrating the military chess game.
test('翻翻棋两阵营均保留完整25枚兵种和军旗',()=>{for(let seed=1;seed<=20;seed++){const s=S.createState('翻翻棋','ai','medium',seed);R.flipAt(s,s.pieces[seed].position);for(const side of ['red','blue'])for(const [kind,,,count] of S.template)assert.equal(s.pieces.filter(p=>p.side===side&&p.kind===kind).length,count)}});
test('首次翻子后可继续翻子，不因另一方未翻开而判负',()=>{for(let i=0;i<50;i++){const s=S.createState('翻翻棋');R.flipAt(s,s.pieces[i].position);assert.equal(R.checkVictory(s),null)}});
test('暗置棋子必须先翻开，不能直接攻击',()=>{const s=S.createState('翻翻棋');R.flipAt(s,s.pieces[0].position);s.pieces.forEach(p=>p.position=null);const a=s.pieces.find(p=>p.side==='red'&&p.kind==='engineer'),d=s.pieces.find(p=>p.side==='blue');a.revealed=true;a.position='r06c01';d.position='r06c02';d.revealed=false;assert(!R.legalFor(s,a).some(m=>m.to===d.position));d.revealed=true;assert(R.legalFor(s,a).some(m=>m.to===d.position))});
test('暗棋大本营可达性不因未公开守子军衔改变',()=>{const s=S.createState('暗棋');s.pieces.forEach(p=>p.position=null);const a=s.pieces.find(p=>p.side==='red'&&p.kind==='engineer'),d=s.pieces.find(p=>p.side==='blue'&&p.kind==='flag');a.position='r02c02';d.position='r01c02';const before=R.legalFor(s,a).map(m=>m.to).sort().join();d.kind='platoon';d.rank=3;assert.equal(R.legalFor(s,a).map(m=>m.to).sort().join(),before);assert(R.legalFor(s,a).some(m=>m.to==='r01c02'))});
test('被攻击的炸弹也与攻击棋子同归于尽',()=>assert.equal(R.resolve({kind:'commander',rank:10},{kind:'bomb',rank:0}).result,'both'));
vm.runInContext(fs.readFileSync('js/renderer.js','utf8'),context,{filename:'js/renderer.js'});
test('双人暗棋仅展示当前已确认玩家的军衔',()=>{const s=S.createState('暗棋','local');s.viewerSide='blue';const red=s.pieces.find(p=>p.side==='red'),blue=s.pieces.find(p=>p.side==='blue');assert(context.window.JunqiRenderer.hiddenFor(s,red));assert(!context.window.JunqiRenderer.hiddenFor(s,blue))});
console.log(`all integration regressions passed; ${passed} assertion groups`);
test('导出暗棋战报移除历史快照和事件中的隐藏军衔',()=>{const s=S.createState('暗棋');s.history.push(S.snapshot(s));const p=s.pieces.find(p=>p.side==='blue'&&p.kind==='commander');s.replay.push({action:'attack',pieceId:p.id,from:p.position,to:'r06c03'});const text=context.window.JunqiReplay.exportText(s);assert(!text.includes(p.id));assert(!text.includes('等级较高'));assert.equal(JSON.parse(text).finalState.history.length,0)});
test('双人暗棋从当前查看玩家视角导出',()=>{const s=S.createState('暗棋','local');s.viewerSide='blue';const text=context.window.JunqiReplay.exportText(s);assert(text.includes('blue-commander'));assert(!text.includes('red-commander'))});
test('翻翻棋导出不含暗置棋子军衔或固有阵营',()=>{const s=S.createState('翻翻棋');const data=JSON.parse(context.window.JunqiReplay.exportText(s));assert(data.finalState.pieces.every(p=>p.kind==='unknown'&&p.side==='unassigned'&&!('flipColor' in p)))});
console.log(`final military-chess checks: ${passed} groups passed`);

// Regressions for the confirmed fixes: randomized setup seed, flag HQ placement, replay export hygiene, battle reveal.
test('不同种子同参数生成不同布阵，同种子可复现',()=>{const layout=s=>s.pieces.map(p=>p.id+p.position).join();const a=S.createState('暗棋','ai','medium',42),b=S.createState('暗棋','ai','medium',43);assert.notEqual(layout(a),layout(b));assert.equal(layout(a),layout(S.createState('暗棋','ai','medium',42)))});
test('军旗在己方两个大本营间随机布设',()=>{const seen={red:new Set(),blue:new Set()};for(let i=0;i<64;i++){const s=S.createState('暗棋','ai','medium',(i*2654435761)>>>0);for(const side of ['red','blue']){const f=s.pieces.find(p=>p.side===side&&p.kind==='flag');assert(B.hq[side].includes(f.position));seen[side].add(f.position)}}for(const side of ['red','blue'])assert.equal(seen[side].size,2)});
test('战报导出剥离seed/rngState/aiDecision',()=>{const s=S.createState('暗棋','ai');s.aiDecision={depth:3};const text=context.window.JunqiReplay.exportText(s);assert(!text.includes('seed'));assert(!text.includes('rngState'));assert(!text.includes('aiDecision'))});
test('战报事件保留first首翻标记与reason战斗理由',()=>{const s=S.createState('翻翻棋','ai');s.replay.push({action:'flip',position:'r06c01',first:true});s.replay.push({action:'attack',from:'r06c02',to:'r06c03',result:'attacker',reason:'等级较高'});const e=JSON.parse(context.window.JunqiReplay.exportText(s)).events;assert.equal(e[0].first,true);assert.equal(e[1].reason,'等级较高')});
test('暗棋交战后无论胜负双方棋子均亮明',()=>{const s=S.createState('暗棋','ai');s.pieces.forEach(p=>{p.position=null});const a=s.pieces.find(p=>p.side==='red'&&p.kind==='engineer'),d=s.pieces.find(p=>p.side==='blue'&&p.kind==='commander');a.position='r06c01';d.position='r06c02';const lose=R.apply(s,{pieceId:a.id,from:'r06c01',to:'r06c02'});assert.equal(lose.result,'defender');assert.equal(a.revealed,true);assert.equal(d.revealed,true);const w=s.pieces.find(p=>p.side==='red'&&p.kind==='commander'),v=s.pieces.find(p=>p.side==='blue'&&p.kind==='engineer');w.position='r07c01';v.position='r07c02';const win=R.apply(s,{pieceId:w.id,from:'r07c01',to:'r07c02'});assert.equal(win.result,'attacker');assert.equal(w.revealed,true);assert.equal(v.revealed,true)});
console.log(`confirmed-fix regressions passed: ${passed} groups total`);

test('所有AI难度在读取暗子军衔的阶段即受公开信息边界约束',()=>{
  const oldLimit=context.window.JunqiConfig.aiTimeLimitMs;
  context.window.JunqiConfig.aiTimeLimitMs=25;
  try{for(const difficulty of ['easy','medium','hard']){
    const s=S.createState('暗棋','ai',difficulty,314);
    for(const p of s.pieces.filter(p=>p.side==='red'&&!p.revealed))for(const key of ['kind','rank'])Object.defineProperty(p,key,{get(){throw Error('访问隐藏军衔 '+key)},enumerable:true});
    const chosen=AI.choose(s,'blue');assert(chosen);assert(s.aiDecision.publicInformationOnly);
  }}finally{context.window.JunqiConfig.aiTimeLimitMs=oldLimit;}
});

test('入门和进阶不拿司令撞已公开地雷',()=>{for(const difficulty of ['easy','medium']){
  const s=S.createState('明棋','ai',difficulty);s.pieces.forEach(p=>{p.alive=false;p.position=null;});
  const a=s.pieces.find(p=>p.side==='red'&&p.kind==='commander'),d=s.pieces.find(p=>p.side==='blue'&&p.kind==='mine');
  Object.assign(a,{alive:true,position:'r06c01'});Object.assign(d,{alive:true,position:'r06c02'});
  assert.notEqual(AI.choose(s,'red').to,d.position);
}});

test('布阵检查拒绝25枚棋子中的重复兵种与缺件',()=>{const s=S.createState();const p=s.pieces.find(p=>p.side==='red'&&p.kind==='engineer');p.kind='commander';assert.equal(R.validateSetup(s,'red').valid,false)});

test('旧暗棋战报的详细战斗原因不会重新泄露',()=>{const s=S.createState('暗棋');s.replay.push({action:'attack',result:'defender',reason:'地雷反击'});const text=context.window.JunqiReplay.exportText(s);assert(!text.includes('地雷反击'));assert.equal(JSON.parse(text).events[0].reason,'防守胜')});

context.localStorage={raw:null,getItem(){return this.raw},setItem(key,value){this.raw=value},removeItem(){this.raw=null}};
vm.runInContext(fs.readFileSync('js/storage.js','utf8'),context,{filename:'js/storage.js'});
Object.assign(context,context.window);
const storage=context.window.JunqiStorage;
test('离线恢复保留新存档已用时，旧档不累计离线时间',()=>{
  const s=S.createState('暗棋');s.turnElapsedMs=45000;s.turnStartedAt=Date.now()-600000;storage.save(s);const n=storage.load();assert(n);assert(Math.abs(Date.now()-n.turnStartedAt-45000)<100);
  delete s.turnElapsedMs;storage.save(s);const old=storage.load();assert(old);assert(Date.now()-old.turnStartedAt<100);
});
test('旧档缺损非核心字段可迁移，损坏核心或历史安全拒绝',()=>{
  const s=S.createState('暗棋');delete s.captures;delete s.logs;delete s.history;delete s.viewerSide;storage.save(s);const valid=storage.load();assert(valid);assert.equal(valid.captures.red.length,0);assert.equal(valid.viewerSide,'red');
  const bad=S.createState();bad.pieces[0].position='r99c99';storage.save(bad);assert.equal(storage.load(),null);
  const history=S.createState();history.history=['{"pieces":null}'];storage.save(history);assert.equal(storage.load(),null);
});
console.log(`audited military-chess regressions passed: ${passed} groups total`);

test('匿名战报按公开坐标排序，模板序号不暴露隐藏军衔',()=>{
  const s=S.createState('暗棋','ai','medium',173), text=context.window.JunqiReplay.exportText(s), data=JSON.parse(text);
  const coordinates=data.finalState.pieces.map(p=>p.position||'z');assert.equal(coordinates.join(),[...coordinates].sort().join());
  const blue=data.finalState.pieces.filter(p=>p.side==='blue');assert(blue.every(p=>p.kind==='unknown'));
  const reordered={...s,pieces:[...s.pieces].reverse()};assert.equal(context.window.JunqiReplay.exportText(reordered),text);
  s.selected='blue-commander-0';s.hintMove={pieceId:'blue-commander-0',from:'r06c01',to:'r06c02'};s.internalSecret={seed:173};s.logs=['第 1 手 · 地雷反击（等级较高）'];const clean=context.window.JunqiReplay.exportText(s);assert(!clean.includes('地雷反击'));assert(!clean.includes('等级较高'));assert(!clean.includes('blue-commander'));assert(!clean.includes('internalSecret'));
});
console.log(`final audited military-chess checks: ${passed} groups total`);

test('公开局面相同则AI不因隐藏身份、原索引或数组顺序而改变策略',()=>{
  const cfg=context.window.JunqiConfig,depth=cfg.aiMaxDepth,limit=cfg.aiTimeLimitMs;cfg.aiMaxDepth=1;cfg.aiTimeLimitMs=1000;
  try{for(const difficulty of ['easy','medium','hard']){
    const a=S.createState('暗棋','ai',difficulty,931),b=S.deserializeState(S.serializeState(a));
    b.pieces.reverse();for(const p of b.pieces.filter(p=>p.side==='red')){p.kind='mine';p.rank=0;p.id='private-'+p.position;}
    const left=AI.choose(a,'blue'),right=AI.choose(b,'blue');assert.equal(left.from+'>'+left.to,right.from+'>'+right.to);
  }
  const a=S.createState('翻翻棋','ai','medium',931),b=S.deserializeState(S.serializeState(a));b.pieces.reverse();assert.equal(AI.chooseFlip(a).position,AI.chooseFlip(b).position);
  }finally{cfg.aiMaxDepth=depth;cfg.aiTimeLimitMs=limit;}
});
console.log(`final audited military-chess checks: ${passed} groups total`);