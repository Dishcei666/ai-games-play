'use strict';
// Rules-only generation. This module deliberately imports no AI, evaluator or benchmark answer.
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const go=require('../games/go/engine.js');
const gomoku=require('../games/gomoku/engine.js');
const xiangqi=require('../games/xiangqi/js/engine.js');
const root=path.resolve(__dirname,'..');
const output=path.join(root,'docs/chess-positions-20261111.json');
const engines={go:'games/go/engine.js',gomoku:'games/gomoku/engine.js',xiangqi:'games/xiangqi/js/engine.js'};
const hash=value=>createHash('sha256').update(value).digest('hex');
const fingerprint=file=>hash(fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n'));

function initial(game,{size,rule}){
  if(game==='go')return go.createGame({size});
  if(game==='gomoku')return gomoku.createGame(size,rule);
  return xiangqi.createGame();
}
function advance(game,state,move){
  if(game==='go'){const result=move===null?go.pass(state):go.play(state,move);return result.ok?result.game:null;}
  if(game==='gomoku')return move===null?gomoku.pass(state):gomoku.play(state,move.r,move.c);
  return move&&xiangqi.applyMove(state,move.from,move.to);
}
function terminal(game,state){
  return game==='gomoku'?state.gameOver:game==='go'?state.phase!=='playing':state.status==='ended';
}
function actions(game,state){
  if(game==='go')return go.legalMoves(state);
  if(game==='xiangqi')return xiangqi.getLegalMoves(state.board,state.turn).map(({from,to})=>({from,to}));
  const moves=[];
  for(let r=0;r<state.size;r++)for(let c=0;c<state.size;c++){
    const central=Math.max(Math.abs(r-(state.size>>1)),Math.abs(c-(state.size>>1)))<=5;
    if(central&&gomoku.isLegalMove(state.grid,r,c,state.turn,state.rule))moves.push({r,c});
  }
  return moves;
}
function generatePosition(spec){
  let seed=spec.seed,state=initial(spec.game,spec);
  const moves=[];
  while(moves.length<spec.plies){
    const candidates=actions(spec.game,state);
    let next=null;
    while(candidates.length){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const [move]=candidates.splice(seed%candidates.length,1);
      const child=advance(spec.game,state,move);
      if(!child||terminal(spec.game,child))continue;
      next=child;moves.push(move);break;
    }
    if(!next)throw Error('Unable to generate '+spec.id);
    state=next;
  }
  return {...spec,turn:state.turn,moves};
}
function replay(item){
  let state=initial(item.game,item);
  for(const move of item.moves){
    state=advance(item.game,state,move);
    if(!state||terminal(item.game,state))throw Error('Invalid opening ledger '+item.id);
  }
  if(state.turn!==item.turn||item.moves.length!==item.plies)throw Error('Fixture turn or ply count changed '+item.id);
  return state;
}
function generate(){
  const specs=[];
  const add=(game,size,rule,phase,seed,plies)=>{
    specs.push({id:[game,size,rule,phase,seed].filter(x=>x!==null).join('-'),game,size,rule,phase,seed,plies});
  };
  for(const [i,size]of [9,13,19].entries()){
    add('go',size,go.RULE_VERSION,'opening',19771111+i*279,7+i*2);
    add('go',size,go.RULE_VERSION,'middle',20261111+i*709,35+i*16);
  }
  for(const [i,plies]of [7,12,26,35,46,61].entries()){
    add('xiangqi',null,'casual-repeat-v1',i<2?'opening':'middle',3912200+i*113,plies);
  }
  for(const [i,size]of [13,15,19].entries())for(const [j,rule]of ['freestyle','renju'].entries()){
    add('gomoku',size,rule,'opening',4831120+i*209+j*107,5+i+j);
    add('gomoku',size,rule,'middle',2111210+i*179+j*211,17+i*4+j);
  }
  const fixtures=specs.map(generatePosition);
  return {format:1,id:'chess-rules-seeds-20261111',baseline:'45fb5a0',
    policy:'Rules-only legal replay. No decision oracle for these positions. All seeds and lengths selected before candidate results. Repeated timings and swapped sides reuse the same independent position.',
    generatorSha256:fingerprint(__filename),ruleSha256:Object.fromEntries(Object.entries(engines).map(([game,file])=>[game,fingerprint(path.join(root,file))])),
    positionsSha256:hash(JSON.stringify(fixtures)),fixtures};
}
function read(){
  const data=JSON.parse(fs.readFileSync(output,'utf8'));
  if(data.format!==1||data.positionsSha256!==hash(JSON.stringify(data.fixtures)))throw Error('Frozen positions checksum mismatch');
  return data;
}
if(require.main===module){
  if(process.argv.length!==3||process.argv[2]!=='--freeze')throw Error('Usage: node scripts/chess-fixtures.cjs --freeze');
  const data=generate();
  fs.writeFileSync(output,JSON.stringify(data,null,2)+'\n',{flag:'wx'});
  console.log(data.id,data.fixtures.length,data.positionsSha256);
}
module.exports={read,generate,replay,advance,terminal,fingerprint};
