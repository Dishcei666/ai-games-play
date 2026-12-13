'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../engine.js');
const raw=fs.readFileSync(path.join(__dirname,'frozen-v1.json')),manifest=require('./frozen-v1.manifest.json');
const hash=crypto.createHash('sha256').update(raw).digest('hex');
if(hash!==manifest.sha256)throw Error('Frozen Go v1 digest mismatch');
const dataset=JSON.parse(raw);
function create(record){let game=E.createPosition(record.initial);for(const move of record.moves){const result=move===null?E.pass(game):E.play(game,move);if(!result.ok)throw Error('Frozen Go v1 illegal history');game=result.game;}return game;}
const cases=dataset.cases.map(record=>Object.freeze({id:record.id,category:record.category,scope:record.scope,createGame:()=>create(record),accept:(game,result)=>record.expectedMoves.includes(result.move)&&(result.move===null?E.pass(game):E.play(game,result.move)).ok}));
const openings=dataset.openings.map(record=>Object.freeze({id:record.id,createGame:()=>create(record)}));
module.exports=Object.freeze({cases:Object.freeze(cases),openings:Object.freeze(openings),metadata:Object.freeze({...manifest,version:1,baseline:dataset.baseline,limitations:dataset.limitations,policy:dataset.policy})});
