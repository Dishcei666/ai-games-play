'use strict';
// Rules + independent exhaustive objective oracle only; no AI modules or results.
// Run once with --freeze. Existing data is never overwritten.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../engine.js'),O=require('./ladder-oracle-v2.cjs');
const dir=__dirname,file=path.join(dir,'ladder-v2.json'),manifestFile=path.join(dir,'ladder-v2.manifest.json');
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const point=([r,c])=>r*9+c;
function position(black,white,turn=1){const board=Array(81).fill(0);for(const i of black)board[i]=1;for(const i of white)board[i]=2;return E.createPosition({size:9,board,turn});}
function ladder(path,preference=0){
  const occupied=new Set(path.map(point)),sides=path.map(p=>E.neighbors(point(p),9).filter(x=>!occupied.has(x)));
  function build(attacks){
    const black=new Set();
    for(let i=0;i<path.length;i++)for(const next of E.neighbors(point(path[i]),9))if(!occupied.has(next)&&!attacks.includes(next))black.add(next);
    let game;try{game=position([...black],[point(path[0])]);}catch(_){return null;}let replay=game;
    for(let i=0;i<attacks.length;i++){
      const attack=E.play(replay,attacks[i]);if(!attack.ok)return null;
      if(i===path.length-1){if(!attack.captured.includes(point(path[0])))return null;}
      else{
        const liberties=E.groupAt(attack.game.board,point(path[0]),9).liberties;
        if(liberties.length!==1||liberties[0]!==point(path[i+1]))return null;
        const escape=E.play(attack.game,point(path[i+1]));if(!escape.ok)return null;replay=escape.game;
      }
    }
    return{game,black:[...black],attacks,region:[...new Set(attacks.concat(path.slice(1).map(point)))].sort((a,b)=>a-b),target:point(path[0]),maxPlies:path.length*2-1};
  }
  function enumerate(index,attacks){
    if(index===path.length)return build(attacks);
    const choices=sides[index].filter(i=>!attacks.includes(i));
    for(let offset=0;offset<choices.length;offset++){
      const answer=enumerate(index+1,attacks.concat(choices[(index+preference+offset)%choices.length]));if(answer)return answer;
    }
    return null;
  }
  const answer=enumerate(0,[]);if(!answer)throw Error('No legal forced ladder '+JSON.stringify(path));return answer;
}
function snapshot(game){return{initial:{size:game.size,board:game.initial.board,turn:game.initial.turn,komi:game.komi},moves:game.history.filter(x=>x.type==='play'||x.type==='pass').map(x=>x.type==='pass'?null:x.index)};}
function create(){
  if(fs.existsSync(file)||fs.existsSync(manifestFile))throw Error('Frozen ladder v2 already exists; never overwrite it');
  const cases=[];
  function add(id,partition,category,game,goal,region,rootMoves,maxPlies,notes){
    const spec={...goal,color:game.turn},oracle=O.answer(game,{...spec,region,rootMoves,maxPlies});
    if(oracle.roots.some(x=>x.status==='illegal')&&category!=='ko-history')throw Error(id+' contains an illegal declared root');
    const rejected=oracle.roots.filter(x=>x.status!=='win'&&x.status!=='illegal'&&x.status!=='ko').map(x=>x.move);
    cases.push({id,partition,category,...snapshot(game),goal:spec,attackRegion:region.slice().sort((a,b)=>a-b),defenseScope:'full-board-and-pass',rootMoves:rootMoves.slice(),maxPlies,expectedStatus:oracle.acceptedMoves.length?'win':oracle.roots.some(x=>x.status==='ko')?'unknown':'refuted',acceptedMoves:oracle.acceptedMoves,rejectedMoves:rejected,oracle:{version:O.VERSION,nodes:oracle.nodes,koEdges:oracle.koEdges,roots:oracle.roots},notes});
    console.log(id,JSON.stringify(cases.at(-1).oracle));
  }
  function addLadder(id,partition,path,preference=0){
    const shape=ladder(path,preference),wrong=E.legalMoves(shape.game).find(i=>!shape.attacks.includes(i)&&E.neighbors(i,9).every(n=>shape.game.board[n]!==2));
    if(wrong===undefined)throw Error('No quiet control root');
    add(id,partition,'ladder',shape.game,{type:'capture',targets:[shape.target],minNetGain:1},shape.region,[shape.attacks[0],wrong],shape.maxPlies,'Synthetic legal position. Only the declared roots are classified; this is not whole-board WDL.');
  }
  addLadder('dev-open-five','dev',[[4,1],[4,2],[4,3]]);
  addLadder('dev-zigzag-seven','dev',[[3,1],[3,2],[4,2],[4,3]],1);
  addLadder('dev-edge-five','dev',[[0,4],[1,4],[2,4]]);
  const blocked=ladder([[2,1],[2,2],[3,2],[3,3]]),escape=E.neighbors(point([3,3]),9).find(i=>blocked.black.includes(i)&&!E.neighbors(i,9).some(n=>n===point([3,2])));
  if(escape===undefined)throw Error('No boundary control');
  const blockedGame=position(blocked.black.filter(i=>i!==escape),[blocked.target]);
  add('dev-boundary-refuted','dev','boundary',blockedGame,{type:'capture',targets:[blocked.target],minNetGain:1},blocked.region,blocked.attacks.slice(0,1),blocked.maxPlies,'An opened final liberty defeats the declared seven-ply capture horizon, not a proof of permanent life.');
  const dual=position([21,29,23,33],[30,32]);
  add('dev-double-atari-control','dev','double-atari',dual,{type:'capture',targets:[30,32],mode:'any',minNetGain:1},[31,39,41],[31,80],3,'Short double-atari control must not be mislabeled as a long ladder.');
  addLadder('holdout-hook-seven','holdout',[[5,1],[5,2],[4,2],[4,3]]);
  addLadder('holdout-edge-seven','holdout',[[0,2],[1,2],[1,3],[2,3]],1);
  const interrupted=ladder([[5,5],[5,6],[4,6],[4,7]],1);let changed=false;
  for(const stone of interrupted.black){
    if(changed||!E.neighbors(point([4,7]),9).includes(stone))continue;
    let game;try{game=position(interrupted.black.filter(i=>i!==stone),[interrupted.target,stone]);}catch(_){continue;}
    add('holdout-ladder-breaker','holdout','ladder-breaker',game,{type:'capture',targets:[interrupted.target],minNetGain:1},interrupted.region,interrupted.attacks.slice(0,1),interrupted.maxPlies,'A separately placed white stone participates in the defense; accepted only after exhaustive declared-scope refutation.');changed=true;
  }
  if(!changed)throw Error('No independent ladder-breaker position');
  let ko=null,koTarget=null,koRecapture=null,state=18041,game=E.createGame({size:9});
  for(let ply=0;ply<200&&!ko;ply++){
    state=(Math.imul(state,1664525)+1013904223)>>>0;let result=null;
    for(let offset=0;offset<81;offset++){const next=E.play(game,(state+offset)%81);if(next.ok){result=next;break;}}
    if(!result)break;
    if(result.captured.length===1&&E.play(result.game,result.captured[0]).code==='superko'){ko=result.game;koTarget=result.game.lastMove;koRecapture=result.captured[0];}
    else game=result.game;
  }
  if(!ko)throw Error('No genuine replayable ko control');
  add('holdout-ko-history-control','holdout','ko-history',ko,{type:'capture',targets:[koTarget],minNetGain:1},[koRecapture],[koRecapture],1,'Genuine legal replay history prohibits the immediate recapture. Unknown/control, never a forced ladder win.');
  const ids=new Set(cases.map(x=>x.id));if(ids.size!==cases.length||!cases.some(x=>x.partition==='dev')||!cases.some(x=>x.partition==='holdout'))throw Error('Invalid independent partitions');
  const dataset={format:1,id:'go-ladder-v2-20261111',createdAt:new Date().toISOString(),baseline:'cc5ce6e',policy:'Frozen by legal rules and independent exhaustive finite-objective oracle before AI ladder implementation or AI evaluation. Holdout is not used for algorithm tuning. No rotations, mirrors, repeated rounds or color swaps count as new cases.',limitations:['Attack is restricted to the declared region; defense and pass are full-board.','Accepted roots are classified only among declared rootMoves, not all-board optimal play or global WDL.','Refuted means no forced declared capture within maxPlies, not unconditional escape or life.','Synthetic positions and short horizons are not professional ladder coverage. Nine-plus-ply and large open-board ladders remain future work.'],cases};
  const data=JSON.stringify(dataset,null,2)+'\n',manifest={format:1,id:dataset.id,dataset:'ladder-v2.json',sha256:hash(data),oracle:O.VERSION,oracleSha256:hash(fs.readFileSync(path.join(dir,'ladder-oracle-v2.cjs'))),generatorSha256:hash(fs.readFileSync(__filename)),rulesSha256:hash(fs.readFileSync(path.join(dir,'../engine.js'))),cases:cases.length,dev:cases.filter(x=>x.partition==='dev').length,holdout:cases.filter(x=>x.partition==='holdout').length};
  fs.writeFileSync(file,data,{flag:'wx'});fs.writeFileSync(manifestFile,JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(manifest,null,2));
}
if(require.main===module){if(process.argv[2]!=='--freeze')throw Error('Usage: node freeze-ladder-v2.cjs --freeze');create();}
module.exports={ladder,position};
