'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const E = require('../js/engine.js');
let groups = 0;
function test(name, run) { run(); groups++; console.log('✓ ' + name); }
const copy = value => JSON.parse(JSON.stringify(value));
function layout(rows, extra = {}) {
  const size = rows.length, game = E.createGame({ size, seed: 123 });
  game.board = rows.flat(); game.won = game.board.some(value => value >= 2048);
  const any = game.board.includes(0) || game.board.some((value, index) => value <= 2 ** 51 && (index % size + 1 < size && game.board[index + 1] === value || index + size < game.board.length && game.board[index + size] === value));
  game.status = any ? 'playing' : 'lost';
  return { ...game, ...extra };
}
const row = (values, extra = {}) => layout([values,[0,0,0,0],[0,0,0,0],[0,0,0,0]], extra);
const freeze = state => { Object.freeze(state.board); return Object.freeze(state); };

test('4/5/6 棋盘初始两块、零分零步、独立数组和浏览器全局导出', () => {
  for (const size of E.SIZES) {
    const state = E.createGame({ size, seed: 0 });
    assert.equal(state.board.length, size * size); assert.equal(state.board.filter(Boolean).length, 2);
    assert(state.board.every(value => [0,2,4].includes(value))); assert.equal(state.score, 0); assert.equal(state.moves, 0);
    assert.equal(state.status, 'playing'); assert.equal(state.won, false); assert(E.validateState(state));
    assert.notEqual(state.board, E.createGame({ size, seed: 0 }).board);
  }
  const browser = {}; vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/engine.js'),'utf8'), browser);
  assert.equal(JSON.stringify(browser.Game2048Engine.createGame({ seed: 2 })), JSON.stringify(E.createGame({ seed: 2 })));
});

test('尺寸、种子和异常配置严格拒绝；数值及日期字符串种子可复现', () => {
  for (const size of [0,3,7,4.5,'4',null,NaN,Infinity]) assert.throws(() => E.createGame({size}), RangeError);
  for (const options of [null,[],true,1]) assert.throws(() => E.createGame(options), RangeError);
  for (const seed of [null,{},[],NaN,Infinity,1.5,Number.MAX_SAFE_INTEGER+1]) assert.throws(() => E.createGame({seed}), RangeError);
  for (const seed of [0,123,-1,'2048-daily-v1:2026-10-25']) assert.deepEqual(E.createGame({seed}), E.createGame({seed}));
  assert.notDeepEqual(E.createGame({seed:'2048-daily-v1:2026-10-25'}), E.createGame({seed:'2048-daily-v1:2026-10-26'}));
});

test('横向压缩与同一步单次合并：2222→44、2240→440、4448→848', () => {
  for (const [input,expected,score] of [[[2,2,2,2],[4,4,0,0],8],[[2,2,4,0],[4,4,0,0],4],[[4,4,4,8],[8,4,8,0],8],[[4,4,8,8],[8,16,0,0],24],[[0,2,0,2],[4,0,0,0],4],[[2,4,2,4],[2,4,2,4],0]]) {
    const preview = E.previewMove(row(input), 'left');
    assert.deepEqual(preview.board.slice(0,4),expected); assert.equal(preview.scoreGain,score);
  }
  assert.deepEqual(E.previewMove(row([2,2,2,2]),'right').board.slice(0,4),[0,0,4,4]);
  assert.deepEqual(E.previewMove(row([2,2,4,0]),'right').board.slice(0,4),[0,0,4,4]);
});

test('四个方向一致，列合并不跨行且 5/6 尺寸遵守同一规则', () => {
  const state = layout([[2,4,0,0],[2,0,8,0],[2,4,8,0],[2,4,0,0]]);
  assert.deepEqual(E.previewMove(state,'up').board,[4,8,16,0,4,4,0,0,0,0,0,0,0,0,0,0]);
  assert.deepEqual(E.previewMove(state,'down').board,[0,0,0,0,0,0,0,0,4,4,0,0,4,8,16,0]);
  assert.equal(E.previewMove(state,'up').scoreGain,32); assert.equal(E.previewMove(state,'down').scoreGain,32);
  for (const size of [5,6]) {
    const rows = Array.from({length:size},()=>Array(size).fill(0));rows[0]=Array(size).fill(2);
    const p=E.previewMove(layout(rows),'left');
    assert.deepEqual(p.board.slice(0,size),size===5?[4,4,2,0,0]:[4,4,4,0,0,0]);assert.equal(p.scoreGain,Math.floor(size/2)*4);
  }
});

