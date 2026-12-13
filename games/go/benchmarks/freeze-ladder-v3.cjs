'use strict';
// Rules + independent exhaustive objective oracle only; no AI modules or results.
// Run once with --freeze. Existing v3 data is never overwritten.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../engine.js'),O=require('./ladder-oracle-v2.cjs');
const dir=__dirname,file=path.join(dir,'ladder-v3.json'),manifestFile=path.join(dir,'ladder-v3.manifest.json');
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
function position(size,black,white,turn=1){const board=Array(size*size).fill(0);for(const i of black)board[i]=1;for(const i of white)board[i]=2;return E.createPosition({size,board,turn});}
function ladder(path,size=9,preference=0){
  const point=([r,c])=>r*size+c,occupied=new Set(path.map(point)),sides=path.map(p=>E.neighbors(point(p),size).filter(x=>!occupied.has(x)));
  function build(attacks){
    const black=new Set();
    for(let i=0;i<path.length;i++)for(const next of E.neighbors(point(path[i]),size))if(!occupied.has(next)&&!attacks.includes(next))black.add(next);
    let game;try{game=position(size,[...black],[point(path[0])]);}catch(_){return null;}let replay=game;
    for(let i=0;i<attacks.length;i++){
      const attack=E.play(replay,attacks[i]);if(!attack.ok)return null;
      if(i===path.length-1){if(!attack.captured.includes(point(path[0])))return null;}
      else{
        const liberties=E.groupAt(attack.game.board,point(path[0]),size).liberties;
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
  const answer=enumerate(0,[]);if(!answer)throw Error('No legal forced ladder '+JSON.stringify({path,size}));return answer;
}
function snapshot(game){return{initial:{size:game.size,board:game.initial.board,turn:game.initial.turn,komi:game.komi},moves:game.history.filter(x=>x.type==='play'||x.type==='pass').map(x=>x.type==='pass'?null:x.index)};}
function create(){
  if(fs.existsSync(file)||fs.existsSync(manifestFile))throw Error('Frozen ladder v3 already exists; never overwrite it');
  const cases=[];
  function add(id,partition,category,game,goal,region,rootMoves,maxPlies,notes){
    const spec={...goal,color:game.turn},oracle=O.answer(game,{...spec,region,rootMoves,maxPlies});
    if(oracle.roots.some(x=>x.status==='illegal')&&category!=='ko-history')throw Error(id+' contains an illegal declared root');
    const rejected=oracle.roots.filter(x=>x.status!=='win'&&x.status!=='illegal'&&x.status!=='ko').map(x=>x.move);
    cases.push({id,partition,category,...snapshot(game),goal:spec,attackRegion:region.slice().sort((a,b)=>a-b),defenseScope:'full-board-and-pass',rootMoves:rootMoves.slice(),maxPlies,expectedStatus:oracle.acceptedMoves.length?'win':oracle.roots.some(x=>x.status==='ko')?'unknown':'refuted',acceptedMoves:oracle.acceptedMoves,rejectedMoves:rejected,oracle:{version:O.VERSION,nodes:oracle.nodes,koEdges:oracle.koEdges,roots:oracle.roots},notes});
    console.log(id,JSON.stringify(cases.at(-1).oracle));
  }
  function addLadder(id,partition,path,size=9,preference=0){
    const shape=ladder(path,size,preference),point=([r,c])=>r*size+c;
    const wrong=E.legalMoves(shape.game).find(i=>!shape.attacks.includes(i)&&E.neighbors(i,size).every(n=>shape.game.board[n]!==2));
    if(wrong===undefined)throw Error('No quiet control root '+id);
    add(id,partition,'ladder',shape.game,{type:'capture',targets:[shape.target],minNetGain:1},shape.region,[shape.attacks[0],wrong],shape.maxPlies,'Synthetic legal position. Only the declared roots are classified; this is not whole-board WDL. Path '+JSON.stringify(path));
  }
  function addBoundary(id,partition,path,size=9,preference=0){
    const blocked=ladder(path,size,preference),last=path.at(-1),previous=path.at(-2),point=([r,c])=>r*size+c;
    const escape=E.neighbors(point(last),size).find(i=>blocked.black.includes(i)&&!E.neighbors(i,size).some(n=>n===point(previous)));
    if(escape===undefined)throw Error('No boundary control '+id);
    const game=position(size,blocked.black.filter(i=>i!==escape),[blocked.target]);
    add(id,partition,'boundary',game,{type:'capture',targets:[blocked.target],minNetGain:1},blocked.region,blocked.attacks.slice(0,1),blocked.maxPlies,'An opened final liberty defeats the declared capture horizon, not a proof of permanent life.');
  }
  addLadder('dev-open-nine','dev',[[6,1],[6,2],[6,3],[6,4],[6,5]]);
  addLadder('dev-stair-nine','dev',[[1,6],[2,6],[2,5],[3,5],[3,4]],9,1);
  addBoundary('dev-nine-refuted','dev',[[6,1],[6,2],[6,3],[6,4],[6,5]]);
  const dual=position(13,[5*13+5,6*13+4,5*13+7,6*13+8],[6*13+5,6*13+7]);
  add('dev-large-double-atari','dev','double-atari',dual,{type:'capture',targets:[6*13+5,6*13+7],mode:'any',minNetGain:1},[6*13+6,7*13+5,7*13+7],[6*13+6,0],3,'A 13-line double-atari control tests proof-to-root selection rather than long-ladder labeling.');
  const immediate=position(13,[5*13+6,6*13+5,6*13+7],[6*13+6]);
  add('dev-large-immediate-control','dev','short-capture',immediate,{type:'capture',targets:[6*13+6],minNetGain:1},[7*13+6],[7*13+6,0],1,'One-ply control: a real short capture must not be rejected to justify a longer search.');

  addLadder('holdout-corner-nine','holdout',[[0,6],[1,6],[1,5],[2,5],[2,4]]);
  addLadder('holdout-large-hook-seven','holdout',[[8,2],[8,3],[7,3],[6,3]],13,1);
  let breaker=null;
  const interrupted=ladder([[3,8],[3,7],[4,7],[4,6],[5,6]],13,1),lastPoint=5*13+6;
  for(const stone of interrupted.black){
    if(breaker||!E.neighbors(lastPoint,13).includes(stone))continue;
    let game;try{game=position(13,interrupted.black.filter(i=>i!==stone),[interrupted.target,stone]);}catch(_){continue;}
    const answer=O.answer(game,{type:'capture',targets:[interrupted.target],minNetGain:1,color:game.turn,region:interrupted.region,rootMoves:interrupted.attacks.slice(0,1),maxPlies:interrupted.maxPlies});
    if(answer.acceptedMoves.length)continue;
    breaker={game,stone};add('holdout-large-ladder-breaker','holdout','ladder-breaker',game,{type:'capture',targets:[interrupted.target],minNetGain:1},interrupted.region,interrupted.attacks.slice(0,1),interrupted.maxPlies,'A separately placed white stone participates in the defense on a 13-line board; exhaustive declared-scope refutation is required.');
  }
  if(!breaker)throw Error('No independent 13-line ladder-breaker position');
  let ko=null,koTarget=null,koRecapture=null,state=18041,game=E.createGame({size:13});
  for(let ply=0;ply<400&&!ko;ply++){
    state=(Math.imul(state,1664525)+1013904223)>>>0;let result=null;
    for(let offset=0;offset<169;offset++){const next=E.play(game,(state+offset)%169);if(next.ok){result=next;break;}}
    if(!result)break;
    if(result.captured.length===1&&E.play(result.game,result.captured[0]).code==='superko'){ko=result.game;koTarget=result.game.lastMove;koRecapture=result.captured[0];}
    else game=result.game;
  }
  if(!ko)throw Error('No genuine replayable 13-line ko control');
  add('holdout-large-ko-history','holdout','ko-history',ko,{type:'capture',targets:[koTarget],minNetGain:1},[koRecapture],[koRecapture],1,'Genuine 13-line legal replay history prohibits immediate recapture. Unknown/control, never a forced ladder win.');

  const ids=new Set(cases.map(x=>x.id));if(ids.size!==cases.length||cases.length!==9||cases.filter(x=>x.partition==='dev').length!==5||cases.filter(x=>x.partition==='holdout').length!==4)throw Error('Invalid independent partitions');
  if(!cases.some(x=>x.maxPlies===9&&x.expectedStatus==='win')||!cases.some(x=>x.initial.size===13))throw Error('Missing nine-ply or large-board coverage');
  const dataset={format:1,id:'go-ladder-v3-20261111',createdAt:new Date().toISOString(),baseline:'cc5ce6e',parentDataset:'go-ladder-v2-20261111',policy:'Frozen before proof-rollout implementation or AI evaluation. v2 HOLDOUT has already been observed and is not reused as an unseen qualification set. No rotations, mirrors, repeated rounds or color swaps count as new cases. v3 includes structurally new paths, nine-ply goals and 13-line controls.',limitations:['Attack is restricted to the declared region; defense and pass are full-board.','Accepted roots are classified only among declared rootMoves, not all-board optimal play or global WDL.','Refuted means no forced declared capture within maxPlies, not unconditional escape or life.','Synthetic positions and short horizons are not professional ladder coverage. Beyond-nine-ply and large open-board ladders remain future work.'],cases};
  const data=JSON.stringify(dataset,null,2)+'\n',manifest={format:1,id:dataset.id,dataset:'ladder-v3.json',sha256:hash(data),oracle:O.VERSION,oracleSha256:hash(fs.readFileSync(path.join(dir,'ladder-oracle-v2.cjs'))),generatorSha256:hash(fs.readFileSync(__filename)),rulesSha256:hash(fs.readFileSync(path.join(dir,'../engine.js'))),cases:cases.length,dev:cases.filter(x=>x.partition==='dev').length,holdout:cases.filter(x=>x.partition==='holdout').length};
  fs.writeFileSync(file,data,{flag:'wx'});fs.writeFileSync(manifestFile,JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(manifest,null,2));
}
if(require.main===module){if(process.argv[2]!=='--freeze')throw Error('Usage: node freeze-ladder-v3.cjs --freeze');create();}
module.exports={ladder,position};
