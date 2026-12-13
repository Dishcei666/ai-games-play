'use strict';
// One-shot DEV freeze. No AI module or AI result determines an answer.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),E=require('../engine.js'),O=require('./material-oracle-v1.cjs');
const dir=__dirname,file=path.join(dir,'material-v1.json'),manifestFile=path.join(dir,'material-v1.manifest.json'),sourceFile=path.join(dir,'material-v1-source.json');
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
function snapshot(game){return{initial:{size:game.size,board:game.initial.board,turn:game.initial.turn,komi:game.komi},moves:game.history.filter(x=>x.type==='play'||x.type==='pass').map(x=>x.type==='pass'?null:x.index)};}
function source(){
  if(fs.existsSync(sourceFile))return JSON.parse(fs.readFileSync(sourceFile,'utf8'));
  const discovered=JSON.parse(fs.readFileSync(path.resolve(dir,'../../../test-results/go-multistone-expanded.json'),'utf8')),selected=[discovered.found[1],discovered.found[4]];
  if(selected.some(x=>!x||x.targets.length!==3||x.line.length!==9))throw Error('Independent three-stone source is missing');
  const data={format:1,id:'go-material-dev-source-v1-20261111',policy:'Rules-only geometry discovery before AI evaluation. Authored legal positions, not human games or global solutions.',shapes:selected.map((x,index)=>({id:index===0?'stair-three':'hook-three',size:x.size,board:x.board,targets:x.targets,region:x.region,rootMoves:x.rootMoves,maxPlies:x.maxPlies,discoveryLine:x.line,discoveryOracle:x.oracle}))};
  fs.writeFileSync(sourceFile,JSON.stringify(data,null,2)+'\n',{flag:'wx'});return data;
}
function immediate(game,kind){
  const board=game.board.slice(),white=kind===2?[79,80]:[70,71,79,80],black=kind===2?[70,71]:[61,62,69],move=78;
  if(white.concat(black).some(i=>board[i]))throw Error('Material alternative overlaps the tactical source');
  for(const i of white)board[i]=2;for(const i of black)board[i]=1;
  return{game:E.createPosition({size:game.size,board,turn:game.turn}),move,white,black};
}
function inspectImmediate(game,move,targets){
  const played=E.play(game,move);if(!played.ok||played.captured.length<1)throw Error('Immediate material alternative is not a real capture');
  const targetBefore=E.groupAt(game.board,targets[0],game.size);if(targetBefore.stones.length!==targets.length||targetBefore.stones.some(i=>!targets.includes(i)))throw Error('Invalid target before immediate alternative');
  if(targets.some(i=>played.game.board[i]!==game.board[i]))throw Error('Alternative must be separate from the long target');
  let maxOpponentCapture=0,targetCanRemain=false;
  for(const move of E.legalMoves(played.game).concat(null)){
    const reply=move===null?E.pass(played.game):E.play(played.game,move);if(!reply.ok)continue;
    maxOpponentCapture=Math.max(maxOpponentCapture,reply.captured.length);
    if(targets.every(i=>reply.game.board[i]===played.game.board[i]))targetCanRemain=true;
  }
  if(!targetCanRemain)throw Error('Immediate alternative does not leave a target-saving choice');
  return{move,captured:played.captured.slice(),captureCount:played.captured.length,maxOpponentCapture,worstNetAfterOneReply:played.captured.length-maxOpponentCapture,scope:'immediate-capture-then-all-legal-one-ply-replies'};
}
function create(){
  if(fs.existsSync(file)||fs.existsSync(manifestFile))throw Error('Frozen material DEV already exists; never overwrite it');
  const src=source(),sourceRaw=fs.readFileSync(sourceFile),cases=[];
  for(const shape of src.shapes)for(const immediateCount of [2,4]){
    const original=E.createPosition({size:shape.size,board:shape.board,turn:1}),alt=immediate(original,immediateCount),game=alt.game,targets=E.groupAt(game.board,shape.targets[0],game.size).stones;
    if(targets.length!==3||game.turn!==1)throw Error('Expected three target stones');
    const goal={type:'capture',targets,minNetGain:3,color:1},region=shape.region.slice().sort((a,b)=>a-b),rootMoves=shape.rootMoves.slice(),maxPlies=9;
    const target=O.answer(game,{...goal,region,rootMoves,maxPlies});if(target.roots.some(x=>x.status==='illegal')||!target.acceptedMoves.length)throw Error(shape.id+' has no legal three-net capture root');
    const short=inspectImmediate(game,alt.move,targets),longBetter=goal.minNetGain>short.worstNetAfterOneReply,shortBetter=short.worstNetAfterOneReply>goal.minNetGain;
    if(!longBetter&&!shortBetter)throw Error('Material preference must be strict');
    const preferred=longBetter?target.acceptedMoves:[short.move],id='dev-'+shape.id+'-three-vs-'+immediateCount;
    cases.push({id,partition:'dev',category:'bounded-material-preference',...snapshot(game),sourceId:shape.id,goal,attackRegion:region,defenseScope:'full-board-and-pass',rootMoves,maxPlies,acceptedMoves:target.acceptedMoves,rejectedMoves:target.roots.filter(x=>x.status!=='win').map(x=>x.move),preferredMoves:preferred,preferredReason:longBetter?'long-proof-net-three-exceeds-immediate-guarantee':'immediate-guarantee-exceeds-long-proof-net-three',immediateAlternative:short,oracle:{target,comparison:'declared-long-proof-versus-immediate-capture',longGuaranteedNet:goal.minNetGain,immediateGuaranteedNet:short.worstNetAfterOneReply},notes:'Only the declared long capture and immediate capture are compared. Higher bounded guaranteed net capture is preferred; this is not territory evaluation, global WDL or a proof that no other move is better.'});
    console.log(id,JSON.stringify(cases.at(-1).oracle));
  }
  if(cases.length!==4||cases.filter(x=>x.preferredReason.startsWith('long-proof')).length!==2)throw Error('Expected two positive and two negative material controls');
  const dataset={format:1,id:'go-material-dev-v1-20261111',createdAt:new Date().toISOString(),baseline:'cc5ce6e',partition:'DEV-only; frozen v4 HOLDOUT remains untouched by AI',source:{file:'material-v1-source.json',sha256:hash(sourceRaw)},policy:'Frozen before AI evaluation. Two independent three-stone nine-ply capture shapes receive separate immediate two/four-stone capture alternatives. Independent finite answers require actual net three after all full-board defenses. Selection compares only declared alternatives, never full-board optimality.',limitations:['Authored legal positions, not human or professional games.','Target capture is restricted to the declared attack region and root set; defense and pass are full-board.','Immediate guarantee is actual capture minus the maximum opponent capture in any one legal reply, including pass.','A strict bounded material preference does not account for territory, influence, ko value or unlisted moves and is not WDL.','Four DEV cases contain two paired board comparisons; they are not a holdout or a statistically sufficient strength set.'],cases};
  const data=JSON.stringify(dataset,null,2)+'\n',manifest={format:1,id:dataset.id,dataset:'material-v1.json',sha256:hash(data),oracle:O.VERSION,oracleSha256:hash(fs.readFileSync(path.join(dir,'material-oracle-v1.cjs'))),generatorSha256:hash(fs.readFileSync(__filename)),sourceSha256:hash(sourceRaw),rulesSha256:hash(fs.readFileSync(path.join(dir,'../engine.js'))),cases:4,dev:4,holdout:0,positive:2,negative:2};
  fs.writeFileSync(file,data,{flag:'wx'});fs.writeFileSync(manifestFile,JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(manifest,null,2));
}
if(require.main===module){if(process.argv[2]!=='--freeze')throw Error('Usage: node freeze-material-v1.cjs --freeze');create();}
