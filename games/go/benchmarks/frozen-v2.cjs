'use strict';
// A blind validation set. Expected moves stay in the closure, never enter AI.
const E=require('../engine.js');
const raw=require('./frozen-v2.json');
const manifest=require('./frozen-v2.manifest.json');
const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
freeze(raw);freeze(manifest);
function restored(item){const game=E.restore(item.game);if(!game)throw Error('Invalid frozen V2 game '+item.id);return game;}
const cases=raw.cases.map(item=>Object.freeze({id:item.id,category:item.category,scope:item.scope,createGame:()=>restored(item),accept:(game,result)=>{
  if(!result||result.move!==null&&!Number.isInteger(result.move))return false;
  const transition=result.move===null?E.pass(game):E.play(game,result.move);
  return transition.ok&&item.oracle.accepted.includes(result.move);
}}));
const openings=raw.openings.map(item=>Object.freeze({id:item.id,createGame:()=>restored(item)}));
module.exports=Object.freeze({cases:Object.freeze(cases),openings:Object.freeze(openings),metadata:manifest});
