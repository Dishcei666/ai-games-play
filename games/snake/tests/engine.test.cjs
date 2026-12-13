'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const E=require('../js/engine.js');
const json=v=>JSON.stringify(v),clone=v=>JSON.parse(json(v));
const rng=(seed,n)=>{let value=seed;for(let i=0;i<n;i++)value=(Math.imul(value,1664525)+1013904223)>>>0;return value;};
function shape(snake,direction,food,extra={}){return{...E.start(E.createGame({size:16,speed:3,seed:123})),snake,direction,food,score:(snake.length-3)*10,moves:Math.max(1,snake.length-3),rngState:rng(123,snake.length-2),...extra};}
let groups=0;const test=(name,run)=>{run();groups++;console.log('✓ '+name);};

test('浏览器/Node共用规则与三尺寸三档速度，默认随机可复现',()=>{
  const ctx={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/engine.js'),'utf8'),ctx);assert.equal(ctx.SnakeEngine.VERSION,2);
  assert.equal(E.RULE_VERSION,'classic-walls-v1');assert.deepEqual(E.SIZES,[16,20,24]);assert.deepEqual(E.SPEEDS,[1,2,3]);assert.deepEqual(E.SPEEDS.map(E.interval),[220,130,75]);
  for(const size of E.SIZES)for(const speed of E.SPEEDS){const g=E.createGame({size,speed,seed:0});assert.equal(g.status,'ready');assert.equal(g.snake.length,3);assert.equal(g.direction,'right');assert.equal(g.moves,0);assert.equal(E.moveInterval(g),E.interval(speed));assert(!Object.hasOwn(g,'legacySpeed'));assert(E.validateGame(g));assert.equal(json(g),json(E.createGame({size,speed,seed:0})));}
  assert.notEqual(E.createGame({seed:1}).food,E.createGame({seed:2}).food);
});
test('异常尺寸/速度/种子及配置被拒绝',()=>{
  for(const value of [null,[],5,{size:15},{size:'20'},{speed:0},{speed:4},{speed:5},{speed:6},{speed:'2'},{seed:-1},{seed:2**32},{seed:1.2}])assert.throws(()=>E.createGame(value));
  for(const speed of [undefined,null,0,4,5,6,'2'])assert.throws(()=>E.interval(speed));
  for(const game of [undefined,null,{},[],{version:1,speed:2},{version:2,speed:4}])assert.throws(()=>E.moveInterval(game));
});
test('ready不前进、start纯状态转换，重复start不重置，冻结输入保持不可变',()=>{
  const g=E.createGame({seed:42}),before=json(g);Object.freeze(g.snake);Object.freeze(g.queue);Object.freeze(g);
  assert.equal(E.step(g),g);const started=E.start(g);assert.equal(g.status,'ready');assert.equal(started.status,'playing');assert.equal(E.start(started),started);assert.equal(json(g),before);assert(E.validateGame(started));
});
test('两项转向队列逐tick处理、相对队尾禁同向/反向与溢出',()=>{
  let g=E.start(E.createGame({seed:7}));const initial=json(g);assert.equal(E.queueTurn(g,'left'),g);assert.equal(E.queueTurn(g,'right'),g);assert.equal(E.queueTurn(g,'bogus'),g);
  g=E.queueTurn(g,'up');assert.equal(E.queueTurn(g,'down'),g);g=E.queueTurn(g,'left');assert.deepEqual(g.queue,['up','left']);assert.equal(E.queueTurn(g,'down'),g);
  const p=g.snake[0];g=E.step(g);assert.equal(g.snake[0],p-g.size);assert.equal(g.direction,'up');assert.deepEqual(g.queue,['left']);assert(E.validateGame(g));g=E.step(g);assert.equal(g.snake[0],p-g.size-1);assert.equal(g.direction,'left');assert.deepEqual(g.queue,[]);assert(E.validateGame(g));assert.notEqual(json(g),initial);
  const ready=E.queueTurn(E.createGame(), 'up');assert(E.validateGame(ready));assert.equal(E.step(E.start(ready)).direction,'up');
});
test('普通移动不增长、不耗随机；有效步数增长，头和身体连续',()=>{
  const g=shape([34,33,32],'right',200),before=json(g),next=E.step(g);
  assert.equal(json(g),before);assert.deepEqual(next.snake,[35,34,33]);assert.equal(next.score,g.score);assert.equal(next.rngState,g.rngState);assert.equal(next.moves,g.moves+1);assert(E.validateGame(next));
});
test('吃食增长一格与10分，食物只在空格重生，随机状态严格可复现',()=>{
  const g=shape([34,33,32],'right',35),before=json(g),next=E.step(g);
  assert.deepEqual(next.snake,[35,34,33,32]);assert.equal(next.score,10);assert(!next.snake.includes(next.food));assert.notEqual(next.rngState,g.rngState);assert.equal(json(E.step(g)),json(next));assert.equal(json(g),before);assert(E.validateGame(next));
});
test('撞墙终局保留蛇身，无重复增长/得分；终局动作无效',()=>{
  const g=shape([15,14,13],'right',100),next=E.step(g);assert.equal(next.status,'lost');assert.equal(next.reason,'wall');assert.deepEqual(next.snake,g.snake);assert.equal(next.score,g.score);assert.equal(next.moves,g.moves);assert(E.validateGame(next));assert.equal(E.step(next),next);assert.equal(E.queueTurn(next,'up'),next);
});
test('撞身与本tick腾空的尾格严格区分',()=>{
  const around=shape([17,18,34,33],'left',100),tail=E.step(E.queueTurn(around,'down'));assert.equal(tail.status,'playing');assert.deepEqual(tail.snake,[33,17,18,34]);assert(E.validateGame(tail));
  const g=shape([17,18,34,33,49,50],'left',100),lost=E.step(E.queueTurn(g,'down'));assert.equal(lost.status,'lost');assert.equal(lost.reason,'self');assert.deepEqual(lost.snake,g.snake);assert(E.validateGame(lost));
});
test('填满棋盘正式获胜，无食物和后续动作，最后一次不消耗无用随机',()=>{
  const full=[];for(let r=0;r<16;r++)for(let c=0;c<16;c++)full.push(r*16+(r%2?15-c:c));
  const g=shape(full.slice(1),'left',0),won=E.step(g);assert(E.validateGame(g));assert.equal(won.status,'won');assert.equal(won.reason,'filled');assert.equal(won.snake.length,256);assert.equal(won.food,null);assert.equal(won.score,2530);assert.equal(won.rngState,g.rngState);assert(E.validateGame(won));assert.equal(E.step(won),won);
});
test('存档往返隔离数组、保留方向队列和随机进度',()=>{
  let g=E.queueTurn(E.start(E.createGame({seed:789})), 'up');g=E.queueTurn(g,'left');const saved=E.serializeState(g),restored=E.deserializeState(saved);assert.deepEqual(restored,g);assert.notEqual(restored.snake,g.snake);assert.notEqual(restored.queue,g.queue);assert.deepEqual(E.step(restored),E.step(g));
  const ready=E.createGame();assert.deepEqual(E.deserializeState(E.serializeState(ready)),ready);
});

test('旧五档存档纯迁移：同速映射、移除档保留真实间隔和成绩身份，原蛇身/队列/随机不变',()=>{
  const base=E.queueTurn(E.queueTurn(E.start(E.createGame({size:24,speed:2,seed:789})), 'up'),'left');
  const mappings=[{old:1,speed:1,ms:220},{old:2,speed:2,ms:170},{old:3,speed:2,ms:130},{old:4,speed:3,ms:100},{old:5,speed:3,ms:75}];
  for(const mapping of mappings){
    const old={...clone(base),version:1,speed:mapping.old},before=json(old);
    Object.freeze(old.snake);Object.freeze(old.queue);Object.freeze(old);
    const migrated=E.migrateState(old);
    assert.equal(json(old),before);assert.equal(migrated.version,2);assert.equal(migrated.speed,mapping.speed);assert.equal(E.moveInterval(migrated),mapping.ms);assert(E.validateGame(migrated));
    if([2,4].includes(mapping.old))assert.equal(migrated.legacySpeed,mapping.old);else assert(!Object.hasOwn(migrated,'legacySpeed'));
    for(const key of ['snake','queue','food','direction','score','moves','seed','rngState','status','reason'])assert.deepEqual(migrated[key],old[key]);
    assert.notEqual(migrated.snake,old.snake);assert.notEqual(migrated.queue,old.queue);
    assert.deepEqual(E.deserializeState(before),migrated);assert.deepEqual(E.deserializeState(E.serializeState(migrated)),migrated);
    const again=E.migrateState(migrated);assert.deepEqual(again,migrated);assert.notEqual(again.snake,migrated.snake);
  }
});

test('旧局迁移覆盖未开始、吃食、碰撞和填满终局，后续动作不抹去旧档身份；新局清除旧档',()=>{
  const full=[];for(let r=0;r<16;r++)for(let c=0;c<16;c++)full.push(r*16+(r%2?15-c:c));
  const cases=[E.createGame({size:16,speed:2}),shape([34,33,32],'right',35),E.step(shape([15,14,13],'right',100)),E.step(shape(full.slice(1),'left',0))];
  for(const template of cases)for(const speed of [2,4]){
    const old={...clone(template),version:1,speed},migrated=E.deserializeState(json(old));assert(E.validateGame(migrated));assert.equal(migrated.legacySpeed,speed);
    let continued=E.step(E.start(migrated));assert.equal(continued.legacySpeed,speed);assert.equal(E.moveInterval(continued),speed===2?170:100);assert(E.validateGame(continued));
    continued=E.queueTurn(continued,'up');assert.equal(continued.legacySpeed,speed);assert.deepEqual(E.deserializeState(E.serializeState(continued)),continued);
    const fresh=E.createGame({size:continued.size,speed:continued.speed,seed:continued.seed});assert(!Object.hasOwn(fresh,'legacySpeed'));assert.equal(E.moveInterval(fresh),speed===2?130:75);
  }
});

test('迁移严格拒绝坏旧档/未知版本/伪造旧档标记，不能借兼容绕过状态校验',()=>{
  const base=shape([34,33,32],'right',100),old={...clone(base),version:1,speed:2};
  for(const speed of [0,6,1.5,'2',null])assert.throws(()=>E.migrateState({...old,speed}));
  for(const version of [0,3,'1',null])assert.throws(()=>E.deserializeState(json({...old,version})));
  for(const value of [undefined,null,[],{},4])assert.throws(()=>E.migrateState(value));
  for(const legacySpeed of [undefined,null,1,2,3,4,5,'2'])assert.throws(()=>E.migrateState({...old,legacySpeed}));
  for(const speed of E.SPEEDS)for(const legacySpeed of [undefined,null,1,2,3,4,5,'2']){
    const candidate={...clone(base),speed,legacySpeed},valid=speed===2&&legacySpeed===2||speed===3&&legacySpeed===4;
    assert.equal(E.validateGame(candidate),valid);
    if(valid)assert.equal(E.moveInterval(candidate),legacySpeed===2?170:100);else{assert.throws(()=>E.serializeState(candidate));assert.throws(()=>E.migrateState(candidate));assert.throws(()=>E.moveInterval(candidate));if(legacySpeed!==undefined)assert.throws(()=>E.deserializeState(json(candidate)));}
  }
  for(const corrupt of [{...old,snake:[34,34,32]},{...old,queue:['left']},{...old,rngState:0},{...old,score:10},{...old,status:'won'}]){
    assert.throws(()=>E.migrateState(corrupt));assert.throws(()=>E.deserializeState(json(corrupt)));
  }
  assert.equal(E.validateGame(old),false);assert.throws(()=>E.serializeState(old));
});
test('拒绝越界/重复/不连续蛇、错误计数/随机/队列/终局，稀疏数组与大档案',()=>{
  const valid=shape([34,33,32],'right',100);
  const changes=[g=>g.version=3,g=>g.size=1,g=>g.speed=99,g=>g.snake=[34,34,32],g=>g.snake=[34,35,32],g=>g.snake[0]=-1,g=>delete g.snake[1],g=>g.food=34,g=>g.food=null,g=>g.food=256,g=>g.score=10,g=>g.moves=-1,g=>g.rngState=0,g=>g.queue=['left'],g=>g.queue=['up','down'],g=>g.queue=['up','left','down'],g=>{g.queue=['up'];delete g.queue[0];},g=>g.direction='left',g=>g.status='won',g=>g.status='ready',g=>g.reason='wall',g=>{g.status='lost';g.reason='wall';},g=>{g.status='lost';g.reason='self';}];
  for(const change of changes){const g=clone(valid);change(g);assert.equal(E.validateGame(g),false,'Bad game '+json(g));assert.throws(()=>E.serializeState(g));assert.throws(()=>E.deserializeState(json(g)));}
  for(const text of ['',null,4,'null','[]',' '.repeat(20001)])assert.throws(()=>E.deserializeState(text));
});
test('150种子整局：每步合法、食物安全、确定转向、及时终局和存档恢复',()=>{
  for(let seed=0;seed<150;seed++){
    let g=E.start(E.createGame({size:E.SIZES[seed%3],speed:E.SPEEDS[seed%E.SPEEDS.length],seed})),control=seed;
    for(let tick=0;tick<500&&g.status==='playing';tick++){
      control=(Math.imul(control,1103515245)+12345)>>>0;if(control%3===0)g=E.queueTurn(g,E.DIRECTIONS[(control>>>4)%4]);
      const previous=json(g),next=E.step(g);assert.equal(json(g),previous);assert(E.validateGame(next),'seed '+seed+' tick '+tick);assert.deepEqual(E.deserializeState(E.serializeState(next)),next);g=next;
    }
    assert(['lost','playing','won'].includes(g.status));
  }
});
console.log(`Snake engine: ${groups} groups passed, including 150 seeded complete-play samples.`);
