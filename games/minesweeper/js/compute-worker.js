'use strict';
importScripts('engine.js', 'solver.js', 'generation.js');
self.onmessage = event => {
  const { id, payload } = event.data;
  try { self.postMessage({ id, value: self.MinesweeperGeneration.run(payload) }); }
  catch (_) { self.postMessage({ id, error: true }); }
};
