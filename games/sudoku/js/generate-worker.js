'use strict';
importScripts('engine.js');
self.onmessage = function (event) {
  const { id, payload } = event.data;
  try { self.postMessage({ id, value: self.SudokuEngine.generate(payload.difficulty, payload.seed) }); }
  catch (_) { self.postMessage({ id, error: '数独生成失败' }); }
};
