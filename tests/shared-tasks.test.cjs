'use strict';
const assert = require('node:assert/strict');
const {create,isAbortError} = require('../assets/shared/tasks.js');
const delay = () => new Promise(resolve=>setTimeout(resolve,5));
class FakeWorker {
  static instances=[];
  constructor(url){this.url=url;this.terminated=false;FakeWorker.instances.push(this);}
  postMessage(message){this.message=message;}
  reply(value,id=this.message.id){if(this.onmessage)this.onmessage({data:{id,value}});}
  terminate(){this.terminated=true;}
}
(async()=>{
  const client=create({workerUrl:'worker.js',WorkerClass:FakeWorker,fallback:payload=>payload+1,timeoutMs:1000});
  let task=client.run(4), worker=FakeWorker.instances.at(-1);
  assert(client.busy);worker.reply('stale',worker.message.id-1);assert(client.busy);worker.reply(9);
  assert.deepEqual(await task,{value:9,source:'worker'});assert(!client.busy);
  task=client.run(8);assert.equal(FakeWorker.instances.at(-1),worker,'Idle worker is reused');
  const stale=worker.onmessage;const aborted=assert.rejects(task,isAbortError);client.cancel();await aborted;assert(worker.terminated);stale({data:{id:worker.message.id,value:999}});assert(!client.busy);
  const old=client.run(1);const oldAborted=assert.rejects(old,isAbortError);const latest=client.run(2);await oldAborted;
  worker=FakeWorker.instances.at(-1);worker.reply(3);assert.equal((await latest).value,3);
  task=client.run(5);worker=FakeWorker.instances.at(-1);worker.onerror({preventDefault(){}});
  assert.deepEqual(await task,{value:6,source:'fallback'});assert(worker.terminated);
  const blocked=create({workerUrl:'worker.js',WorkerClass:class{constructor(){throw Error('file origin');}},fallback:x=>x*2});
  assert.deepEqual(await blocked.run(6),{value:12,source:'fallback'});blocked.dispose();
  const fallback=create({WorkerClass:null,fallback:x=>x+10});
  const waiting=fallback.run(2);const abortWaiting=assert.rejects(waiting,isAbortError);fallback.cancel();await abortWaiting;await delay();assert(!fallback.busy);
  const slow=create({workerUrl:'worker.js',WorkerClass:FakeWorker,fallback:()=>{throw Error('should not run');},timeoutMs:15});
  const timed=slow.run(1);worker=FakeWorker.instances.at(-1);await assert.rejects(timed,e=>e.name==='TimeoutError');assert(worker.terminated);slow.dispose();
  let complete;
  const asynchronous=create({WorkerClass:null,fallback:()=>new Promise(resolve=>{complete=resolve;})});
  const pending=asynchronous.run(0);const cancelled=assert.rejects(pending,isAbortError);await delay();asynchronous.cancel();complete(42);await cancelled;await delay();assert(!asynchronous.busy);asynchronous.dispose();
  client.dispose();fallback.dispose();await assert.rejects(client.run(1),isAbortError);
  assert.throws(()=>create({}),TypeError);await assert.rejects(create({fallback:()=>1}).run(0,{timeoutMs:Infinity}),RangeError);
  console.log('Shared task checks passed: worker reuse, IDs, stale response, abort, replacement, startup/error fallback, queued/async fallback cancellation, timeout and disposal.');
})().catch(error=>{console.error(error);process.exitCode=1;});
