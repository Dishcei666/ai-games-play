'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const E=require('../js/engine.js');
let groups=0;function test(name,run){run();groups++;console.log('✓ '+name);}
const clone=value=>JSON.parse(JSON.stringify(value));
function freeze(value){if(value&&typeof value==='object'){Object.freeze(value);for(const entry of Object.values(value))freeze(entry);}return value;}
function empty(active){const game=E.createGame({seed:9});game.active={...active};return game;}
function well(game,count=4,col=4){const next=clone(game);next.board=Array.from({length:E.HEIGHT},()=>Array(E.WIDTH).fill(0));for(let y=E.HEIGHT-count;y<E.HEIGHT;y++)next.board[y]=Array.from({length:E.WIDTH},(_,x)=>x===col?0:8);next.active={type:'I',rotation:1,x:col-2,y:3};return next;}
test('浏览器/CommonJS导出同一规则，10列20可见+4隐藏，首块立即部分可见',()=>{
  const context={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/engine.js'),'utf8'),context);
  assert.equal(context.TetrisEngine.WIDTH,10);assert.equal(context.TetrisEngine.HEIGHT-context.TetrisEngine.HIDDEN,20);
  const game=E.createGame({seed:42});assert(E.validateGame(game));assert.equal(game.next.length,5);assert.equal(new Set(game.board).size,24);assert.equal(E.cells(game.active).length,4);assert(E.cells(game.active).some(c=>c.y>=4));assert.equal(game.status,'playing');assert.equal(game.pieces,0);
});
test('配置拒绝非法尺寸外输入，seed0有效且种子化7袋可复现',()=>{
  for(const options of [null,[],{seed:-1},{seed:NaN},{seed:4294967296},{startLevel:0},{startLevel:21},{startLevel:1.5}])assert.throws(()=>E.createGame(options));
  assert.deepEqual(E.createGame({seed:0}),E.createGame({seed:0}));assert.notDeepEqual(E.createGame({seed:1}).next,E.createGame({seed:2}).next);
  let game=E.createGame({seed:87});const sequence=[];
  for(let n=0;n<35;n++){sequence.push(game.active.type);game=E.hardDrop(game);game.board=Array.from({length:24},()=>Array(10).fill(0));}
  for(let n=0;n<35;n+=7)assert.deepEqual(sequence.slice(n,n+7).sort(),[...E.TYPES].sort(),'每袋7种各一次');
});
test('七种形状双向旋转四次回到原占格，不修改调用者和规则模板',()=>{
  for(const type of E.TYPES){const game=empty({type,rotation:0,x:3,y:8}),before=clone(game);freeze(game);let next=game;
    for(let n=0;n<4;n++)next=E.rotate(next,1);assert.deepEqual(E.cells(next.active),E.cells(game.active));
    const right=E.rotate(game,1),left=E.rotate(right,-1);assert.deepEqual(E.cells(left.active),E.cells(game.active));assert.deepEqual(game,before);
  }
});
test('墙踢使边界竖I可以转平，地板踢使T合法转向，不能穿墙穿已锁格',()=>{
  const wall=empty({type:'I',rotation:1,x:-2,y:8}),turned=E.rotate(wall,1);assert.notEqual(turned,wall);assert(E.cells(turned.active).every(c=>c.x>=0&&c.x<10));
  const floor=empty({type:'T',rotation:0,x:3,y:22}),raised=E.rotate(floor,1);assert.notEqual(raised,floor);assert(raised.active.y<floor.active.y);assert(E.cells(raised.active).every(c=>c.y<24));
  const blocked=empty({type:'O',rotation:0,x:0,y:20});blocked.board[20][2]=8;blocked.board[21][2]=8;assert.equal(E.move(blocked,-1),blocked);assert.equal(E.move(blocked,1),blocked);assert.equal(E.rotate(blocked),blocked);
});
test('影子是可达最低位置，硬降精确落在影子并一次锁定、加每格2分',()=>{
  const game=empty({type:'T',rotation:0,x:3,y:4}),before=clone(game),shadow=E.ghost(game),distance=shadow.y-game.active.y,points=E.cells(shadow);
  freeze(game);const result=E.hardDrop(game);assert.equal(result.pieces,1);assert.equal(result.eventId,1);assert.equal(result.score,distance*2);assert.equal(result.lastEvent.dropDistance,distance);
  for(const p of points)assert.equal(result.board[p.y][p.x],3);assert.equal(result.board.flat().filter(Boolean).length,4);assert.equal(result.next.length,5);assert.deepEqual(game,before);assert(E.validateGame(result));
});
test('软降每成功格1分，地面软降不锁定、不加分、无效动作返回同对象',()=>{
  let game=empty({type:'O',rotation:0,x:4,y:20});const first=E.softDrop(game);assert.equal(first.active.y,21);assert.equal(first.score,1);game=E.softDrop(first);assert.equal(game.active.y,22);assert.equal(E.softDrop(game),game);
  for(const dx of [0,2,NaN])assert.equal(E.move(game,dx),game);assert.equal(E.rotate(game,0),game);assert.equal(E.advance(game,0),game);assert.equal(E.advance(game,-1),game);assert.equal(E.advance(game,Infinity),game);
});
test('暂存每枚只一次，落锁后可再换；换回时旋转重置且不吞预览/RNG',()=>{
  const game=E.createGame({seed:91}),first=game.active.type,nextType=game.next[0],held=E.hold(game);assert.equal(held.hold,first);assert.equal(held.active.type,nextType);assert.equal(held.canHold,false);assert.equal(E.hold(held),held);
  const locked=E.hardDrop(held),queue=locked.next.slice(),rng=locked.rngState,swapped=E.hold(E.rotate(locked,1));assert.equal(swapped.active.type,first);assert.equal(swapped.active.rotation,0);assert.deepEqual(swapped.next,queue);assert.equal(swapped.rngState,rng);assert.equal(swapped.pieces,1);assert.equal(swapped.eventId,1);
});
test('四行同时清除按原行号发事件，连击/四消加分与垃圾攻击真实结算',()=>{
  const game=well(E.createGame({seed:8})),first=E.hardDrop(game);assert.equal(first.lines,4);assert.equal(first.lastEvent.cleared,4);assert.deepEqual(first.lastEvent.rows,[20,21,22,23]);assert.equal(first.lastEvent.attack,4);assert.equal(first.lastEvent.score,800);assert.equal(first.combo,0);assert(first.backToBack);assert.equal(first.board.flat().filter(Boolean).length,0);
  const second=E.hardDrop(well(first));assert.equal(second.lastEvent.score,1250);assert.equal(second.lastEvent.attack,5);assert.equal(second.combo,1);assert.equal(second.lines,8);
  const blank=E.hardDrop(second);assert.equal(blank.combo,-1);assert(blank.backToBack,'非清行不破坏四消链');
  const pair=E.hardDrop(well(blank,2));assert.equal(pair.lastEvent.cleared,2);assert.equal(pair.lastEvent.attack,1);assert.equal(pair.backToBack,false);
});
test('单/双/三/四消均只删满行；第10行提升1级但本次按原等级计分',()=>{
  for(let count=1;count<=4;count++){const game=well(E.createGame({seed:5}),count),result=E.hardDrop(game);assert.equal(result.lines,count);assert.equal(result.lastEvent.score,[0,100,300,500,800][count]);assert.equal(result.board.flat().filter(Boolean).length,4-count);assert(E.validateGame(result));}
  const game=well(E.createGame({seed:5,startLevel:5}),1);game.lines=9;game.pieces=3;game.eventId=3;game.lastEvent={id:3,kind:'lock',cleared:1,attack:0,rows:[23],dropDistance:0,score:500};const result=E.hardDrop(game);assert.equal(result.level,6);assert.equal(result.lastEvent.score,500);assert.equal(result.lines,10);assert(E.dropInterval(6)<E.dropInterval(5));assert(E.dropInterval(20)>=65);
});
test('500ms落地延迟、成功移动最多重置15次，继续移动不能无限拖延锁定',()=>{
  let game=empty({type:'O',rotation:0,x:4,y:22});game=E.advance(game,499);assert.equal(game.pieces,0);assert.equal(game.lockMs,499);game=E.advance(game,1);assert.equal(game.pieces,1);
  game=empty({type:'O',rotation:0,x:4,y:22});
  for(let n=0;n<15;n++){game=E.advance(game,300);game=E.move(game,n%2?-1:1);assert.equal(game.lockMs,0);assert.equal(game.lockResets,n+1);}
  game=E.advance(game,400);game=E.move(game,-1);assert.equal(game.lockMs,400);assert.equal(game.lockResets,15);assert.equal(E.advance(game,99).pieces,0);assert.equal(E.advance(game,100).pieces,1);
});
test('重力不加软降分，分片时间与整段推进一致，长帧API有60秒界限',()=>{
  const game=E.createGame({seed:21}),first=E.advance(game,899);assert.equal(first.active.y,game.active.y);const down=E.advance(first,1);assert.equal(down.active.y,game.active.y+1);assert.equal(down.score,0);
  const whole=E.advance(game,20000);let sliced=game;for(let n=0;n<200;n++)sliced=E.advance(sliced,100);assert.deepEqual(sliced,whole);assert.deepEqual(E.advance(game,100000),E.advance(game,60000));
});
test('垃圾行按给定孔位上推，锁定计数/旧事件不变化，坏孔位和稀疏数组拒绝',()=>{
  const game=E.hardDrop(E.createGame({seed:2})),before=clone(game);freeze(game);const result=E.addGarbage(game,[2,7]);assert.deepEqual(result.board[22],Array.from({length:10},(_,x)=>x===2?0:8));assert.deepEqual(result.board[23],Array.from({length:10},(_,x)=>x===7?0:8));assert.equal(result.pieces,game.pieces);assert.equal(result.eventId,game.eventId);assert.deepEqual(game,before);assert(E.validateGame(result));
  for(const holes of [[-1],[10],new Array(1),Array(41).fill(0),null])assert.equal(E.addGarbage(game,holes),game);
});
test('垃圾溢出、生成阻塞、隐藏区落锁三种真实终局冻结操作且可保存',()=>{
  const garbage=E.createGame({seed:3});garbage.board[0][0]=8;const raised=E.addGarbage(garbage,[4]);assert.equal(raised.status,'ended');assert.equal(raised.reason,'garbage-overflow');
  const spawn=empty({type:'I',rotation:1,x:-2,y:3});spawn.next[0]='O';spawn.board[4][4]=8;spawn.board[4][5]=8;const blocked=E.hardDrop(spawn);assert.equal(blocked.reason,'spawn-blocked');
  const hidden=empty({type:'O',rotation:0,x:4,y:3});hidden.board[5][4]=8;hidden.board[5][5]=8;const locked=E.hardDrop(hidden);assert.equal(locked.reason,'lock-out');assert.equal(locked.pieces,1);
  for(const ended of [raised,blocked,locked]){assert(E.validateGame(ended));assert.equal(E.hardDrop(ended),ended);assert.equal(E.hold(ended),ended);assert.equal(E.advance(ended,5000),ended);assert.equal(E.ghost(ended),null);assert.deepEqual(E.deserializeState(E.serializeState(ended)),ended);}
});
test('存档严格验证字段/计时/棋盘/队列并白名单恢复，原始对象与envelope均支持',()=>{
  let game=E.createGame({seed:91});game=E.move(game,-1);game=E.rotate(game,1);game=E.softDrop(game);game=E.hold(game);game=E.hardDrop(game);game=E.advance(game,173);
  assert.deepEqual(E.deserializeState(E.serializeState(game)),game);assert.deepEqual(E.deserializeState(game),game);assert.notEqual(E.deserializeState(game).board,game.board);
  const extra={...game,privateField:'not-runtime'};assert.equal(Object.hasOwn(E.deserializeState(extra),'privateField'),false);
  const corrupt=[g=>g.version=2,g=>g.board[0][0]=9,g=>g.board.length=25,g=>delete g.board[0][0],g=>g.next=['I'],g=>g.next[0]='X',g=>g.bag=['I','I'],g=>g.active.rotation=4,g=>g.active.y=-1,g=>g.board[E.cells(g.active)[0].y][E.cells(g.active)[0].x]=8,g=>g.lockMs=501,g=>g.lockResets=16,g=>g.gravityMs=1e9,g=>g.level=20,g=>g.score=-1,g=>g.canHold='true',g=>g.lastEvent.id++,g=>g.lastEvent.rows=[99],g=>g.eventId++,g=>g.lines=5];
  for(const change of corrupt){const altered=clone(game);change(altered);assert.equal(E.validateGame(altered),false);assert.throws(()=>E.deserializeState(altered));}
  for(const raw of ['bad','x'.repeat(33000),null,[],{version:9,game}])assert.throws(()=>E.deserializeState(raw));
});
test('计数与分数达到上限后仍保持合法结构，不因连击乘法越界',()=>{
  const game=well(E.createGame({seed:88}));Object.assign(game,{score:1e9,pieces:1e9,eventId:1e9,combo:1e9,lastEvent:{id:1e9,kind:'lock',cleared:0,attack:0,rows:[],dropDistance:0,score:0}});assert(E.validateGame(game));
  const next=E.hardDrop(game);assert.equal(next.score,1e9);assert.equal(next.pieces,1e9);assert.equal(next.combo,1e9);assert.equal(next.lastEvent.score,1e9);assert(E.validateGame(next));
});
test('60种子真实随机动作始终满足结构、不可变性和可复现存档，终局有限',()=>{
  for(let seed=0;seed<60;seed++){let game=E.createGame({seed}),rng=seed+42;for(let n=0;n<160&&game.status==='playing';n++){
    const before=JSON.stringify(game);freeze(game);rng=(Math.imul(rng,1664525)+1013904223)>>>0;
    const actions=[g=>E.move(g,-1),g=>E.move(g,1),g=>E.rotate(g,1),g=>E.rotate(g,-1),E.hold,E.softDrop,E.hardDrop,g=>E.advance(g,137)];const next=actions[rng%actions.length](game);
    assert.equal(JSON.stringify(game),before);assert(E.validateGame(next),'seed '+seed+' action '+n);game=E.deserializeState(E.serializeState(next));
  }assert(game.pieces>0);}
});
console.log('Tetris engine: '+groups+' groups passed (7-bag, rotations/kicks, drop/lock, hold, simultaneous line scoring, garbage/top-out, timed partitions, bounded save and seeded immutable play).');
