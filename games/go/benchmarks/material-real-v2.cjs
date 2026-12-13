'use strict';
// Frozen DEV loader; it never recomputes or changes oracle answers.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),E=require('../engine.js'),dir=__dirname;
const raw=fs.readFileSync(path.join(dir,'material-real-v2.json')),manifest=require('./material-real-v2.manifest.json');
if(crypto.createHash('sha256').update(raw).digest('hex')!==manifest.sha256)throw Error('Frozen real material DEV digest mismatch');
const data=JSON.parse(raw);
function replay(record){let game=E.createPosition(record.initial);for(const move of record.moves){const result=move===null?E.pass(game):E.play(game,move);if(!result.ok)throw Error('Invalid frozen real material history '+record.id);game=result.game;}return game;}
const cases=data.cases.map(record=>{if(![5,7].includes(record.proofPlies))throw Error('Invalid real material proofPlies '+record.id);return Object.freeze({id:record.id,category:record.category,partition:record.partition,record,proofPlies:record.proofPlies,createGame:()=>replay(record),accept:(game,result)=>record.preferredMoves.includes(result.move),proofRequired:record.preferredReason.startsWith('long-proof')});});
module.exports=Object.freeze({cases:Object.freeze(cases),replay,metadata:Object.freeze({...manifest,policy:data.policy,limitations:data.limitations,partition:data.partition,source:data.source})});
