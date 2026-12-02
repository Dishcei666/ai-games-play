'use strict';
importScripts('engine.js','proof.js','threats.js','forcing.js','ai.js');
const engine = self.NovaEngine.createEngine();
self.onmessage = async function (event) {
  const { id, options } = event.data;
  try {
    const result = await engine.search({ ...options, onProgress: info => self.postMessage({ id, progress: info }) });
    self.postMessage({ id, result });
  } catch (_) { self.postMessage({ id, error: '五子棋搜索失败' }); }
};
