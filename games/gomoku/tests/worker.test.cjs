'use strict';
const assert=require('node:assert/strict');
const {createClient}=require('../ai-client.js');
(async()=>{
  const workers=[],timers=new Map();let timerId=0,fallbackCalls=0,lastDelay=null;
  const fallback={clear(){},async search(options){fallbackCalls++;options.onProgress?.({nodes:1});return{move:{r:1,c:2},source:'FALLBACK'};}};
  const client=createClient({fallback,createWorker(){const worker={terminated:false,terminate(){this.terminated=true;},postMessage(message){this.request=message;}};workers.push(worker);return worker;},schedule(fn,ms){lastDelay=ms;timers.set(++timerId,fn);return timerId;},unschedule(id){timers.delete(id);}});
  let progress=0;
  const first=client.search({difficulty:'sharp',grid:[[0]],onProgress(){progress++;}});
  assert.equal(lastDelay,17000,'Fifteen-second sharp computation receives the existing two-second worker startup grace');
  const old=workers[0];assert.equal(typeof old.request.options.onProgress,'undefined');assert.equal(old.request.options.budgetMs,15000);
  old.onmessage({data:{id:old.request.id+1,result:{move:{r:9,c:9}}}});
  old.onmessage({data:{id:old.request.id,progress:{nodes:4}}});assert.equal(progress,1);
  const cancelled=assert.rejects(first,{name:'AbortError'});client.cancel();await cancelled;assert(old.terminated);
  const second=client.search({difficulty:'standard'}),secondWorker=workers[1];
  assert.equal(lastDelay,17000,'Standard and sharp share fifteen seconds plus two seconds of worker delivery grace');
  assert.equal(secondWorker.request.options.budgetMs,15000,'The standard worker receives the full fifteen-second allowance');
  old.onmessage({data:{id:old.request.id,result:{move:{r:9,c:9}}}});
  secondWorker.onmessage({data:{id:secondWorker.request.id,result:{move:{r:2,c:3}}}});assert.deepEqual((await second).move,{r:2,c:3});assert.equal(timers.size,0);
  const failed=client.search({difficulty:'casual',budgetMs:25000});assert.equal(workers[2].request.options.budgetMs,15000);workers[2].onerror();assert.equal((await failed).source,'FALLBACK');assert.equal(fallbackCalls,1);assert(workers[2].terminated);
  const noMoreWorkers=workers.length;await client.search({});assert.equal(workers.length,noMoreWorkers,'worker failure falls back without repeatedly creating forbidden file:// workers');
  const timeoutClient=createClient({fallback,createWorker(){return{postMessage(){},terminate(){}};},schedule(fn,ms){lastDelay=ms;timers.set(++timerId,fn);return timerId;},unschedule(id){timers.delete(id);}});
  const timeout=timeoutClient.search({difficulty:'sharp',budgetMs:20});assert.equal(lastDelay,2020,'An explicit short budget overrides the sharp default');Array.from(timers.values()).at(-1)();assert.equal((await timeout).source,'FALLBACK');assert.equal(timers.size,0);
  const blocked=createClient({fallback,createWorker(){throw new Error('file:// prohibited');}});assert.equal((await blocked.search({})).source,'FALLBACK');
  // A file:// fallback and the worker transport must not secretly retain the
  // old standard 1.1-second allowance after the AI policies become identical.
  for(const [difficulty,budget]of [['casual',15000],['standard',15000],['sharp',15000],[undefined,15000],['unknown',15000],['toString',15000]]){
    let received;
    const offline=createClient({now:()=>0,fallback:{clear(){},async search(options){received=options;return{move:{r:1,c:2}};}}});
    const result=await offline.search({difficulty});
    assert.equal(received.budgetMs,budget);assert.equal(result.requestedBudgetMs,budget);assert.equal(result.fallbackBudgetMs,budget);
    assert.equal(received.difficulty,difficulty,'The transport preserves the selected difficulty name');
  }
  // Deterministic elapsed time proves recovery cannot gain another full fifteen
  // seconds after spending time in a failed worker or its delivery watchdog.
  let clock=100,recoveryWorker,recoveryDelay,recoveryTimer;
  const allowances=[];
  const recovery=createClient({now:()=>clock,fallback:{clear(){},async search(options){allowances.push(options.budgetMs);return{move:{r:1,c:2},budgetMs:options.budgetMs};}},
    createWorker(){return recoveryWorker={postMessage(){},terminate(){this.terminated=true;}};},
    schedule(fn,ms){recoveryDelay=ms;recoveryTimer=fn;return 1;},unschedule(){}});
  const recovering=recovery.search({difficulty:'sharp'});clock+=3000;recoveryWorker.onerror();
  const recovered=await recovering;
  assert.equal(allowances.at(-1),12000,'Only the remaining twelve seconds may run after a three-second worker failure');
  assert.equal(recovered.requestedBudgetMs,15000);assert.equal(recovered.fallbackBudgetMs,12000);assert.equal(recovered.totalElapsedMs,3000);assert(recoveryWorker.terminated);
  let timedWorker;
  const exhausted=createClient({now:()=>clock,fallback:{clear(){},async search(options){allowances.push(options.budgetMs);return{move:{r:1,c:2},budgetMs:options.budgetMs};}},
    createWorker(){return timedWorker={postMessage(){},terminate(){this.terminated=true;}};},schedule(fn,ms){recoveryDelay=ms;recoveryTimer=fn;return 1;},unschedule(){}});
  const exhaustedRequest=exhausted.search({difficulty:'sharp'});assert.equal(recoveryDelay,17000);clock+=17000;recoveryTimer();
  const exhaustedResult=await exhaustedRequest;
  assert.equal(allowances.at(-1),0,'An expired worker watchdog only permits immediate fallback, never another fifteen-second search');
  assert.equal(exhaustedResult.requestedBudgetMs,15000);assert.equal(exhaustedResult.fallbackBudgetMs,0);assert(timedWorker.terminated);
  const E=require('../engine.js'),AI=require('../ai.js'),empty=E.createGame(9),bounded=AI.createEngine();let zeroTimer;
  const realRecovery=createClient({now:()=>clock,fallback:bounded,createWorker(){return{postMessage(){},terminate(){}};},schedule(fn){zeroTimer=fn;return 1;},unschedule(){}});
  const quick=realRecovery.search({grid:empty.grid,piece:1,difficulty:'sharp',useBook:false});clock+=17000;zeroTimer();
  const quickResult=await quick;
  assert.equal(quickResult.budgetMs,0);assert.equal(quickResult.fallbackBudgetMs,0);
  assert(E.isLegalMove(empty.grid,quickResult.move.r,quickResult.move.c,1,'freestyle'),'A real zero-budget fallback still supplies a legal immediate candidate');
  const cancelledResult=createClient({fallback:{clear(){},async search(){return null;}}});assert.equal(await cancelledResult.search({difficulty:'sharp'}),null,'Null cancellation/absence results remain null');
  let skippedCalls=0;
  const preCancelled=createClient({fallback:{clear(){},async search(){skippedCalls++;return null;}}});
  const beforeStart=preCancelled.search({difficulty:'sharp'}),beforeStartRejected=assert.rejects(beforeStart,{name:'AbortError'});preCancelled.cancel();await beforeStartRejected;await Promise.resolve();assert.equal(skippedCalls,0,'Cancellation before the fallback microtask must skip computation entirely');
  let release;const slow=createClient({fallback:{clear(){},search(){return new Promise(resolve=>{release=resolve;});}}});
  const late=slow.search({});await Promise.resolve();const aborted=assert.rejects(late,{name:'AbortError'});slow.cancel();release({move:{r:3,c:3}});await aborted;
  console.log('Gomoku worker passed: serializable messages, progress, generation IDs, cancellation/termination, stale replies, timeout, shared worker/fallback deadline, file:// fallback and cancelled fallback.');
})().catch(error=>{console.error(error);process.exitCode=1;});
