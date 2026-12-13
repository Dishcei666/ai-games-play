'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const E=require('../js/engine.js'),Tasks=require('../../../assets/shared/tasks.js');
const script=fs.readFileSync(path.join(__dirname,'../js/generate-worker.js'),'utf8');
function scope(){const messages=[],self={postMessage(message){messages.push(message);}};vm.runInNewContext(script,{self,importScripts(file){assert.equal(file,'engine.js');self.SudokuEngine=E;}});return{self,messages};}
(async()=>{
  const w=scope();w.self.onmessage({data:{id:23,payload:{difficulty:'medium',seed:'worker-fixed'}}});const reply=w.messages[0];assert.equal(reply.id,23);assert.deepEqual(reply.value,E.generate('medium','worker-fixed'));assert(E.validatePuzzle(reply.value.puzzle,reply.value.solution));
  w.self.SudokuEngine={generate(){throw new Error('test');}};w.self.onmessage({data:{id:24,payload:{}}});assert.equal(w.messages[1].id,24);assert.equal(typeof w.messages[1].error,'string');
  const workers=[];class FakeWorker{constructor(url){assert.equal(url,'js/generate-worker.js');this.scope=scope();workers.push(this);}postMessage(request){this.request=request;}terminate(){this.terminated=true;}complete(){this.scope.self.onmessage({data:this.request});this.onmessage?.({data:this.scope.messages[0]});}}
  const tasks=Tasks.create({workerUrl:'js/generate-worker.js',WorkerClass:FakeWorker,fallback:payload=>E.generate(payload.difficulty,payload.seed),timeoutMs:500});
  const stale=tasks.run({difficulty:'hard',seed:'cancel'}),old=workers[0],handler=old.onmessage;const cancelled=assert.rejects(stale,{name:'AbortError'});tasks.cancel();await cancelled;assert(old.terminated);
  const live=tasks.run({difficulty:'easy',seed:'live'});handler({data:{id:old.request.id,value:E.generate('hard','late')}});workers.at(-1).complete();const result=await live;assert.equal(result.source,'worker');assert.equal(result.value.seed,'live');tasks.dispose();
  const fallback=Tasks.create({workerUrl:'js/generate-worker.js',WorkerClass:class{constructor(){throw new Error('file://');}},fallback:payload=>E.generate(payload.difficulty,payload.seed),timeoutMs:500});
  const local=await fallback.run({difficulty:'medium',seed:'offline'});assert.equal(local.source,'fallback');assert(E.validatePuzzle(local.value.puzzle,local.value.solution));fallback.dispose();
  console.log('Sudoku worker passed: real worker protocol, deterministic unique generation, safe error envelope, terminated stale task IDs, latest result and file:// fallback.');
})().catch(error=>{console.error(error);process.exitCode=1;});
