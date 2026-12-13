'use strict';
// 重现同一合法往返局，报告性能而不把机器速度写成容易波动的测试断言。
const E = require('../games/spider/js/engine.js');
const {performance} = require('node:perf_hooks');
let state=E.createGame({suits:1,seed:98});
for (let i=0;i<1200;i++) state=i%2===0?E.move(state,7,4,5):E.move(state,5,5,7);
if (state.moves!==1200) throw Error('Benchmark action fixture changed');
const start=performance.now();
for(let i=0;i<12;i++)if(!E.serializeState(state))throw Error('Serialization failed');
const serializeMs=performance.now()-start, text=E.serializeState(state), restoreStart=performance.now(), restored=E.deserializeState(text);
if(!restored||E.serializeState(restored)!==text)throw Error('Replay validation failed');
console.log(JSON.stringify({moves:state.moves,serializations:12,serializeMs:Number(serializeMs.toFixed(2)),restoreMs:Number((performance.now()-restoreStart).toFixed(2)),bytes:Buffer.byteLength(text)},null,2));
