'use strict';
// Development preferences below were inspected while building these features.
// They are not untouched holdouts or independent full-board best-move answers.
const assert=require('node:assert/strict');
const E=require('../engine.js'),V=require('../evaluation.js'),C=require('../candidates.js');
function position(size,black,white,turn=1,komi=0){const board=Array(size*size).fill(0);black.forEach(i=>board[i]=1);white.forEach(i=>board[i]=2);return E.createPosition({size,board,turn,komi});}
function framework(){const size=19,black=[1,100,101,119,120];for(let r=12;r<=18;r++)for(let c=9;c<=15;c++)if((r===12||r===18||c===9||c===15)&&!(r===12&&c===12))black.push(r*size+c);return position(size,black,[0]);}
const isolated=position(19,[180],[]),isolatedFeatures=V.globalFeatures(isolated.board,19),early=V.inspect(isolated,1);
assert.equal(early.certainty,'estimate');assert(early.components.space>0&&early.components.space<15,'A lone stone has local support, not ownership of 360 empty points');assert.equal(isolatedFeatures.territory[0],0,'Finite support does not claim distant corners');
const size=13,wall=[];for(let r=3;r<=9;r++)for(let c=3;c<=9;c++)if(r===3||r===9||c===3||c===9)wall.push(r*size+c);
const enclosed=position(size,wall,[2*size+5,2*size+6,2*size+7]),features=V.globalFeatures(enclosed.board,size),center=6*size+6;
assert(features.black[center]>0);assert.equal(features.white[center],0,'Enemy influence cannot diffuse through a continuous occupied wall');assert(features.territory[center]>0);assert.equal(V.inspect(enclosed).certainty,'estimate','Enclosure remains an estimate, not a life certificate');
const before=E.serialize(enclosed),whitePerspective=V.evaluate(enclosed,2);assert.equal(V.evaluate(enclosed,1),-whitePerspective);assert.equal(E.serialize(enclosed),before);
const reversed=E.createPosition({size,board:enclosed.board.map(v=>v?3-v:0),komi:0});assert(Math.abs(V.evaluate(reversed,1)+V.evaluate(enclosed,1))<1e-5,'Color swap is symmetric');
const rotated=Array(size*size).fill(0);enclosed.board.forEach((v,i)=>rotated[(i%size)*size+size-1-Math.floor(i/size)]=v);assert(Math.abs(V.evaluate(E.createPosition({size,board:rotated,komi:0}),1)-V.evaluate(enclosed,1))<1e-5,'Whole-board estimate has no top-left preference');
let bounded=Array(81).fill(1);bounded[40]=0;const oneEye=E.createPosition({size:9,board:bounded,komi:0}),estimate=V.inspect(oneEye,1);assert(estimate.value>=estimate.lower&&estimate.value<=estimate.upper);
const endgame=require('../benchmarks/goal-cases.cjs').endgame(9,1),ownEye=E.play(endgame,10),neutral=E.play(endgame,22);assert(ownEye.ok&&neutral.ok);assert(V.evaluate(neutral.game,1)>V.evaluate(ownEye.game,1),'Neutral area is worth more than filling a supported eye');
const p=framework(),candidates=C.generate(p,{width:4}),ablated=C.generate(p,{width:4,global:false});
assert(!V.isOpening(p));assert(candidates.some(m=>m.move===19&&m.protected),'A one-stone capture remains available');assert(candidates.some(m=>m.move===240),'A quiet enclosure candidate survives local-score truncation');assert(!ablated.some(m=>m.move===240),'Ablation exposes the former candidate-coverage gap');
assert(candidates.every(m=>E.play(p,m.move).ok));assert(candidates.some(m=>m.regionCandidate),'A geographically distinct plausible candidate is retained');
const closure=E.play(p,240).game,capture=E.play(p,19).game,base=V.evaluate(p,1),old=V.evaluate(p,1,{global:false});
console.log('Development framework (not WDL):',JSON.stringify({captureGain:V.evaluate(capture,1)-base,enclosureGain:V.evaluate(closure,1)-base,oldCaptureGain:V.evaluate(capture,1,{global:false})-old,oldEnclosureGain:V.evaluate(closure,1,{global:false})-old}));
const weak=position(9,[40,41],[31,32,39,50]),reinforce=C.inspect(weak).find(m=>m.move===42);assert(reinforce.reinforced>=2);assert(E.groupAt(E.play(weak,42).game.board,40,9).liberties.length>2);
const cap=position(9,[31,39,41],[40]),forbidden=E.play(cap,49).game.positions.at(-1),ko={...cap,positions:cap.positions.concat(forbidden)};assert(!C.generate(ko).some(m=>m.move===49),'Cached history lookup preserves all positional superko rules');
console.log('Go global development passed: bounded support, wall opacity, color/rotation symmetry, neutral area, strategic candidate coverage, weak-group reinforcement and full-history legality.');
