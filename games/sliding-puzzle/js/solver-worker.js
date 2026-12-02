'use strict';
importScripts('engine.js');
self.onmessage = function (event) {
  const { id, game } = event.data || {};
  try {
    self.postMessage({ id, result: self.SlidingPuzzleEngine.analyzeSolution(game, { timeLimitMs: 250, maxNodes: 250000 }) });
  } catch (_) {
    self.postMessage({ id, result: { status: 'invalid', steps: null, nodes: 0, elapsedMs: 0 } });
  }
};
