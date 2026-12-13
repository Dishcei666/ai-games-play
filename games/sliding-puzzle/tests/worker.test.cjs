'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const E = require('../js/engine.js');
const messages = [];
const context = vm.createContext({ performance, postMessage: value => messages.push(structuredClone(value)) });
context.self = context;
context.importScripts = name => {
  assert.equal(name, 'engine.js');
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', name), 'utf8'), context);
};
vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/solver-worker.js'), 'utf8'), context);
for (const size of E.SIZES) {
  let game = E.createGame({ size, seed: 17, difficulty: 'easy' });
  context.onmessage({ data: { id: size, game: structuredClone(game) } });
  const reply = messages.at(-1);
  assert.equal(reply.id, size);
  assert.equal(reply.result.status, 'solved');
  assert.equal(reply.result.optimal, size === 3);
  assert(reply.result.nodes <= 250000);
  for (const index of reply.result.steps) {
    assert(E.availableMoves(game).includes(index));
    game = E.moveTile(game, index);
  }
  assert.equal(game.status, 'solved');
}
context.onmessage({ data: { id: 'invalid', game: null } });
assert.equal(messages.at(-1).id, 'invalid');
assert.equal(messages.at(-1).result.status, 'invalid');
assert.equal(messages.at(-1).result.steps, null);
console.log('华容道 Worker 协议：四尺寸真实脚本求解与完整路径验证、任务 ID、无效输入通过（Node VM 协议测试）。');
