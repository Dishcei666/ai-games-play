'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../engine.js');
const dir=__dirname,raw=fs.readFileSync(path.join(dir,'ladder-v2.json')),manifest=require('./ladder-v2.manifest.json');
if(crypto.createHash('sha256').update(raw).digest('hex')!==manifest.sha256)throw Error('Frozen ladder v2 digest mismatch');
const data=JSON.parse(raw);
function replay(record){let game=E.createPosition(record.initial);for(const move of record.moves){const result=move===null?E.pass(game):E.play(game,move);if(!result.ok)throw Error('Invalid frozen ladder v2 history '+record.id);game=result.game;}return game;}
const cases=data.cases.map(record=>Object.freeze({id:record.id,category:record.category,scope:'declared-attack-region-full-defense-horizon',partition:record.partition,record,createGame:()=>replay(record),accept:(game,result)=>record.expectedStatus==='win'?record.acceptedMoves.includes(result.move):record.expectedStatus==='refuted'?!record.rejectedMoves.includes(result.move):!record.acceptedMoves.includes(result.move)}));
module.exports=Object.freeze({cases:partition=>Object.freeze(cases.filter(x=>!partition||x.partition===partition)),replay,metadata:Object.freeze({...manifest,limitations:data.limitations,policy:data.policy})});
