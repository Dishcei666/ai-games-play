(function(root,factory){'use strict';const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.GoClock=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const VERSION=1,LIMIT_MS=25000;
  function create(){return{version:VERSION,remainingMs:LIMIT_MS,timeouts:0};}
  function restore(value){return value&&value.version===VERSION&&Number.isInteger(value.remainingMs)&&value.remainingMs>=0&&value.remainingMs<=LIMIT_MS&&Number.isInteger(value.timeouts)&&value.timeouts>=0&&value.timeouts<=2?{version:VERSION,remainingMs:value.remainingMs,timeouts:value.timeouts}:null;}
  function nextTurn(value){return{...value,remainingMs:LIMIT_MS};}
  function consume(value,deltaMs,running){
    if(!running||value.timeouts>=2||!Number.isFinite(deltaMs)||deltaMs<=0)return{clock:value,event:null};
    const remainingMs=Math.max(0,value.remainingMs-deltaMs);
    if(remainingMs>0)return{clock:{...value,remainingMs},event:null};
    const timeouts=value.timeouts+1;
    return{clock:{...value,timeouts,remainingMs:timeouts===1?LIMIT_MS:0},event:timeouts===1?'warning':'forfeit'};
  }
  function serialize(value){return{version:VERSION,remainingMs:Math.ceil(value.remainingMs),timeouts:value.timeouts};}
  return Object.freeze({VERSION,LIMIT_MS,create,restore,nextTurn,consume,serialize});
});
