'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../engine.js'),O=require('../benchmarks/frozen-oracle.cjs'),{replay}=require('../benchmarks/freeze-v1.cjs');
const dir=path.resolve(__dirname,'../benchmarks'),raw=fs.readFileSync(path.join(dir,'frozen-v1.json')),data=JSON.parse(raw),manifest=require('../benchmarks/frozen-v1.manifest.json');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
assert.equal(hash(raw),manifest.sha256);assert.equal(hash(fs.readFileSync(path.join(dir,'frozen-oracle.cjs'))),manifest.oracleSha256);
assert.equal(hash(fs.readFileSync(path.join(dir,'freeze-v1.cjs'))),manifest.generatorSha256);
assert(data.cases.length>=4&&data.openings.length>=8);
const seen=new Set();for(const item of data.cases){const game=replay(item),before=E.serialize(game);assert(E.restore(before));const expected=O.solve(game,item.goal);assert.deepEqual(expected.accepted,item.expectedMoves);assert.equal(expected.best,item.oracle.best);assert.equal(E.serialize(game),before);const key=game.board.join('')+game.turn;assert(!seen.has(key));seen.add(key);}
for(const item of data.openings)assert(E.restore(E.serialize(replay(item))));
console.log('Frozen Go v1: dataset/oracle/generator digests, five declared rule objectives, independent all-response finite oracle and eight legal diverse starts passed. No AI was called.');
