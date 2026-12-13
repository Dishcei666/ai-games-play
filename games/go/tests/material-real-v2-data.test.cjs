'use strict';
// Independent frozen-data audit. No AI, candidates, evaluation or runtime solver.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../engine.js'),O=require('../benchmarks/material-atari-oracle-v2.cjs'),D=require('../benchmarks/material-real-v2.cjs'),suite=require('../benchmarks/suite.cjs');
const dir=path.resolve(__dirname,'../benchmarks'),ROOT=path.resolve(__dirname,'../../..'),manifest=D.metadata,hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const expected=[
  {id:'dev-real-two-five-vs-one',targets:[28,29],depths:{37:5,27:5},rejected:[],illegal:{},preferred:[37,27],proofPlies:5,longNet:2,immediateNet:1,immediate:{22:[21]},branches:{}},
  {id:'dev-real-two-seven-vs-one',targets:[58,67],depths:{66:7},rejected:[76],illegal:{},preferred:[66],proofPlies:7,longNet:2,immediateNet:1,immediate:{51:[50]},branches:{}},
  {id:'dev-real-four-five-external',targets:[66,75,76,74],depths:{57:5},rejected:[],illegal:{77:'suicide'},preferred:[57],proofPlies:5,longNet:4,immediateNet:0,immediate:{},branches:{'independent-80':[80]}},
  {id:'dev-real-three-five-vs-one',targets:[34,43,42],depths:{44:5},rejected:[35],illegal:{},preferred:[44],proofPlies:5,longNet:3,immediateNet:1,immediate:{3:[4],17:[16]},branches:{'root-44-recapture':[44]}},
  {id:'dev-real-two-five-external',targets:[63,72],depths:{73:5},rejected:[54],illegal:{},preferred:[73],proofPlies:5,longNet:2,immediateNet:0,immediate:{},branches:{'independent-36':[36]}},
  {id:'dev-real-eight-five-vs-one',targets:[35,44,53,52,51,50,49,62],depths:{42:5},rejected:[71],illegal:{},preferred:[42],proofPlies:5,longNet:8,immediateNet:1,immediate:{8:[17],75:[66],77:[68]},branches:{}},
  {id:'dev-real-immediate-four-control',targets:[42,51],depths:{43:7,52:7},rejected:[],illegal:{},preferred:[76],proofPlies:7,longNet:2,immediateNet:4,immediate:{76:[77,68,59,58]},branches:{}}
];
const source=JSON.parse(fs.readFileSync(path.join(dir,'material-real-v2-source.json'),'utf8')),data=JSON.parse(fs.readFileSync(path.join(dir,'material-real-v2.json'),'utf8'));
const inputFiles=['material-real-v2.json','material-real-v2-source.json','material-real-v2.manifest.json','material-real-v2.cjs','material-atari-oracle-v2.cjs','freeze-material-real-v2.cjs'].map(file=>path.join(dir,file));
inputFiles.push(path.resolve(__dirname,'../engine.js'),...source.reports.map(report=>path.join(ROOT,report.file)));
const inputHashes=new Map(inputFiles.map(file=>[file,hash(fs.readFileSync(file))]));
for(const [file,key]of [['material-real-v2.json','sha256'],['material-real-v2-source.json','sourceSha256'],['material-atari-oracle-v2.cjs','oracleSha256'],['freeze-material-real-v2.cjs','generatorSha256'],['material-real-v2.cjs','loaderSha256']])assert.equal(hash(fs.readFileSync(path.join(dir,file))),manifest[key],file);
assert.equal(hash(fs.readFileSync(path.resolve(__dirname,'../engine.js'))),manifest.rulesSha256);
assert.equal(data.source.sha256,manifest.sourceSha256);assert.equal(manifest.oracle,O.VERSION);assert.equal(manifest.baseline,'e81fa35');
assert.deepEqual([...fs.readFileSync(path.join(dir,'material-atari-oracle-v2.cjs'),'utf8').matchAll(/require\((['"])(.*?)\1\)/g)].map(x=>x[2]),['../engine.js'],'oracle imports rules only');
assert.equal(D.cases.length,7);assert.equal(data.cases.length,7);assert.equal(source.cases.length,7);assert.equal(manifest.cases,7);assert.equal(manifest.dev,7);assert.equal(manifest.holdout,0);assert.equal(manifest.positive,6);assert.equal(manifest.negative,1);
assert.equal(source.partition,'DEV-only');assert(source.cases.every(x=>x.partition==='dev'));assert(data.partition.includes('DEV-only')&&data.partition.includes('holdout:0'));
assert.deepEqual(D.cases.map(x=>x.id).sort(),expected.map(x=>x.id).sort());assert.deepEqual(manifest.proofPlies,[5,7]);
for(const report of source.reports)assert.equal(hash(fs.readFileSync(path.join(ROOT,report.file))),report.sha256,report.file);
function replaySource(sourceCase){
  const reportRaw=fs.readFileSync(path.join(ROOT,sourceCase.report.file));assert.equal(hash(reportRaw),sourceCase.report.sha256);
  const sample=JSON.parse(reportRaw).samples[sourceCase.game];assert(sample&&Array.isArray(sample.trace));assert.equal(sample.opening,sourceCase.opening.id);
  let game;
  if(sourceCase.opening.kind==='report.startPosition'){
    assert.equal(typeof sample.startPosition,'string');assert.equal(sourceCase.opening.position,sample.startPosition);game=E.restore(sample.startPosition);
  }else{
    assert.equal(sourceCase.opening.kind,'suite.openings');assert.equal(sample.startPosition,undefined);const opening=suite.openings.find(x=>x.id===sample.opening);assert(opening);game=opening.createGame();assert.equal(E.serialize(game),sourceCase.opening.position);
  }
  assert(game);assert.equal(E.serialize(game),sourceCase.opening.position);
  for(let i=0;i<sourceCase.action;i++){
    const event=sample.trace[i];assert(event&&event.player===game.turn,sourceCase.id+' trace player '+i);const result=event.move===null?E.pass(game):E.play(game,event.move);assert(result.ok,sourceCase.id+' trace legality '+i);game=result.game;
  }
  assert.equal(E.serialize(game),sourceCase.snapshot,sourceCase.id+' complete snapshot');assert.deepEqual(E.restore(sourceCase.snapshot),game);return game;
}
function expectedRegion(game,record){
  const points=[];for(let i=0;i<game.board.length;i++)if(!game.board[i]){
    const distance=Math.min(...record.goal.targets.map(target=>Math.abs(Math.floor(i/game.size)-Math.floor(target/game.size))+Math.abs(i%game.size-target%game.size)));if(distance<=5)points.push({i,distance});
  }
  points.sort((a,b)=>a.distance-b.distance||a.i-b.i);const region=points.slice(0,40).map(x=>x.i);for(const root of record.declaredRootMoves)if(!region.includes(root))region.push(root);return region;
}
function auditImmediate(game,record,alternative){
  const before=E.serialize(game),played=E.play(game,alternative.move);assert(played.ok);assert.deepEqual(played.captured,alternative.captured);assert.equal(played.captured.length,alternative.captureCount);
  assert(record.goal.targets.every(i=>played.game.board[i]===game.board[i]),record.id+' immediate alternative must be separate');
  let maxOpponentCapture=0,targetCanRemain=false,replyCount=0;const maxOpponentCaptureMoves=[];
  for(const move of E.legalMoves(played.game).concat(null)){
    const reply=move===null?E.pass(played.game):E.play(played.game,move);assert(reply.ok);replyCount++;
    if(reply.captured.length>maxOpponentCapture){maxOpponentCapture=reply.captured.length;maxOpponentCaptureMoves.length=0;}
    if(reply.captured.length===maxOpponentCapture)maxOpponentCaptureMoves.push(move);
    if(record.goal.targets.every(i=>reply.game.board[i]===played.game.board[i]))targetCanRemain=true;
  }
  assert(targetCanRemain);assert.equal(targetCanRemain,alternative.targetCanRemain);assert.equal(replyCount,alternative.replyCount);assert.equal(maxOpponentCapture,alternative.maxOpponentCapture);assert.deepEqual(maxOpponentCaptureMoves,alternative.maxOpponentCaptureMoves);
  assert.equal(alternative.captureCount-maxOpponentCapture,alternative.worstNetAfterOneReply);assert.equal(E.serialize(game),before,record.id+' immediate audit mutated input');
}
function auditBranch(game,record,branch){
  let position=game,last=null;const initial={...game.captures},attacker=game.turn,defender=3-attacker;
  for(let i=0;i<branch.moves.length;i++){
    last=E.play(position,branch.moves[i]);assert(last.ok,branch.id+' legal move');if(i<branch.moves.length-1)assert.deepEqual(last.captured,[],branch.id+' no intermediate capture');position=last.game;
  }
  assert(last&&last.game.history.at(-1).player===defender);assert.deepEqual(last.captured,branch.captured);
  assert.equal(position.captures[attacker]-initial[attacker],branch.attackerCaptureDelta);assert.equal(position.captures[defender]-initial[defender],branch.defenderCaptureDelta);
  assert(record.goal.targets.every(i=>position.board[i]===game.board[i]));assert(branch.targetIntact);
  if(branch.kind==='independent-chain-capture')assert(branch.captured.every(i=>!record.goal.targets.includes(i)&&i!==branch.proofRoot));
  if(branch.kind==='root-stone-recapture')assert.deepEqual(branch.captured,[branch.proofRoot]);
  const root=record.oracle.roots.find(x=>x.move===branch.proofRoot),result=root.depths.find(x=>x.plies===root.shortestDepth);assert(result);assert.equal(branch.proofWorstNet,result.worstNet);assert.equal(branch.proofMaxDefenderCaptures,result.maxDefenderCaptures);
}
const positiveSources=new Set();
for(const item of D.cases){
  const record=item.record,want=expected.find(x=>x.id===item.id),sourceCase=source.cases.find(x=>x.id===record.sourceId);assert(want&&sourceCase);assert.equal(record.partition,'dev');assert.equal(item.partition,'dev');
  assert.deepEqual(record.provenance.report,sourceCase.report);assert.equal(record.provenance.game,sourceCase.game);assert.equal(record.provenance.action,sourceCase.action);assert.equal(record.provenance.opening,sourceCase.opening.id);
  const sourceGame=replaySource(sourceCase),game=item.createGame(),before=E.serialize(game);assert.deepEqual(game,sourceGame,item.id+' dataset replays complete source');assert.deepEqual(D.replay(record),sourceGame);assert.deepEqual(E.restore(before),game);
  const group=E.groupAt(game.board,record.goal.targets[0],game.size);assert.deepEqual(record.goal.targets,want.targets);assert.equal(group.stones.length,want.targets.length);assert(want.targets.every(i=>group.stones.includes(i)&&game.board[i]!==game.turn));assert.equal(group.liberties.length,2);assert.equal(record.goal.color,game.turn);assert.equal(record.goal.minNetGain,want.targets.length);assert.equal(record.goal.mode,'all');
  assert.deepEqual(record.attackRegion,expectedRegion(game,record));assert.equal(new Set(record.attackRegion).size,record.attackRegion.length);assert(record.declaredRootMoves.every(i=>record.attackRegion.includes(i)));assert.equal(record.maxPlies,9);
  const spec={...record.goal,region:record.attackRegion,rootMoves:record.declaredRootMoves},specBefore=JSON.stringify(spec),answer=O.answer(game,spec);assert.deepEqual(answer,record.oracle,item.id+' independent 3/5/7/9 depths, nodes, ko and material');assert.equal(JSON.stringify(spec),specBefore);assert.equal(E.serialize(game),before,item.id+' oracle input invariance');
  assert.equal(answer.version,O.VERSION);assert.deepEqual(answer.depths,[3,5,7,9]);assert.equal(answer.nodeLimit,null);assert.equal(answer.truncated,false);assert(answer.nodes>0);assert(answer.koEdges>=0);assert.deepEqual(answer.rejectedMoves,want.rejected);assert.deepEqual(record.rejectedMoves,want.rejected);assert.deepEqual(record.unknownMoves,[]);
  assert.deepEqual(record.rootMoves,record.declaredRootMoves.filter(move=>!answer.illegalMoves.includes(move)),item.id+' illegal roots stay out of runtime roots');assert.deepEqual(record.illegalRoots,Object.entries(want.illegal).map(([move,code])=>({move:Number(move),code})));
  assert.deepEqual(Object.fromEntries(answer.roots.filter(x=>x.shortestDepth!==null).map(x=>[x.move,x.shortestDepth])),want.depths);assert.deepEqual(answer.acceptedMoves.slice().sort((a,b)=>a-b),Object.keys(want.depths).map(Number).sort((a,b)=>a-b));
  for(const root of answer.roots){
    assert.deepEqual(root.depths.map(x=>x.plies),[3,5,7,9]);const first=root.depths.find(x=>x.status==='win');assert.equal(root.shortestDepth,first?.plies??null);assert(root.depths.every(x=>x.exhaustive&&Number.isInteger(x.nodes)&&x.nodes>=0&&Number.isInteger(x.koEdges)&&x.koEdges>=0));
    for(const depth of root.depths)if(depth.status==='win'){assert(depth.winningLeaves>0);assert(depth.worstNet>=record.goal.minNetGain);assert(depth.maxDefenderCaptures>=0);}else{assert.equal(depth.winningLeaves,0);assert.equal(depth.worstNet,null);assert.equal(depth.maxDefenderCaptures,null);}
    if(first){assert(root.depths.filter(x=>x.plies<first.plies).every(x=>x.status!=='win'));assert.equal(first.worstNet,want.targets.length,item.id+' actual net at shortest proof');}
    if(want.illegal[root.move]){assert.equal(root.status,'illegal');assert.equal(root.illegalCode,want.illegal[root.move]);assert(root.depths.every(x=>x.status==='illegal'&&x.nodes===0));}
  }
  const accepted=answer.roots.filter(x=>x.shortestDepth!==null),proofPlies=Math.max(...accepted.map(x=>x.shortestDepth));assert.equal(record.proofPlies,proofPlies);assert.equal(item.proofPlies,want.proofPlies);assert.equal(record.proofPlies,want.proofPlies);
  assert.equal(record.immediateAlternatives.length,Object.keys(want.immediate).length);for(const alternative of record.immediateAlternatives){assert.deepEqual(alternative.captured,want.immediate[alternative.move]);auditImmediate(game,record,alternative);}
  const immediateNet=record.immediateAlternatives.length?Math.max(...record.immediateAlternatives.map(x=>x.worstNetAfterOneReply)):0,longNet=Math.min(...accepted.map(x=>x.depths.find(d=>d.plies===x.shortestDepth).worstNet));
  assert.equal(record.comparison.longGuaranteedNet,longNet);assert.equal(record.comparison.immediateGuaranteedNet,immediateNet);assert.equal(longNet,want.longNet);assert.equal(immediateNet,want.immediateNet);assert.notEqual(longNet,immediateNet);
  const longBetter=longNet>immediateNet,preferred=longBetter?answer.acceptedMoves:record.immediateAlternatives.filter(x=>x.worstNetAfterOneReply===immediateNet).map(x=>x.move);assert.deepEqual(record.preferredMoves,preferred);assert.deepEqual(preferred,want.preferred);assert.equal(item.proofRequired,longBetter);assert.equal(item.proofRequired,record.preferredReason.startsWith('long-proof'));
  assert(item.accept(game,{move:want.preferred[0]}));assert(!item.accept(game,{move:null}));const rejected=E.legalMoves(game).find(move=>!want.preferred.includes(move));assert(rejected!==undefined&&!item.accept(game,{move:rejected}));
  assert.equal(record.externalBranches.length,Object.keys(want.branches).length);for(const branch of record.externalBranches){assert.deepEqual(branch.captured,want.branches[branch.id]);auditBranch(game,record,branch);}
  if(longBetter)positiveSources.add(sourceCase.report.file+':'+sourceCase.game);assert.equal(E.serialize(game),before,item.id+' all audits preserve input');
}
assert.equal(positiveSources.size,6,'six positive cases come from six distinct real games');
const negative=D.cases.find(x=>x.id==='dev-real-immediate-four-control');assert(!negative.proofRequired);assert.deepEqual(negative.record.preferredMoves,[76]);assert.deepEqual(negative.record.acceptedMoves,[43,52]);assert(negative.record.oracle.roots.every(x=>x.shortestDepth===7));assert.equal(negative.record.comparison.longGuaranteedNet,2);assert.equal(negative.record.comparison.immediateGuaranteedNet,4);assert.equal(negative.record.immediateAlternatives[0].worstNetAfterOneReply,4);
for(const [file,digest]of inputHashes)assert.equal(hash(fs.readFileSync(file)),digest,'input changed during audit: '+file);
console.log('Go material real v2: 7 DEV-only real replays, all hashes, two-liberty targets, exact 3/5/7/9 depths, actual net captures, full-defense immediate/external controls, preferences and input invariance passed. No AI, runtime solver, qualification or HOLDOUT called.');
