'use strict';
// Rules + independent exhaustive objective oracle only; no AI modules or results.
// Run once with --freeze. Existing v4 data is never overwritten.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../engine.js'),O=require('./ladder-oracle-v2.cjs'),{ladder,position}=require('./freeze-ladder-v3.cjs');
const dir=__dirname,file=path.join(dir,'ladder-v4.json'),manifestFile=path.join(dir,'ladder-v4.manifest.json'),sourceFile=path.join(dir,'ladder-v4-source.json');
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
function snapshot(game){return{initial:{size:game.size,board:game.initial.board,turn:game.initial.turn,komi:game.komi},moves:game.history.filter(x=>x.type==='play'||x.type==='pass').map(x=>x.type==='pass'?null:x.index)};}
function create(){
  if(fs.existsSync(file)||fs.existsSync(manifestFile))throw Error('Frozen ladder v4 already exists; never overwrite it');
  const sourceRaw=fs.readFileSync(sourceFile),source=JSON.parse(sourceRaw),cases=[];
  function add(id,partition,category,game,goal,region,rootMoves,maxPlies,notes,provenance={kind:'authored-legal-position'}){
    const spec={...goal,color:game.turn},oracle=O.answer(game,{...spec,region,rootMoves,maxPlies});
    if(oracle.roots.some(x=>x.status==='illegal'))throw Error(id+' contains an illegal declared root');
    const rejected=oracle.roots.filter(x=>x.status!=='win'&&x.status!=='illegal'&&x.status!=='ko').map(x=>x.move);
    cases.push({id,partition,category,...snapshot(game),goal:spec,attackRegion:region.slice().sort((a,b)=>a-b),defenseScope:'full-board-and-pass',rootMoves:rootMoves.slice(),maxPlies,expectedStatus:oracle.acceptedMoves.length?'win':oracle.roots.some(x=>x.status==='ko')?'unknown':'refuted',acceptedMoves:oracle.acceptedMoves,rejectedMoves:rejected,oracle:{version:O.VERSION,nodes:oracle.nodes,koEdges:oracle.koEdges,roots:oracle.roots},provenance,notes});
    console.log(id,JSON.stringify(cases.at(-1).oracle));
  }
  function replayBranch(branchId,plies){
    const branch=source.branches.find(x=>x.id===branchId);if(!branch||plies<0||plies>branch.moves.length)throw Error('Invalid real source slice '+branchId+' '+plies);
    let game=E.createPosition(source.initial);for(const move of branch.moves.slice(0,plies)){const next=move===null?E.pass(game):E.play(game,move);if(!next.ok)throw Error('Illegal frozen v4 source history');game=next.game;}return{game,branch};
  }
  function addReal(id,partition,branchId,plies,targets,maxPlies){
    const{game,branch}=replayBranch(branchId,plies),group=E.groupAt(game.board,targets[0],game.size);
    if(group.stones.length!==targets.length||targets.some(i=>!group.stones.includes(i))||game.board[targets[0]]===game.turn||group.liberties.length!==2)throw Error('Unexpected real target '+id);
    const radius=(maxPlies+1)/2,points=[];
    // Only actual target liberties are declared attacking roots. A distant quiet
    // move can let the opponent force the same later capture, but the runtime
    // certificate quite correctly does not pretend that quiet move is an attack.
    for(let i=0;i<game.board.length;i++)if(!game.board[i]){const d=Math.min(...targets.map(t=>Math.abs(Math.floor(i/game.size)-Math.floor(t/game.size))+Math.abs(i%game.size-t%game.size)));if(d<=radius||group.liberties.includes(i))points.push({i,d});}
    points.sort((a,b)=>Number(group.liberties.includes(b.i))-Number(group.liberties.includes(a.i))||a.d-b.d||a.i-b.i);
    const region=points.slice(0,40).map(x=>x.i);for(const root of group.liberties)if(!region.includes(root))region.push(root);
    add(id,partition,'real-midgame',game,{type:'capture',targets,minNetGain:1},region,group.liberties,maxPlies,'Replayable self-play history from the recorded v3 match and its stable-AI branches. The independent oracle classifies only declared capture roots, not whole-board WDL.',{kind:'observed-match-stable-selfplay-branch',source:source.id,branch:branchId,plies,observedPrefixPlies:branch.observedPrefixPlies});
  }
  function addLadder(id,partition,path,size=9,preference=0){
    const shape=ladder(path,size,preference),wrong=E.legalMoves(shape.game).find(i=>!shape.attacks.includes(i)&&E.neighbors(i,size).every(n=>shape.game.board[n]!==2));
    if(wrong===undefined)throw Error('No quiet control '+id);
    add(id,partition,'ladder',shape.game,{type:'capture',targets:[shape.target],minNetGain:1},shape.region,[shape.attacks[0],wrong],shape.maxPlies,'Structurally new authored ladder control. Only the declared roots and capture goal are classified.');
  }
  addReal('dev-real-short-five','dev','observed-capture',26,[50],5);
  addReal('dev-real-chain-five','dev','observed-capture',48,[16,17,26],5);
  addReal('dev-real-compensation-five','dev','observed-capture',40,[13,14,23,32,31],5);
  addLadder('dev-new-nine','dev',[[4,1],[4,2],[5,2],[5,3],[6,3]],9,1);

  addReal('holdout-real-seven','holdout','observed-capture',62,[17],7);
  addReal('holdout-alternate-seven','holdout','alternate-liberty',48,[71],7);
  addReal('holdout-alternate-five','holdout','alternate-liberty',58,[27,28],5);
  const compensated=ladder([[2,6],[3,6],[3,5],[4,5]],9,1),black=compensated.black.concat([0,1]),white=[compensated.target,2,9];
  add('holdout-global-material-compensation','holdout','global-material-compensation',position(9,black,white),{type:'capture',targets:[compensated.target],minNetGain:1},compensated.region,compensated.attacks.slice(0,1),compensated.maxPlies,'The attacker can locally chase one stone, but the defender can immediately capture the separate two-stone black chain at 0 and 1. Full-board net captures must defeat the declared root; this is material compensation, not territorial WDL.');

  const openings=[
    {id:'real-two-liberty',...snapshot(replayBranch('observed-capture',26).game),source:'observed-capture@26'},
    {id:'real-compensation',...snapshot(replayBranch('observed-capture',40).game),source:'observed-capture@40'},
    {id:'real-alternate-fight',...snapshot(replayBranch('alternate-liberty',48).game),source:'alternate-liberty@48'},
    {id:'authored-long-ladder',...snapshot(ladder([[6,5],[6,4],[5,4],[5,3],[4,3]],9,1).game),source:'freeze-ladder-v4-authord-long-ladder'}
  ];
  const ids=new Set(cases.map(x=>x.id));if(ids.size!==cases.length||cases.length!==8||cases.filter(x=>x.partition==='dev').length!==4||cases.filter(x=>x.partition==='holdout').length!==4)throw Error('Invalid independent partitions');
  if(cases.filter(x=>x.category==='real-midgame').length!==6||!cases.some(x=>x.maxPlies===9)||!cases.some(x=>x.category==='global-material-compensation'&&x.expectedStatus==='refuted'))throw Error('Missing real, nine-ply or compensation coverage');
  const dataset={format:1,id:'go-ladder-v4-20261111',createdAt:new Date().toISOString(),baseline:'cc5ce6e',parentDataset:'go-ladder-v3-20261111',source:{file:'ladder-v4-source.json',sha256:hash(sourceRaw)},policy:'Frozen before tactical leaf-extension implementation or AI evaluation. v2 and v3 HOLDOUT have been observed and are not reused as unseen sets. Six cases have genuine replay histories from an observed match and stable-AI branches. Two authored controls add a new nine-ply ladder and full-board material compensation. No AI result supplies an oracle answer.',limitations:['Attack is restricted to the declared region; defense and pass are full-board.','Accepted roots are classified only among declared rootMoves, not all-board optimal play or global WDL.','Real self-play history makes positions representative and replayable, not professionally reviewed or globally solved.','Material compensation counts actual net captures, not territory, ko threats, geta, or beyond-nine-ply ladders.','Pair openings guarantee tactical positions, not finished games or statistically sufficient strength evidence.'],cases,openings};
  const data=JSON.stringify(dataset,null,2)+'\n',manifest={format:1,id:dataset.id,dataset:'ladder-v4.json',sha256:hash(data),oracle:O.VERSION,oracleSha256:hash(fs.readFileSync(path.join(dir,'ladder-oracle-v2.cjs'))),generatorSha256:hash(fs.readFileSync(__filename)),parentGeneratorSha256:hash(fs.readFileSync(path.join(dir,'freeze-ladder-v3.cjs'))),sourceSha256:hash(sourceRaw),rulesSha256:hash(fs.readFileSync(path.join(dir,'../engine.js'))),cases:cases.length,dev:cases.filter(x=>x.partition==='dev').length,holdout:cases.filter(x=>x.partition==='holdout').length,realMidgame:cases.filter(x=>x.category==='real-midgame').length,openings:openings.length};
  fs.writeFileSync(file,data,{flag:'wx'});fs.writeFileSync(manifestFile,JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(manifest,null,2));
}
if(require.main===module){if(process.argv[2]!=='--freeze')throw Error('Usage: node freeze-ladder-v4.cjs --freeze');create();}
