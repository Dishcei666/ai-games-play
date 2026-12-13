'use strict';
// Development ladders constructed geometrically, not evaluator answers. Each
// has an alternating legal history; the independent rule-only verifier below
// plays EVERY legal defender move, including off-line counterattacks.
const E=require('../engine.js'),{makeGame}=require('./forcing-20261102.cjs');
const SPECS=[
  {id:'deep-ladder-a',shape:[[9,5],[9,6],[9,7],[11,10],[12,11],[8,11],[7,12],[8,9],[7,8],[6,6],[6,4],[5,4],[3,2]],other:[[9,4],[8,7],[11,8],[10,11],[6,8]],moves:[[9,8],[10,9],[9,10],[6,7],[6,5],[4,3]],replies:[[9,9],[13,12],[6,13],[5,6],[6,3]]},
  {id:'deep-ladder-b',shape:[[9,5],[9,6],[9,7],[10,9],[11,10],[12,12],[12,14],[11,13],[10,13],[7,15],[6,16],[7,14],[6,14]],other:[[9,4],[8,7],[12,10],[13,13],[10,12]],moves:[[9,8],[12,11],[12,13],[9,13],[8,14],[5,14]],replies:[[9,9],[13,12],[12,15],[8,13],[5,17]]},
  {id:'deep-ladder-c',shape:[[9,5],[9,6],[9,7],[10,8],[12,8],[11,9],[11,10],[10,12],[9,13],[9,15],[11,17],[11,16],[12,16]],other:[[9,4],[8,8],[11,7],[12,10],[7,13]],moves:[[9,8],[11,8],[11,11],[8,14],[10,16],[13,16]],replies:[[9,9],[13,8],[11,12],[7,15],[12,18]]}
];
// Seed 197309, selected using only a geometric six-attack ladder certificate
// and immutable rules BEFORE consulting either AI. Do not tune on these two.
SPECS.push(
  {id:'deep-unseen-1',partition:'holdout',shape:[[9,5],[9,6],[9,7],[11,8],[12,8],[10,9],[10,11],[8,12],[7,13],[9,12],[9,13],[7,12],[6,11]],other:[[9,4],[8,8],[10,7],[11,9],[9,10]],moves:[[9,8],[10,8],[10,10],[9,11],[9,14],[8,13]],replies:[[9,9],[13,8],[10,12],[6,14],[9,15]]},
  {id:'deep-unseen-2',partition:'holdout',shape:[[9,5],[9,6],[9,7],[10,7],[12,5],[13,6],[14,6],[13,7],[14,8],[14,10],[12,12],[13,13],[13,14]],other:[[9,4],[8,9],[10,6],[11,5],[16,8]],moves:[[9,8],[11,6],[12,6],[15,9],[13,11],[13,12]],replies:[[9,9],[13,4],[15,6],[16,10],[11,13]]}
);
const point=([r,c])=>({r,c});
function certificate(spec){let proof;for(let i=spec.moves.length-1;i>=0;i--)proof={move:point(spec.moves[i]),...(proof?{reply:point(spec.replies[i]),child:proof}:{})};return proof;}
function verifyImmutable(game,attacker,proof,{maxDepth=32,maxNodes=120000}={}){
  let nodes=0;
  function check(state,node,depth){
    if(!node?.move||depth>maxDepth||++nodes>maxNodes)return false;
    const attack=E.play({...state,turn:attacker},node.move.r,node.move.c);if(!attack)return false;
    if(attack.gameOver)return attack.winner===attacker;
    const winning=[];for(let r=0;r<state.size;r++)for(let c=0;c<state.size;c++)if(!attack.grid[r][c]&&E.analyzeMove(attack.grid,r,c,attacker,state.rule).winningCells.length)winning.push({r,c});
    const branches=new Map((node.replies||[]).map(edge=>[edge.reply.r+','+edge.reply.c,edge.child]));let legal=0;
    for(let r=0;r<state.size;r++)for(let c=0;c<state.size;c++){
      const reply=E.play(attack,r,c);if(!reply)continue;legal++;if(++nodes>maxNodes||reply.gameOver)return false;
      if(winning.some(m=>E.play(reply,m.r,m.c)?.winner===attacker))continue;
      const child=node.reply?.r===r&&node.reply?.c===c?node.child:branches.get(r+','+c);
      if(!check(reply,child,depth+1))return false;
    }
    if(!legal){const pass=E.pass(attack);return!!pass&&check(pass,node.pass,depth+1);}return true;
  }
  return check(game,proof,1);
}
const cases=SPECS.map(spec=>({id:spec.id,name:'六次进攻阶梯冲四 '+spec.id,partition:spec.partition||'development',category:'deep-vcf',
  createGame:()=>makeGame({size:19,...spec}),
  knownAnswers:[point(spec.moves[0])],
  validate:game=>verifyImmutable(game,1,certificate(spec)),
  accept:(game,result)=>!!result?.forcedLine&&verifyImmutable(game,game.turn,result.forcedLine)
}));
module.exports={SPECS,cases,certificate,verifyImmutable,openings:[]};
