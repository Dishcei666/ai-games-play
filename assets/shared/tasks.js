(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CollectionTasks = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';
  // 仅共享计算生命周期，各游戏仍保留独立的规则、状态与预算。
  const error = (name, message) => Object.assign(new Error(message), {name});
  function create(options) {
    if (!options || typeof options.fallback !== 'function') throw new TypeError('Task fallback required');
    const WorkerClass = options.WorkerClass === undefined ? root.Worker : options.WorkerClass;
    let worker = null, pending = null, sequence = 0, disposed = false;
    const stopWorker = () => {if (worker) {worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;worker.terminate();worker=null;}};
    function settle(task, value, failure, source) {
      if (pending!==task) return;
      pending=null;clearTimeout(task.timer);
      if (failure) task.reject(failure);else task.resolve({value,source});
    }
    function fallback(task) {
      if (pending!==task || task.fallback) return;
      task.fallback=true;stopWorker();
      // 留出绘制“正在计算”的机会；fallback 自身须遵守传入的预算。
      task.fallbackTimer=setTimeout(()=>{
        if (pending!==task) return;
        try { Promise.resolve(options.fallback(task.payload,{id:task.id,timeoutMs:task.timeoutMs,isCancelled:()=>pending!==task})).then(value=>settle(task,value,null,'fallback'),failure=>settle(task,null,failure)); }
        catch (failure) {settle(task,null,failure);}
      },0);
    }
    function cancel() {
      sequence++;
      if (pending) {const task=pending;clearTimeout(task.fallbackTimer);settle(task,null,error('AbortError','计算已取消'));stopWorker();}
    }
    function run(payload, runOptions = {}) {
      if (disposed) return Promise.reject(error('AbortError','计算器已关闭'));
      cancel();
      const timeoutMs = runOptions.timeoutMs===undefined ? (options.timeoutMs===undefined?5000:options.timeoutMs) : runOptions.timeoutMs;
      if (!Number.isFinite(timeoutMs) || timeoutMs<1 || timeoutMs>120000) return Promise.reject(new RangeError('Invalid task timeout'));
      return new Promise((resolve,reject)=>{
        const task={id:++sequence,payload,resolve,reject,timeoutMs,fallback:false,timer:null,fallbackTimer:null};pending=task;
        task.timer=setTimeout(()=>{if(pending===task){clearTimeout(task.fallbackTimer);stopWorker();settle(task,null,error('TimeoutError','计算超过时间预算'));}},timeoutMs);
        if (typeof WorkerClass!=='function' || !options.workerUrl) {fallback(task);return;}
        try {
          if (!worker) worker=new WorkerClass(options.workerUrl);
          worker.onmessage=event=>{
            const message=event.data;
            if (pending!==task || !message || message.id!==task.id) return;
            if (message.error) fallback(task);else if (Object.prototype.hasOwnProperty.call(message,'value')) settle(task,message.value,null,'worker');
          };
          worker.onerror=event=>{if(event&&typeof event.preventDefault==='function')event.preventDefault();fallback(task);};
          worker.onmessageerror=()=>fallback(task);
          worker.postMessage({id:task.id,payload});
        } catch (_) {fallback(task);}
      });
    }
    function dispose() {cancel();stopWorker();disposed=true;}
    return Object.freeze({run,cancel,dispose,get busy(){return pending!==null;}});
  }
  return Object.freeze({create,isAbortError:value=>!!value&&value.name==='AbortError'});
});
