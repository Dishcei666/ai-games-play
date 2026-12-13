'use strict';
const assert = require('node:assert/strict');
const E = require('../js/engine.js'), S = require('../js/solver.js');
const publicBoard = (rows, cols, mineCount, values = {}, flags = []) => ({ rows, cols, mineCount, status: 'playing', cells: Array.from({length:rows*cols},(_,i)=>({revealed:Object.hasOwn(values,i),value:Object.hasOwn(values,i)?values[i]:null,flagged:flags.includes(i)})) });
let checks = 0;
function test(name, fn) { fn(); checks++; console.log('✓ '+name); }
test('公开数字为零时给出确定安全格',()=>{ const p=publicBoard(3,3,1,{0:0});const h=S.getHint(p);assert(h);assert.equal(h.action,'reveal');assert([1,3,4].includes(h.index));assert(h.explanation.includes('安全')); });
test('未翻数字不作为推理信息、旗帜不作为雷的证据',()=>{
  const p=publicBoard(3,3,1,{4:1},[0]);assert.equal(S.getHint(p),null);
  const invalid=structuredClone(p);invalid.cells[0].value=1;assert.equal(S.getHint(invalid),null);
});
test('邻格数量等于所需雷数时可确定雷',()=>{ const p=publicBoard(2,2,3,{0:3}),h=S.getHint(p);assert(h);assert.equal(h.action,'flag');assert([1,2,3].includes(h.index)); });
test('总雷数参与排除、错误旗可安全撤下',()=>{
  const p=publicBoard(1,5,1,{0:1},[1]);
  const h=S.getHint(p);assert(h);assert.equal(h.index,2);assert.equal(h.action,'reveal');assert.equal(h.technique,'总雷数排除');
  for(const i of [2,3,4])p.cells[i].flagged=true;const next=S.getHint(p);assert(next);assert.equal(next.index,2);assert.equal(next.action,'unflag');
});
test('相同公开局面给出相同建议，且不读取隐藏答案',()=>{
  const p=publicBoard(3,3,1,{0:0});const before=JSON.stringify(p);
  const guarded=new Proxy(p,{get(target,key){if(['board','counts','seed','firstIndex'].includes(key))throw Error('Hidden information accessed');return target[key];}});
  assert.deepEqual(S.getHint(guarded),S.getHint(p));assert.equal(JSON.stringify(p),before);
  const poisoned={...p,board:Array(9).fill(1),counts:Array(9).fill(8),seed:999};assert.deepEqual(S.getHint(poisoned),S.getHint(p));
});
test('无确定推理时返回null，不把猜测当安全提示',()=>{
  const p=publicBoard(2,2,1,{0:1});assert.equal(S.getHint(p),null);
  for(const status of ['ready','won','lost','toString'])assert.equal(S.getHint({...p,status}),null);
});
test('损坏或自相矛盾的公开状态不产生错误建议',()=>{
  for(const p of [null,{},publicBoard(1,1,1),{...publicBoard(2,2,1),cells:Array(4)},publicBoard(2,2,1,{0:2,1:0})])assert.equal(S.getHint(p),null);
});
test('随机局面逐步使用全部建议，不会翻雷或错标，涵盖子集推理',()=>{
  let suggestions=0,subset=0,global=0;
  for(let seed=0;seed<100;seed++){
    let g=E.reveal(E.createGame({rows:9,cols:9,mines:10,seed}),40);
    for(let step=0;step<150&&g.status==='playing';step++){
      const h=S.getHint(E.getPublicState(g));if(!h)break;suggestions++;
      if(h.technique==='子集排除')subset++;if(h.technique==='总雷数排除')global++;
      assert.equal(g.revealed[h.index],false);
      if(h.action==='reveal'){assert.equal(g.board[h.index],0);g=E.reveal(g,h.index);}
      else if(h.action==='flag'){assert.equal(g.board[h.index],1);g=E.toggleFlag(g,h.index);}
      else {assert.equal(g.board[h.index],0);assert(g.flags[h.index]);g=E.toggleFlag(g,h.index);}
      assert.notEqual(g.status,'lost');assert(E.validateState(g));
    }
  }
  assert(suggestions>500);assert(subset>0,'实际生成局面应使用子集推理');assert(global>0,'实际生成局面应使用总雷数排除');
});
test('大棋盘与错误旗不影响建议的正确性',()=>{
  for(const cfg of [{rows:16,cols:16,mines:40},{rows:16,cols:30,mines:99},{rows:24,cols:30,mines:252}])for(let seed=0;seed<5;seed++){
    let g=E.reveal(E.createGame({...cfg,seed:'large-'+seed}),Math.floor(cfg.rows/2)*cfg.cols+Math.floor(cfg.cols/2));
    for(let i=0;i<g.revealed.length;i+=17)if(!g.revealed[i])g=E.toggleFlag(g,i);
    for(let step=0;step<20&&g.status==='playing';step++){
      const h=S.getHint(E.getPublicState(g));if(!h)break;
      if(h.action==='reveal'){assert.equal(g.board[h.index],0);g=E.reveal(g,h.index);}
      else if(h.action==='flag'){assert.equal(g.board[h.index],1);assert(!g.flags[h.index]);g=E.toggleFlag(g,h.index);}
      else{assert.equal(g.board[h.index],0);assert(g.flags[h.index]);g=E.toggleFlag(g,h.index);}
      assert.notEqual(g.status,'lost');
    }
  }
});
test('穷举排除：多条相邻约束联合穷举得到差集链覆盖不到的确定安全格',()=>{
  // 唯一合法布雷：1、3 为雷，其余安全；三组约束互不为子集，总雷数也不足以直接判定。
  const p=publicBoard(2,5,2,{6:1,7:2,8:1});
  const h=S.getHint(p);assert(h);assert.equal(h.technique,'穷举排除');assert.equal(h.index,0);assert.equal(h.action,'reveal');
  assert.match(h.explanation,/穷举/);
});
test('穷举排除结合总雷数得到确定雷格',()=>{
  // {0,2} 恰有一颗雷、全局三格共两颗雷，联合推出 3 必为雷。
  const p=publicBoard(1,4,2,{1:1});
  const h=S.getHint(p);assert(h);assert.equal(h.technique,'穷举排除');assert.equal(h.index,3);assert.equal(h.action,'flag');
});
test('穷举排除不把真随机二选一当作确定建议',()=>{
  // 两颗雷、四个未知格且无数字约束时任何穷举结论都不为 0/1，必须仍返回 null。
  assert.equal(S.getHint(publicBoard(1,5,2,{})),null);
  assert.equal(S.getHint(publicBoard(2,2,1,{0:1})),null);
});
console.log(`Minesweeper solver: ${checks} groups passed, public information only, including 100 seeded games.`);
