'use strict';
importScripts('engine.js', 'ai.js');
self.onmessage = async function (event) {
  try { self.postMessage(await self.XiangqiAI.search(event.data.game, event.data.options)); }
  catch (_) { self.postMessage({ move: null, depth: 0, nodes: 0, elapsedMs: 0, score: 0, error: true }); }
};
