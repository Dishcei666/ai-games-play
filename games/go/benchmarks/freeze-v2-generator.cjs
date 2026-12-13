'use strict';
// No AI/candidate/evaluation/puzzle imports. Selection is based solely on
// reproducible legal-play cuts and the independent finite-goal rule oracle.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('../engine.js'),Oracle=require('./frozen-oracle.cjs');
const ROOT=path.resolve(__dirname,'../../..');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const sourceHash=file=>hash(fs.readFileSync(path.join(ROOT,file),'utf8').replace(/\r\n/g,'\n'));
function randomPosition(seed,plies){
  let state=seed>>>0,game=E.createGame({size:9});
  for(let i=0;i<plies;i++){
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    const legal=E.legalMoves(game),move=legal.length?legal[state%legal.length]:null;
    const transition=move===null?E.pass(game):E.play(game,move);if(!transition.ok)throw Error('Generator produced an illegal action');game=transition.game;
    if(game.phase!=='playing')break;
  }
  return game;
}
function groups(game,color){const seen=new Set(),out=[];for(let i=0;i<game.board.length;i++)if(game.board[i]===color&&!seen.has(i)){const group=E.groupAt(game.board,i,game.size);group.stones.forEach(p=>seen.add(p));out.push(group);}return out;}
function forcesThree(game,targets){
  // Cheap rule-only necessary prefilter for the deeper full-board oracle.
  // It does not replace the subsequent exhaustive root/action verification.
  const group=E.groupAt(game.board,targets[0],game.size);if(group.liberties.length!==2)return false;
  for(const first of group.liberties){
    const played=E.play(game,first);if(!played.ok)continue;let works=true;
    for(const reply of E.legalMoves(played.game).concat(null)){
      const responded=reply===null?E.pass(played.game):E.play(played.game,reply);if(!responded.ok||responded.game.phase!=='playing'){works=false;break;}
      const remaining=E.groupAt(responded.game.board,targets[0],game.size);
      if(remaining.liberties.length!==1){works=false;break;}
      const captured=E.play(responded.game,remaining.liberties[0]);if(!captured.ok||targets.some(p=>captured.game.board[p]===game.board[p])){works=false;break;}
    }
    if(works)return true;
  }
  return false;
}
const requests=[
  {category:'capture-horizon',plies:1,cut:116},
  {category:'capture-horizon',plies:3,cut:121},
  {category:'liberties-one-ply',cut:126},
  {category:'liberties-one-ply',cut:131},
  {category:'material-two-ply',cut:136},
  {category:'material-two-ply',cut:141}
];
function generate(){
  const cases=[],used=new Set();let examined=0;
  for(let index=0;index<requests.length;index++){
    const request=requests[index];let chosen=null;
    for(let attempt=0;attempt<1200&&!chosen;attempt++){
      examined++;const seed=(0x7e91b63d+Math.imul(index+1,0x45d9f3b)+Math.imul(attempt,0x9e3779b9))>>>0;
      const game=randomPosition(seed,request.cut),boardKey=game.board.join('');
      if(game.phase!=='playing'||used.has(boardKey)||game.board.filter(Boolean).length<35)continue;
      let goals;
      if(request.category==='material-two-ply')goals=[{type:request.category,color:game.turn}];
      else{
        const color=request.category==='capture-horizon'?3-game.turn:game.turn;
        goals=groups(game,color).filter(g=>g.stones.length>=2&&g.stones.length<=12&&g.liberties.length<3).map(g=>({type:request.category,color:game.turn,targets:g.stones.slice().sort((a,b)=>a-b),...(request.plies?{plies:request.plies}:{liberties:3})}));
      }
      for(const goal of goals){
        if(request.plies===3&&!forcesThree(game,goal.targets))continue;
        const answer=Oracle.solve(game,goal),actions=E.legalMoves(game).length+1;
        if(answer.best<=0||answer.accepted.length===0||answer.accepted.length>6||answer.accepted.length>=actions)continue;
        if(request.plies===3&&answer.accepted.some(move=>move!==null&&goal.targets.every(p=>E.play(game,move).game.board[p]!==game.board[p])))continue;
        chosen={id:'go-v2-case-'+String(index+1).padStart(2,'0'),category:request.category,scope:request.category==='capture-horizon'?`all-legal-actions-${request.plies}-ply-capture-target-only`:request.category==='material-two-ply'?'all-legal-actions-two-ply-net-capture-maximin':'all-legal-actions-one-ply-liberty-target',goal,
          provenance:{generator:'uniform-legal-lcg32',seed,requestedPlies:request.cut,actualPlies:game.history.length,trial:attempt,selection:'rule-oracle-positive-objective-with-at-most-six-best-actions'},game:JSON.parse(E.serialize(game)),oracle:answer};
        used.add(boardKey);break;
      }
    }
    if(!chosen)throw Error('Could not produce requested independent finite-goal case '+index);
    cases.push(chosen);console.log('Rule-only frozen V2 case '+cases.length+'/'+requests.length+' validated');
  }
  const openings=[];
  for(let index=0;index<8;index++){
    const seed=(0x65712bb5+Math.imul(index,0x6c078965))>>>0,plies=4+index*2,game=randomPosition(seed,plies),key=game.board.join('');
    if(game.phase!=='playing'||game.history.length!==plies||used.has(key))throw Error('Invalid independent opening');used.add(key);
    openings.push({id:'go-v2-opening-'+String(index+1).padStart(2,'0'),provenance:{generator:'uniform-legal-lcg32',seed,requestedPlies:plies,actualPlies:game.history.length,selection:'fixed-in-advance-unfiltered-by-AI-or-score'},game:JSON.parse(E.serialize(game))});
  }
  return{format:2,id:'go-frozen-v2-20261107',rules:E.RULE_VERSION,selection:{usesAI:false,usesEvaluation:false,transformsPriorSet:false,seedAlgorithm:'uint32 LCG 1664525*x+1013904223, index into complete ascending legal action list',examined},cases,openings};
}
function write(){
  const data=generate(),json=JSON.stringify(data,null,2)+'\n',manifest={format:1,id:data.id,createdAt:new Date().toISOString(),caseCount:data.cases.length,openingCount:data.openings.length,
    policy:'Prepared without importing AI, candidate, evaluation, puzzle or V1 modules. No AI outputs were used to accept/reject positions. Frozen before V5 evaluation. Only finite stated goals are solved; none is full-board WDL.',
    expectedScope:'Capture targets within declared one/three plies; all legal replies and pass. Rescue is one-ply liberty count. Material is two-ply worst-case capture balance, not area or long-term value. Color-paired matches are control pairs, not additional independent positions.',
    sha256:{data:hash(json),loader:sourceHash('games/go/benchmarks/frozen-v2.cjs'),generator:sourceHash('games/go/benchmarks/freeze-v2-generator.cjs'),oracle:sourceHash('games/go/benchmarks/frozen-oracle.cjs'),rules:sourceHash('games/go/engine.js')},hashTextEncoding:'UTF-8 with CRLF normalized to LF'};
  fs.writeFileSync(path.join(__dirname,'frozen-v2.json'),json);fs.writeFileSync(path.join(__dirname,'frozen-v2.manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  console.log('Frozen V2 dataset and manifest written; no AI execution performed.');
}
if(require.main===module)write();
module.exports={generate,randomPosition};
