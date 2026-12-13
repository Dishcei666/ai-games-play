'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const L=require('../js/levels.js');
const E=require('../js/engine.js');
const copy=value=>structuredClone(value);
assert(Object.isFrozen(L.DEFINITIONS));
for(const d of L.DEFINITIONS){
  assert(Object.isFrozen(d.controls[0]));assert(L.validateLevel(d).valid);
  const compiled=L.compileLevel(d);assert.deepEqual(compiled,E.getLevel(d.id));assert(Object.isFrozen(compiled.path[0]));
  assert.equal(compiled.entrySpeed,85+d.id*10);assert.equal(compiled.totalBalls,24+d.id*6);
}
for(const change of [d=>d.version=2,d=>d.id=0,d=>d.name='',d=>d.colors=['red','red'],d=>d.colors=['cyan','red'],d=>d.speed=0,d=>d.entrySpeed=2,d=>d.totalBalls=0,d=>d.theme='unknown',d=>d.goal='unknown',d=>d.shooter.x=-1,d=>d.controls[1]=[0,0],d=>d.controls=Array(3).fill([100,100]),d=>d.controls[0]=[NaN,20]]){
  const d=copy(L.DEFINITIONS[0]);change(d);assert.equal(L.validateLevel(d).valid,false);assert.throws(()=>L.compileLevel(d),RangeError);
}
const overlap=copy(L.DEFINITIONS[0]);overlap.shooter={x:825,y:570};assert.match(L.validateLevel(overlap).errors.join(','),/发射器/);
const crossing=copy(L.DEFINITIONS[0]);crossing.controls=[[150,150],[800,500],[800,150],[150,500]];crossing.shooter={x:80,y:320};assert.match(L.validateLevel(crossing).errors.join(','),/自交|重叠/);
assert.throws(()=>L.compileAll([L.DEFINITIONS[1]]),RangeError);assert.throws(()=>L.compileAll([]),RangeError);
const context={};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/levels.js'),'utf8'),context);vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/engine.js'),'utf8'),context);
assert.equal(JSON.stringify(context.ZumaEngine.createGame({seed:9})),JSON.stringify(E.createGame({seed:9})),'直接文件浏览器与Node使用同一关卡数据和种子逻辑');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');assert(html.indexOf('js/levels.js')<html.indexOf('js/engine.js'));
console.log('Zuma level checks passed: frozen definitions, compatible seeds, config bounds, curves, self intersection, shooter separation, goal/theme validation and offline script order.');
