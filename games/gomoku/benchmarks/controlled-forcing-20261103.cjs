'use strict';
const {SPECS,verifyImmutable}=require('./deep-forcing-20261103.cjs');
const {makeGame}=require('./forcing-20261102.cjs');
// Boundary/rule regressions derived from an existing ladder. They are not
// independent unseen motifs and must not be counted as a fresh holdout set.
const cases=['freestyle','renju'].map(rule=>({
  id:'controlled-edge-six-'+rule,partition:'derived-boundary',category:'depth-controlled-vcf',
  createGame:()=>makeGame({size:19,rule,
    shape:SPECS[0].shape.map(([r,c])=>[r+5,c+5]),
    other:SPECS[0].other.map(([r,c])=>[r+5,c+5])}),
  accept:(game,result)=>!!result.forcedLine&&verifyImmutable(game,game.turn,result.forcedLine)
}));
for(const spec of SPECS.slice(0,3))cases.push({
  id:'controlled-race-'+spec.id,partition:'derived-counterplay',category:'depth-controlled-vcf',
  createGame:()=>makeGame({size:19,shape:spec.shape,other:[...spec.other,[1,13],[1,14],[1,15]]}),
  accept:(game,result)=>!!result.forcedLine&&verifyImmutable(game,game.turn,result.forcedLine)
});
for(const spec of SPECS.slice(0,3))cases.push({
  id:'controlled-locked-'+spec.id,partition:'derived-depth-controlled',category:'depth-controlled-vcf',
  createGame:()=>makeGame({size:19,shape:spec.shape,other:[...spec.other,[1,13],[1,14],[1,15],[1,3],[1,4],[1,5]]}),
  accept:(game,result)=>!!result.forcedLine&&verifyImmutable(game,game.turn,result.forcedLine)
});
module.exports={cases};
