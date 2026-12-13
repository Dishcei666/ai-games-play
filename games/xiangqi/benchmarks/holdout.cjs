'use strict';
// Frozen after the proof-search implementation, before its measured evaluation.
// Two new mating motifs and a spatially reflected quiet ending are validation
// positions, not a claim of a large independent tactical corpus.
const E=require('../js/engine.js');
const {position,mirrored,forcedMate}=require('./suite.cjs');
const motifs=[
  {id:'two-rook-barrier',name:'双车封行：横车与纵车配合',plies:1,entries:[[4,'bK'],[84,'rK'],[9,'rR'],[11,'rR']]},
  {id:'cannon-horse-net',name:'炮架与双马封口：炮将杀',plies:1,entries:[[4,'bK'],[85,'rK'],[9,'rR'],[23,'rC'],[13,'rC'],[20,'rH'],[24,'rH']]},
  {id:'quiet-wing-ending',name:'异翼车马安静逼着：覆盖困毙分支',plies:5,entries:[[5,'bK'],[84,'rK'],[26,'rR'],[57,'rH']]}
];
const cases=motifs.flatMap(motif=>['red','black'].map(side=>({
  id:'holdout-'+motif.id+'-'+side,name:motif.name+'（'+side+'）',category:'holdout-mate',
  createGame:()=>position(side==='red'?motif.entries:mirrored(motif.entries),side),
  accept:(game,decision)=>{
    if(!decision?.move)return false;const next=E.applyMove(game,decision.move.from,decision.move.to);
    return !!next&&forcedMate(next,side,motif.plies-1);
  }
})));
module.exports={cases};
