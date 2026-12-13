'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),E=require('../engine.js'),dir=__dirname,raw=fs.readFileSync(path.join(dir,'material-v1.json')),manifest=require('./material-v1.manifest.json');
if(crypto.createHash('sha256').update(raw).digest('hex')!==manifest.sha256)throw Error('Frozen material DEV digest mismatch');
const data=JSON.parse(raw);
function replay(record){let game=E.createPosition(record.initial);for(const move of record.moves){const result=move===null?E.pass(game):E.play(game,move);if(!result.ok)throw Error('Invalid frozen material history '+record.id);game=result.game;}return game;}
const cases=data.cases.map(record=>Object.freeze({id:record.id,category:record.category,partition:record.partition,record,createGame:()=>replay(record),accept:(game,result)=>record.preferredMoves.includes(result.move),proofRequired:record.preferredReason.startsWith('long-proof')}));
module.exports=Object.freeze({cases:Object.freeze(cases),replay,metadata:Object.freeze({...manifest,policy:data.policy,limitations:data.limitations,partition:data.partition,source:data.source})});
