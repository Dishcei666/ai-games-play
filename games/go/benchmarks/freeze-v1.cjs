'use strict';
// Dataset construction uses legal rules and the independent finite oracle only.
// Once created, v1 is immutable; future datasets must use a new version name.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../engine.js'),O=require('./frozen-oracle.cjs');
const dir=__dirname,file=path.join(dir,'frozen-v1.json'),manifestFile=path.join(dir,'frozen-v1.manifest.json');
const hash=text=>crypto.createHash('sha256').update(text).digest('hex');
function snapshot(game){return{initial:{size:game.size,board:game.initial.board,turn:game.initial.turn,komi:game.komi},moves:game.history.filter(x=>x.type==='play'||x.type==='pass').map(x=>x.type==='pass'?null:x.index)};}
function replay(record){let game=E.createPosition(record.initial);for(const move of record.moves){const next=move===null?E.pass(game):E.play(game,move);if(!next.ok)throw Error('Invalid frozen line');game=next.game;}return game;}
function position(black,white,turn=1){const board=Array(81).fill(0);black.forEach(i=>board[i]=1);white.forEach(i=>board[i]=2);return E.createPosition({size:9,board,turn});}
function randomSnapshots(seed,inspect){let state=seed,game=E.createGame({size:9});for(let ply=0;ply<200;ply++){state=(Math.imul(state,1664525)+1013904223)>>>0;let result;for(let d=0;d<81;d++){const trial=E.play(game,(state%81+d)%81);if(trial.ok){result=trial;break;}}if(!result)break;game=result.game;if(inspect(game,result,ply))return game;}return null;}
function create(){
  if(fs.existsSync(file)||fs.existsSync(manifestFile))throw Error('Frozen v1 already exists; never overwrite it');
  const cases=[];
  function add(id,category,scope,game,goal){const solved=O.solve(game,goal);if(!solved.accepted.length)throw Error('No accepted legal action');cases.push({id,category,scope,...snapshot(game),goal,expectedMoves:solved.accepted,oracle:{best:solved.best,nodes:solved.nodes}});}
  const board=Array(81).fill(1),target=[30,31,32,40];target.forEach(i=>board[i]=2);[10,16,64,70,39,41,49].forEach(i=>board[i]=0);
  add('sealed-short-reading','short-forcing','all-board-all-defense-five-ply-capture-goal',E.createPosition({size:9,board}),{type:'capture-horizon',color:1,targets:target,plies:5});
  add('chain-emergency','weak-chain','one-ply-rule-goal-not-global-WDL',position([56,57,58],[47,48,49,55,65,66,67]),{type:'liberties-one-ply',color:1,targets:[56,57,58],liberties:3});
  const material=randomSnapshots(311,(game,_,ply)=>ply===50);
  add('reply-profit-choice','counterattack','all-board-all-defense-two-ply-net-captures',material,{type:'material-two-ply',color:material.turn});
  let ko=null;for(let seed=811;seed<900&&!ko;seed++)ko=randomSnapshots(seed,(game,result,ply)=>ply>35&&result.captured.length===1&&E.play(game,result.captured[0]).code==='superko');
  if(!ko)throw Error('No independently replayable ko fixture');
  add('history-dependent-ko','ko-control','actual-history-legality-control-not-strength',ko,{type:'legal-ko-control',color:ko.turn});
  const boundary=[3,3,4,4,5,4,4,3,3],area=Array.from({length:81},(_,i)=>i%9<boundary[Math.floor(i/9)]?1:2);
  [10,55,16,70,23,40,59].forEach(i=>area[i]=0);
  add('irregular-boundary-endgame','area-endgame','formal-one-ply-area-comparison-not-full-WDL',E.createPosition({size:9,board:area,turn:2,komi:0}),{type:'area-one-ply',color:2});
  const starts=[[],[20,60,56,24],[30,40,31,39,21,49],[21,59,23,57,40,42,41,38],[10,70,20,60,11,69,12,68,21,59],[40,20,31,60,49,24,39,56,41,30],[0,1,9,2,18,11,10,3,19,12,20,4],[60,30,50,31,40,32,41,39,51,48,42,38]];
  const openings=starts.map((moves,i)=>{let game=E.createGame({size:9});for(const move of moves){const next=E.play(game,move);if(!next.ok)throw Error('Invalid diverse opening');game=next.game;}return{id:'frozen-start-'+(i+1),...snapshot(game)};});
  const dataset={format:1,version:1,createdAt:new Date().toISOString(),baseline:'30083de',policy:'withheld-from-primary-AI-development; only rules/oracle checked before final algorithm freeze',limitations:['Finite declared goals are not global WDL.','No complete ladder, net, ko-threat-value or sente/reverse-sente coverage yet.','Color swaps and mirrors do not count as independent cases.','This set is retired as an untouched holdout after its first AI evaluation.'],cases,openings};
  const data=JSON.stringify(dataset,null,2)+'\n',manifest={format:1,dataset:'frozen-v1.json',sha256:hash(data),oracleSha256:hash(fs.readFileSync(path.join(dir,'frozen-oracle.cjs'))),generatorSha256:hash(fs.readFileSync(__filename)),cases:cases.length,openings:openings.length};
  fs.writeFileSync(file,data);fs.writeFileSync(manifestFile,JSON.stringify(manifest,null,2)+'\n');
  console.log(JSON.stringify(manifest));
}
if(require.main===module)create();
module.exports={replay};
