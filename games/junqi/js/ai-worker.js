'use strict';
self.window = self;
importScripts('config.js', 'board-spec.js', 'game-state.js', 'rules.js', 'ai.js');
self.onmessage = function (event) {
  const { id, request } = event.data;
  try { self.postMessage({ id, result: self.JunqiAI.decide(request) }); }
  catch (_) { self.postMessage({ id, error: true }); }
};
