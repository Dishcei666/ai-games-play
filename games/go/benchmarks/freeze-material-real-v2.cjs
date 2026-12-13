'use strict';
// One-shot real-history DEV freeze. Reports supply moves only, never answers.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../engine.js'),O=require('./material-atari-oracle-v2.cjs'),suite=require('./suite.cjs');
const dir=__dirname,ROOT=path.resolve(dir,'../../..'),BASELINE='e81fa35';
const names={source:'material-real-v2-source.json',data:'material-real-v2.json',manifest:'material-real-v2.manifest.json',loader:'material-real-v2.cjs'};
const files=Object.fromEntries(Object.entries(names).map(([key,name])=>[key,path.join(dir,name)]));
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const specs=[
  {id:'dev-real-two-five-vs-one',report:'go-stable-v6-qualification-pairs-80-20261107.json',game:4,action:20,targets:[28,29],roots:[37,27],immediate:[{move:22,captured:[21]}],expected:{depths:{37:5,27:5},rejected:[],illegal:{}},branches:[]},
  {id:'dev-real-two-seven-vs-one',report:'go-global-component-stable-pairs-80-20261107.json',game:4,action:34,targets:[58,67],roots:[66,76],immediate:[{move:51,captured:[50]}],expected:{depths:{66:7},rejected:[76],illegal:{}},branches:[]},
  {id:'dev-real-four-five-external',report:'go-global-v5-frozen-v2-pairs-80-20261107.json',game:0,action:81,targets:[66,75,76,74],roots:[57,77],immediate:[],expected:{depths:{57:5},rejected:[],illegal:{77:'suicide'}},branches:[{id:'independent-80',kind:'independent-chain-capture',moves:[57,77,80,71],captured:[80]}]},
  {id:'dev-real-three-five-vs-one',report:'go-global-frozen-pairs-80-20261107.json',game:6,action:46,targets:[34,43,42],roots:[44,35],immediate:[{move:3,captured:[4]},{move:17,captured:[16]}],expected:{depths:{44:5},rejected:[35],illegal:{}},branches:[{id:'root-44-recapture',kind:'root-stone-recapture',moves:[44,35],captured:[44]}]},
  {id:'dev-real-two-five-external',report:'go-global-frozen-pairs-80-20261107.json',game:0,action:71,targets:[63,72],roots:[73,54],immediate:[],expected:{depths:{73:5},rejected:[54],illegal:{}},branches:[{id:'independent-36',kind:'independent-chain-capture',moves:[73,54,36,45],captured:[36]}]},
  {id:'dev-real-eight-five-vs-one',report:'go-global-frozen-pairs-80-20261107.json',game:3,action:57,targets:[35,44,53,52,51,50,49,62],roots:[42,71],immediate:[{move:8,captured:[17]},{move:75,captured:[66]},{move:77,captured:[68]}],expected:{depths:{42:5},rejected:[71],illegal:{}},branches:[]},
  {id:'dev-real-immediate-four-control',report:'go-goals-pairs-80-20261107.json',game:0,action:37,targets:[42,51],roots:[43,52],immediate:[{move:76,captured:[77,68,59,58]}],expected:{depths:{43:7,52:7},rejected:[],illegal:{}},branches:[]}
];
function compact(game){
  const moves=game.history.map(event=>event.type==='play'?event.index:event.type==='pass'?null:(()=>{throw Error('Unexpected non-play history in material source');})());
  return{initial:{size:game.size,board:game.initial.board.slice(),turn:game.initial.turn,komi:game.komi},moves};
}
function applyTrace(game,event,id,index){
  if(!event||event.player!==game.turn)throw Error(id+' trace player mismatch at '+index);
  const result=event.move===null?E.pass(game):E.play(game,event.move);if(!result.ok)throw Error(id+' illegal trace at '+index+': '+result.code);return result.game;
}
function prepare(spec,createdAt){
  const reportFile=path.join(ROOT,'docs',spec.report),reportRaw=fs.readFileSync(reportFile),report=JSON.parse(reportRaw),sample=report.samples?.[spec.game];
  if(!sample||!Array.isArray(sample.trace)||!Number.isInteger(spec.action)||spec.action<0||spec.action>sample.trace.length)throw Error(spec.id+' invalid source game/action');
  let opening;
  if(sample.startPosition!==undefined){if(typeof sample.startPosition!=='string')throw Error(spec.id+' startPosition must be a JSON string');opening=E.restore(sample.startPosition);}
  else{const found=suite.openings.find(x=>x.id===sample.opening);if(!found)throw Error(spec.id+' missing suite opening '+sample.opening);opening=found.createGame();}
  if(!opening)throw Error(spec.id+' cannot restore opening');
  let game=opening;for(let i=0;i<spec.action;i++)game=applyTrace(game,sample.trace[i],spec.id,i);
  if(game.phase!=='playing')throw Error(spec.id+' source is not playing');
  const source={id:spec.id,partition:'dev',report:{file:'docs/'+spec.report,sha256:hash(reportRaw)},game:spec.game,action:spec.action,opening:{id:sample.opening,kind:sample.startPosition===undefined?'suite.openings':'report.startPosition',position:sample.startPosition===undefined?E.serialize(opening):sample.startPosition},snapshot:E.serialize(game)};
  return{spec,game,source,reportSource:{file:'docs/'+spec.report,sha256:hash(reportRaw)},createdAt};
}
function buildRegion(game,targets,roots){
  const points=[];
  for(let i=0;i<game.board.length;i++)if(!game.board[i]){
    const distance=Math.min(...targets.map(target=>Math.abs(Math.floor(i/game.size)-Math.floor(target/game.size))+Math.abs(i%game.size-target%game.size)));
    if(distance<=5)points.push({i,distance});
  }
  points.sort((a,b)=>a.distance-b.distance||a.i-b.i);const region=points.slice(0,40).map(x=>x.i);
  for(const root of roots)if(!region.includes(root))region.push(root);
  return region;
}
function inspectImmediate(game,move,targets){
  const played=E.play(game,move);if(!played.ok||!played.captured.length)throw Error('Immediate alternative is not a legal capture: '+move);
  if(targets.some(i=>played.game.board[i]!==game.board[i]))throw Error('Immediate alternative overlaps the long target');
  let maxOpponentCapture=0,targetCanRemain=false,replyCount=0;const maxOpponentCaptureMoves=[],legalReplies=E.legalMoves(played.game).concat(null);
  for(const replyMove of legalReplies){
    const reply=replyMove===null?E.pass(played.game):E.play(played.game,replyMove);if(!reply.ok)throw Error('Legal immediate reply failed');replyCount++;
    if(reply.captured.length>maxOpponentCapture){maxOpponentCapture=reply.captured.length;maxOpponentCaptureMoves.length=0;}
    if(reply.captured.length===maxOpponentCapture)maxOpponentCaptureMoves.push(replyMove);
    if(targets.every(i=>reply.game.board[i]===played.game.board[i]))targetCanRemain=true;
  }
  if(!targetCanRemain)throw Error('Immediate alternative has no target-preserving reply');
  return{move,captured:played.captured.slice(),captureCount:played.captured.length,replyCount,maxOpponentCapture,maxOpponentCaptureMoves,worstNetAfterOneReply:played.captured.length-maxOpponentCapture,targetCanRemain,scope:'immediate-capture-then-all-legal-one-ply-replies-and-pass'};
}
function inspectBranch(game,branch,targets,rootResult){
  let position=game,last=null;const initialCaptures={...game.captures},attacker=game.turn,defender=3-attacker;
  for(let i=0;i<branch.moves.length;i++){
    last=E.play(position,branch.moves[i]);if(!last.ok)throw Error(branch.id+' illegal branch move '+branch.moves[i]);
    if(i<branch.moves.length-1&&last.captured.length)throw Error(branch.id+' has an undeclared intermediate capture');position=last.game;
  }
  if(!last||JSON.stringify(last.captured)!==JSON.stringify(branch.captured))throw Error(branch.id+' captured stones differ from declaration');
  if(last.game.history.at(-1).player!==defender)throw Error(branch.id+' final capture is not by the defender');
  const targetIntact=targets.every(i=>position.board[i]===game.board[i]);if(!targetIntact)throw Error(branch.id+' changed the long target');
  if(branch.kind==='independent-chain-capture'&&branch.captured.some(i=>targets.includes(i)||i===rootResult.move))throw Error(branch.id+' is not independent');
  if(branch.kind==='root-stone-recapture'&&(branch.captured.length!==1||branch.captured[0]!==rootResult.move))throw Error(branch.id+' is not the root stone');
  const shortest=rootResult.depths.find(x=>x.plies===rootResult.shortestDepth);
  return{id:branch.id,kind:branch.kind,moves:branch.moves.slice(),captured:last.captured.slice(),attackerCaptureDelta:position.captures[attacker]-initialCaptures[attacker],defenderCaptureDelta:position.captures[defender]-initialCaptures[defender],targetIntact,proofRoot:rootResult.move,proofWorstNet:shortest.worstNet,proofMaxDefenderCaptures:shortest.maxDefenderCaptures};
}
function expectedAnswer(spec,answer){
  const expectedRoots=Object.keys(spec.expected.depths).map(Number).sort((a,b)=>a-b);
  if(JSON.stringify(answer.acceptedMoves.slice().sort((a,b)=>a-b))!==JSON.stringify(expectedRoots)||JSON.stringify(answer.rejectedMoves)!==JSON.stringify(spec.expected.rejected))throw Error(spec.id+' oracle roots differ from the frozen plan');
  if(JSON.stringify(answer.illegalMoves.slice().sort((a,b)=>a-b))!==JSON.stringify(Object.keys(spec.expected.illegal).map(Number).sort((a,b)=>a-b)))throw Error(spec.id+' illegal roots differ');
  for(const root of answer.roots){
    const expectedDepth=spec.expected.depths[root.move]??null;if(root.shortestDepth!==expectedDepth)throw Error(spec.id+' shortest depth mismatch at '+root.move);
    if(spec.expected.illegal[root.move]&&root.illegalCode!==spec.expected.illegal[root.move])throw Error(spec.id+' illegal code mismatch');
    if(expectedDepth!==null){const result=root.depths.find(x=>x.plies===expectedDepth);if(result.worstNet!==spec.targets.length)throw Error(spec.id+' actual net mismatch');}
  }
}
function create(){
  for(const file of Object.values(files))if(fs.existsSync(file))throw Error('Frozen material real v2 output exists; never overwrite: '+file);
  const createdAt=new Date().toISOString(),prepared=specs.map(spec=>prepare(spec,createdAt));
  const source={format:1,id:'go-material-real-v2-source-20261111',createdAt,baseline:BASELINE,partition:'DEV-only',policy:'Historical reports provide openings and trace prefixes only. Targets and roots are declared independently; all answers are recomputed by the rules-only continuous-atari oracle. No AI result, candidate, evaluation or runtime solver is used.',reports:prepared.filter((x,i)=>prepared.findIndex(y=>y.source.report.file===x.source.report.file)===i).map(x=>x.source.report),cases:prepared.map(x=>x.source)};
  const cases=[];
  for(const {spec,game,source:sourceCase}of prepared){
    const before=E.serialize(game),group=E.groupAt(game.board,spec.targets[0],game.size);
    if(group.stones.length!==spec.targets.length||spec.targets.some(i=>!group.stones.includes(i))||group.liberties.length!==2||group.stones.some(i=>game.board[i]===game.turn))throw Error(spec.id+' target is not one opposing two-liberty chain');
    const goal={type:'capture',mode:'all',targets:spec.targets.slice(),minNetGain:spec.targets.length,color:game.turn},attackRegion=buildRegion(game,spec.targets,spec.roots);
    const answer=O.answer(game,{...goal,region:attackRegion,rootMoves:spec.roots});expectedAnswer(spec,answer);
    if(answer.truncated||answer.nodeLimit!==null||answer.unknownMoves.length)throw Error(spec.id+' truncated or ko-dependent answer');
    if(E.serialize(game)!==before)throw Error(spec.id+' oracle mutated its input');
    const immediateAlternatives=spec.immediate.map(x=>{const actual=inspectImmediate(game,x.move,spec.targets);if(JSON.stringify(actual.captured)!==JSON.stringify(x.captured))throw Error(spec.id+' immediate capture mismatch');return actual;});
    const immediateGuaranteedNet=immediateAlternatives.length?Math.max(...immediateAlternatives.map(x=>x.worstNetAfterOneReply)):0;
    const acceptedRoots=answer.roots.filter(x=>x.shortestDepth!==null),longGuaranteedNet=Math.min(...acceptedRoots.map(x=>x.depths.find(d=>d.plies===x.shortestDepth).worstNet));
    const longBetter=longGuaranteedNet>immediateGuaranteedNet,immediateBetter=immediateGuaranteedNet>longGuaranteedNet;if(!longBetter&&!immediateBetter)throw Error(spec.id+' preference is not strict');
    const preferredMoves=longBetter?answer.acceptedMoves.slice():immediateAlternatives.filter(x=>x.worstNetAfterOneReply===immediateGuaranteedNet).map(x=>x.move);
    const preferredReason=longBetter?'long-proof-actual-net-exceeds-immediate-guarantee':'immediate-guarantee-exceeds-long-proof-actual-net',proofPlies=Math.max(...acceptedRoots.map(x=>x.shortestDepth));
    const externalBranches=spec.branches.map(branch=>inspectBranch(game,branch,spec.targets,answer.roots.find(x=>x.move===branch.moves[0])));
    const rootMoves=answer.roots.filter(x=>x.status!=='illegal').map(x=>x.move),illegalRoots=answer.roots.filter(x=>x.status==='illegal').map(x=>({move:x.move,code:x.illegalCode}));
    cases.push({id:spec.id,partition:'dev',category:'real-midgame-material-preference',control:longBetter?'positive-long-proof':'negative-immediate-control',...compact(game),sourceId:sourceCase.id,provenance:{report:sourceCase.report,game:spec.game,action:spec.action,opening:sourceCase.opening.id,openingKind:sourceCase.opening.kind},goal,attackRegion,attackRegionRule:'initial-empty-points; minimum-target-Manhattan-distance<=5; distance/index order; first 40; declared roots always appended',defenseScope:'full-board-and-pass',declaredRootMoves:spec.roots.slice(),rootMoves,illegalRoots,maxPlies:9,proofPlies,acceptedMoves:answer.acceptedMoves,rejectedMoves:answer.rejectedMoves,unknownMoves:answer.unknownMoves,preferredMoves,preferredReason,immediateAlternatives,externalBranches,oracle:answer,comparison:{scope:'declared-long-proof-versus-declared-immediate-captures',longGuaranteedNet,immediateGuaranteedNet},notes:'Real report history is only a replay source. The independent oracle supplies depths and material answers. This bounded comparison is not territory evaluation, global WDL, or proof that unlisted moves are inferior.'});
    console.log(spec.id,JSON.stringify({preferredMoves,proofPlies,longGuaranteedNet,immediateGuaranteedNet,nodes:answer.nodes,koEdges:answer.koEdges}));
  }
  if(cases.length!==7||cases.filter(x=>x.control==='positive-long-proof').length!==6||new Set(cases.filter(x=>x.control==='positive-long-proof').map(x=>x.provenance.report.file+':'+x.provenance.game)).size!==6)throw Error('Expected six independent positive real games and one negative control');
  const negative=cases.find(x=>x.id==='dev-real-immediate-four-control');if(JSON.stringify(negative.preferredMoves)!=='[76]'||negative.proofPlies!==7||negative.comparison.longGuaranteedNet!==2||negative.comparison.immediateGuaranteedNet!==4)throw Error('Immediate four control is not independently negative');
  const sourceRaw=JSON.stringify(source,null,2)+'\n',dataset={format:1,id:'go-material-real-v2-dev-20261111',createdAt,baseline:BASELINE,partition:'DEV-only; observed historical positions; holdout:0',source:{file:names.source,sha256:hash(sourceRaw)},policy:'All seven positions were inspected during development and are DEV only. Reports supply replay history, never answers. A separate engine-only oracle computes every 3/5/7/9-ply root result. No AI qualification or HOLDOUT was run to create this dataset.',limitations:['Real self-play history is representative and replayable, not professional review or whole-board WDL.','Attack uses current target liberties in the fixed initial-empty region and must capture target stones or leave a target chain in atari; defense enumerates the full board and pass.','Shortest depths are actual first wins at 3/5/7/9 plies; no node/time truncation is treated as a result. Ko boundaries remain explicit.','Immediate value is actual captures minus the maximum captures in any one legal opponent reply or pass, with a target-preserving reply required.','External branches verify actual recaptured stones; they are not substituted for the independent forcing proof.','Preferred moves compare only declared long proofs and immediate alternatives, not territory, influence, ko value or unlisted moves.'],cases};
  const dataRaw=JSON.stringify(dataset,null,2)+'\n';
  const loaderRaw="'use strict';\n// Frozen DEV loader; it never recomputes or changes oracle answers.\nconst fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),E=require('../engine.js'),dir=__dirname;\nconst raw=fs.readFileSync(path.join(dir,'material-real-v2.json')),manifest=require('./material-real-v2.manifest.json');\nif(crypto.createHash('sha256').update(raw).digest('hex')!==manifest.sha256)throw Error('Frozen real material DEV digest mismatch');\nconst data=JSON.parse(raw);\nfunction replay(record){let game=E.createPosition(record.initial);for(const move of record.moves){const result=move===null?E.pass(game):E.play(game,move);if(!result.ok)throw Error('Invalid frozen real material history '+record.id);game=result.game;}return game;}\nconst cases=data.cases.map(record=>{if(![5,7].includes(record.proofPlies))throw Error('Invalid real material proofPlies '+record.id);return Object.freeze({id:record.id,category:record.category,partition:record.partition,record,proofPlies:record.proofPlies,createGame:()=>replay(record),accept:(game,result)=>record.preferredMoves.includes(result.move),proofRequired:record.preferredReason.startsWith('long-proof')});});\nmodule.exports=Object.freeze({cases:Object.freeze(cases),replay,metadata:Object.freeze({...manifest,policy:data.policy,limitations:data.limitations,partition:data.partition,source:data.source})});\n";
  const manifest={format:1,id:dataset.id,dataset:names.data,sha256:hash(dataRaw),source:names.source,sourceSha256:hash(sourceRaw),oracle:O.VERSION,oracleSha256:hash(fs.readFileSync(path.join(dir,'material-atari-oracle-v2.cjs'))),generatorSha256:hash(fs.readFileSync(__filename)),rulesSha256:hash(fs.readFileSync(path.join(dir,'../engine.js'))),loader:names.loader,loaderSha256:hash(loaderRaw),cases:cases.length,dev:cases.length,holdout:0,positive:6,negative:1,proofPlies:[5,7],baseline:BASELINE};
  fs.writeFileSync(files.source,sourceRaw,{flag:'wx'});fs.writeFileSync(files.data,dataRaw,{flag:'wx'});fs.writeFileSync(files.loader,loaderRaw,{flag:'wx'});fs.writeFileSync(files.manifest,JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify(manifest,null,2));
}
if(require.main===module){if(process.argv[2]!=='--freeze')throw Error('Usage: node freeze-material-real-v2.cjs --freeze');create();}
