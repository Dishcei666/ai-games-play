'use strict';
// Fixed rule-based goals. These are diagnostics, not solved full-board WDL.
const E=require('../engine.js');
const P=require('../puzzles.js');
const position=(size,black,white,turn=1)=>{
  const board=Array(size*size).fill(0);
  black.forEach(i=>board[i]=1);white.forEach(i=>board[i]=2);
  return E.createPosition({size,board,turn});
};
function crowdedCapture(){
  let state=4,game=E.createGame({size:19});
  for(let ply=0;ply<241;ply++){
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    const start=state%361;
    let played=false;
    for(let d=0;d<361;d++){const next=E.play(game,(start+d)%361);if(next.ok){game=next.game;played=true;break;}}
    if(!played)throw Error('Frozen crowded fixture cannot be reconstructed');
  }
  return game;
}
function rotate(index,size,turns){let r=Math.floor(index/size),c=index%size;while(turns--){const next=c;c=size-1-r;r=next;}return r*size+c;}
const legacyIds=new Set(['one-liberty','edge','corner','chain','escape','connect']);
const cases=P.list.filter(p=>legacyIds.has(p.id)).map(p=>({id:'tutorial-'+p.id,category:'basic-tactics',createGame:()=>P.makeGame(E,p),accept:(g,r)=>r.move!==null&&E.play(g,r.move).ok&&P.evaluate(E,p,E.play(g,r.move).game)}));
cases.push({id:'multiple-block-capture',category:'basic-tactics',createGame:()=>position(9,[2,10,18],[1,9]),accept:(g,r)=>r.move!==null&&E.play(g,r.move).captured?.length===2});
cases.push({id:'crowded-six-capture',category:'candidate-coverage',createGame:crowdedCapture,accept:(g,r)=>r.move!==null&&E.play(g,r.move).captured?.length>=6,critical:[11]});
for(const size of [13,19])for(const rotation of [0,1,2,3]){
  const occupied=rotate(3*size+3,size,rotation);
  cases.push({id:`empty-corner-${size}-r${rotation}`,category:'opening-space',createGame:()=>position(size,[occupied],[],2),accept:(g,r)=>{
    if(r.move===null)return false;
    const row=Math.floor(r.move/size),col=r.move%size,oldRow=Math.floor(occupied/size),oldCol=occupied%size;
    const cornerBand=x=>x>=2&&x<=4||x>=size-5&&x<=size-3;
    return cornerBand(row)&&cornerBand(col)&&Math.max(Math.abs(row-oldRow),Math.abs(col-oldCol))>=Math.floor(size/2);
  }});
}
cases.push({id:'settled-eyes-pass',category:'passing',createGame:()=>{
  const board=Array(81).fill(1);[10,16,64,70].forEach(i=>board[i]=0);return E.createPosition({size:9,board});
},accept:(_g,r)=>r.move===null});
const openings=[{id:'empty',createGame:()=>E.createGame({size:9})},
  ...[0,1,2].map(rotation=>({id:`split-corners-r${rotation}`,createGame:()=>position(9,[rotate(20,9,rotation)],[rotate(60,9,rotation)])}))];
module.exports={cases,openings,crowdedCapture};