test('有效移动仅生成一块2或4，得分加合并值并且只计一步', () => {
  const state=row([2,2,4,4]),next=E.move(state,'left'),preview=E.previewMove(state,'left');
  const spawned=next.board.map((v,i)=>v!==preview.board[i]?i:-1).filter(i=>i>=0);
  assert.equal(spawned.length,1);assert.equal(preview.board[spawned[0]],0);assert([2,4].includes(next.board[spawned[0]]));
  assert.equal(next.score,12);assert.equal(next.moves,1);assert.notEqual(next.rngState,state.rngState);assert(E.validateState(next));
  let twos=0,fours=0;
  for(let seed=0;seed<2000;seed++) { const s=row([0,0,0,2]);s.rngState=seed;const p=E.previewMove(s,'left'),n=E.move(s,'left');const value=n.board.find((v,i)=>v!==p.board[i]);if(value===2)twos++;else if(value===4)fours++;else assert.fail('spawn must be 2/4'); }
  assert(twos>1700&&twos<1900);assert(fours>100&&fours<300);
});

test('无效方向、静止方向不计步不加分不耗随机源，也不改原对象', () => {
  const state=freeze(row([2,4,8,16]));
  for(const direction of ['left','up','LEFT','',null,{},'toString']) assert.equal(E.move(state,direction),state);
  assert.equal(E.previewMove(state,'bad'),null);assert.deepEqual(E.availableMoves(state),['down']);
  assert.equal(E.canMove(state,'left'),false);assert.equal(E.canMove(state,'right'),false);assert.equal(E.canMove(state,'down'),true);assert.equal(E.canMove(state),true);
});

test('满盘判负，水平或垂直可合并时仍可继续', () => {
  const full=layout([[2,4,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,2]]);
  assert.equal(full.status,'lost');assert.equal(E.canMove(full),false);assert.deepEqual(E.availableMoves(full),[]);assert(E.validateState(full));
  for(const direction of E.DIRECTIONS)assert.equal(E.move(full,direction),full);
  const horizontal=copy(full);horizontal.board[1]=2;horizontal.status='playing';assert(E.canMove(horizontal,'left'));assert(E.canMove(horizontal,'right'));assert(E.validateState(horizontal));
  const vertical=copy(full);vertical.board[4]=2;vertical.status='playing';assert(E.canMove(vertical,'up'));assert(E.canMove(vertical,'down'));
});

test('首次2048标志保持，继续挑战不会被引擎阻断，工具清除后仍保留达标记录', () => {
  const state=row([1024,1024,0,0]),won=E.move(state,'left');
  assert.equal(won.won,true);assert.equal(E.maxTile(won),2048);assert.equal(won.score,2048);assert.equal(won.status,'playing');
  const continued=E.move(won,'right');assert.notEqual(continued,won);assert.equal(continued.won,true);
  const cleared=E.clearValue(continued,2048);assert.equal(cleared.won,true);assert(E.maxTile(cleared)<2048);assert(E.validateState(cleared));
});

test('交换两个不同非空数字，不加分、不补新块、不计步、不耗RNG；空格及同值交换无效', () => {
  const state=freeze(row([2,4,2,0])),next=E.swap(state,0,1);
  assert.deepEqual(next.board.slice(0,4),[4,2,2,0]);assert.equal(next.score,state.score);assert.equal(next.moves,state.moves);assert.equal(next.rngState,state.rngState);
  for(const pair of [[0,0],[0,2],[0,3],[-1,1],[0,16],[null,1],[0.5,1]])assert.equal(E.swap(state,...pair),state);
  const lost=layout([[2,4,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,2]]),rescued=E.swap(lost,0,1);
  assert.equal(rescued.status,'playing');assert(E.validateState(rescued));
});

test('清除指定值的全部方块，空盘可在下次方向输入生成一块后继续', () => {
  const state=freeze(row([2,4,2,4])),cleared=E.clearValue(state,2);
  assert.deepEqual(cleared.board.slice(0,4),[0,4,0,4]);assert.equal(cleared.score,state.score);assert.equal(cleared.moves,state.moves);assert.equal(cleared.rngState,state.rngState);
  for(const value of [0,3,8,'2',NaN,null])assert.equal(E.clearValue(state,value),state);
  const empty=E.clearValue(cleared,4);assert(empty.board.every(v=>v===0));assert(E.validateState(empty));assert.deepEqual(E.availableMoves(empty),E.DIRECTIONS);
  const restarted=E.move(empty,'up');assert.equal(restarted.board.filter(Boolean).length,1);assert.equal(restarted.moves,1);assert.equal(restarted.score,0);assert.notEqual(restarted.rngState,empty.rngState);assert(E.validateState(restarted));
});

test('冻结输入下预览、移动、工具保持不可变，快照往返可恢复相同下块', () => {
  const state=freeze(row([2,2,4,0])),before=JSON.stringify(state);
  const first=E.move(state,'left'),roundtrip=JSON.parse(before),second=E.move(roundtrip,'left');
  assert.deepEqual(first,second);E.previewMove(state,'left');E.swap(state,0,2);E.clearValue(state,2);assert.equal(JSON.stringify(state),before);
  assert.notEqual(first.board,state.board);assert(E.validateState(roundtrip));
});

test('存档严格拒绝稀疏、枚举、非安全整数、非2次幂和状态矛盾', () => {
  const state=E.createGame({seed:7});
  for(const bad of [null,{},[],{...state,version:2},{...state,size:'4'},{...state,board:Array(16)},{...state,board:Array(16).fill(3)},{...state,board:Array(15).fill(0)}])assert.equal(E.validateState(bad),false);
  for(const field of ['score','moves'])for(const value of [-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,'4',null])assert.equal(E.validateState({...state,[field]:value}),false,field+':'+value);
  for(const value of [1,2,6,Number.MAX_SAFE_INTEGER])assert.equal(E.validateState({...state,score:value}),false);
  for(const field of ['seed','rngState'])for(const value of [-1,0x100000000,0.5,'42',null])assert.equal(E.validateState({...state,[field]:value}),false);
  for(const status of ['won','ready','toString',null])assert.equal(E.validateState({...state,status}),false);
  for(const value of [true,1,2 ** 53,-2,0.5]){const bad=copy(state);bad.board[0]=value;assert.equal(E.validateState(bad),false);}
  for(const value of [2 ** 49+1,2 ** 51-1,2 ** 51+1,2 ** 52-1,2 ** 52-2])assert.equal(E.validateState(row([value,0,0,0])),false,'near-power integers must not pass rounded Math.log2: '+value);
  const falseLoss={...state,status:'lost'};assert.equal(E.validateState(falseLoss),false);
  const mismatch=row([2048,0,0,0]);mismatch.won=false;assert.equal(E.validateState(mismatch),false);
  const inherited=Object.create(state);assert.equal(E.validateState(inherited),false);
});

test('极大合法数值不经32位截断，超出安全合并或计数能力时保持原状态', () => {
  const large=row([2 ** 32,2 ** 32,0,0]);assert(E.validateState(large));assert.equal(E.previewMove(large,'left').board[0],2 ** 33);assert(E.validateState(E.move(large,'left')));
  const max=row([2 ** 52,2 ** 52,0,0]);assert.equal(E.validateState(max),false,'the total tile mass must also stay safely representable');assert.equal(E.previewMove(max,'left'),null);assert.equal(E.move(max,'left'),max);
  const overScore=row([2,2,0,0],{score:Number.MAX_SAFE_INTEGER-3});assert(E.validateState(overScore));assert.equal(E.move(overScore,'left'),overScore);
  const overMoves=row([0,2,0,0],{moves:Number.MAX_SAFE_INTEGER});assert.equal(E.move(overMoves,'left'),overMoves);
});

test('100种子完整对局：质量守恒、确定随机、合法存档以及有限步终局', () => {
  let ended=0;
  for(let seed=0;seed<100;seed++){
    let state=E.createGame({size:4,seed}),twin=E.createGame({size:4,seed});
    for(let step=0;step<3000&&state.status==='playing';step++){
      const options=E.availableMoves(state);assert(options.length>0);
      const direction=options[(seed+step*7)%options.length],beforeMass=state.board.reduce((a,b)=>a+b,0),preview=E.previewMove(state,direction);
      const next=E.move(state,direction);twin=E.move(twin,direction);assert.deepEqual(next,twin);assert(E.validateState(next));
      assert.equal(next.moves,state.moves+1);assert.equal(next.score,state.score+preview.scoreGain);
      assert([2,4].includes(next.board.reduce((a,b)=>a+b,0)-beforeMass));state=next;
    }
    assert.equal(state.status,'lost');ended++;
  }
  assert.equal(ended,100);
});

test('动作轨迹涵盖每个来源、合并双来源与唯一生成格，四方向跨尺寸且不改变随机协议',()=>{
  for(const size of E.SIZES)for(let seed=0;seed<16;seed++){
    let game=E.createGame({size,seed});
    for(let step=0;step<30&&game.status==='playing';step++){
      const directions=E.availableMoves(game),direction=directions[(seed+step)%directions.length],before=JSON.stringify(game),details=E.moveWithDetails(freeze(game),direction),preview=E.previewMove(game,direction);
      assert.deepEqual(details.state,E.move(game,direction));assert.equal(JSON.stringify(game),before);assert(!Object.hasOwn(details.state,'movements'));
      const occupied=game.board.flatMap((v,i)=>v?[i]:[]);assert.deepEqual(details.movements.map(m=>m.from).sort((a,b)=>a-b),occupied);
      const reconstructed=Array(size*size).fill(0),groups=new Map();
      for(const m of details.movements){assert.equal(m.value,game.board[m.from]);assert(Number.isInteger(m.to)&&m.to>=0&&m.to<game.board.length);reconstructed[m.to]+=m.value;const list=groups.get(m.to)||[];list.push(m);groups.set(m.to,list);
        if(['left','right'].includes(direction)){assert.equal(Math.floor(m.from/size),Math.floor(m.to/size));assert(direction==='left'?m.to<=m.from:m.to>=m.from);}
        else{assert.equal(m.from%size,m.to%size);assert(direction==='up'?m.to<=m.from:m.to>=m.from);}
      }
      assert.deepEqual(reconstructed,preview.board);
      for(const merge of details.merges){const sources=groups.get(merge.to);assert.equal(sources.length,2);assert(sources.every(m=>m.merged));assert.equal(sources[0].value,sources[1].value);assert.deepEqual(merge.from,sources.map(m=>m.from));assert.equal(merge.value,sources[0].value*2);}
      assert.equal(details.merges.length,[...groups.values()].filter(g=>g.length===2).length);
      assert(details.spawn);assert.equal(preview.board[details.spawn.index],0);assert([2,4].includes(details.spawn.value));assert.equal(details.state.board[details.spawn.index],details.spawn.value);
      const withSpawn=reconstructed.slice();withSpawn[details.spawn.index]=details.spawn.value;assert.deepEqual(withSpawn,details.state.board);game=details.state;
    }
  }
});

test('无效动作不产生视觉事件，空盘补块输出单个生成格，双合并顺序明确',()=>{
  const state=row([2,4,0,0]);for(const direction of ['left','bad',null])assert.deepEqual(E.moveWithDetails(state,direction),{state,movements:[],merges:[],spawn:null});
  const details=E.moveWithDetails(row([2,2,2,2]),'right');assert.deepEqual(details.merges,[{to:3,from:[3,2],value:4},{to:2,from:[1,0],value:4}]);
  const empty=E.clearValue(row([2,2,0,0]),2),added=E.moveWithDetails(empty,'up');assert.deepEqual(added.movements,[]);assert.deepEqual(added.merges,[]);assert(added.spawn);assert.equal(added.state.moves,1);
});

console.log(`2048 engine: ${groups} groups passed, including 100 deterministic complete games and cross-size animation trajectories.`);
