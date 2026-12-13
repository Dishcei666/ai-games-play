'use strict';
// Small dark endgames frozen before this round's AI tuning. Captured pieces are
// public; unknown survivors retain only public composition and movement facts.
// Earlier play is intentionally unavailable, so no initial-layout proof is claimed.
const {position}=require('./suite.cjs');
function partial(items,events=[]){
  const game=position('暗棋',items);
  game.publicHistoryComplete=false;game.replay=events.map(event=>({...event}));game.moveCount=events.length+40;
  return game;
}
const flags=[['red','flag','r12c04'],['blue','flag','r01c04']];
function turnedEngineer(){return partial([...flags,['red','commander','r06c05'],['blue','engineer','r02c03',false],['blue','company','r06c04',false]],
  [{action:'move',from:'r06c05',to:'r02c03',result:'move'}]);}
function flagDefense(){return partial([...flags,['red','regiment','r11c03'],['red','commander','r06c05'],['blue','engineer','r11c04'],['blue','company','r06c04',false],['blue','platoon','r03c05',false]]);}
function twoHeadquarters(){return partial([
  ['red','flag','r12c02'],['blue','flag','r01c02',false],['blue','mine','r01c04',false],
  ['red','engineer','r02c02'],['red','engineer','r02c04'],['red','regiment','r11c01'],['blue','platoon','r10c01']]);}
function mineCorridor(){return partial([
  ['red','flag','r12c04'],['blue','flag','r01c04',false],['blue','mine','r02c04',false],['blue','mine','r01c01',false],
  ['red','commander','r02c05'],['red','engineer','r03c05'],['blue','engineer','r04c03']]);}
const cases=[
  {id:'holdout-dark-engineer-capacity-east',name:'暗棋残局：远端转弯工兵占用名额，近身暗子只剩连长',category:'public-inference',createGame:turnedEngineer,
    expectedMoves:[{from:'r06c05',to:'r06c04'}],accept:(game,move)=>move?.from==='r06c05'&&move.to==='r06c04'},
  {id:'holdout-dark-flag-defense',name:'暗棋残局：有未知军衔时仍先解公开的一手吃旗',category:'defense',createGame:flagDefense,
    expectedMoves:[{from:'r11c03',to:'r11c04'}],accept:(game,move)=>move?.from==='r11c03'&&move.to==='r11c04'},
  {id:'holdout-dark-mine-corridor',name:'暗棋残局：剩余旗雷缩小身份，工兵排雷而非司令试探',category:'public-inference',createGame:mineCorridor,
    expectedMoves:[{from:'r03c05',to:'r02c04'}],accept:(game,move)=>move?.from==='r03c05'&&move.to==='r02c04'}
];
const openings=[
  {id:'dark-two-headquarters',name:'两暗子分别为旗与雷，双工兵可以覆盖两个大本营',createGame:twoHeadquarters},
  {id:'dark-flag-defense-endgame',name:'须先解吃旗的少子暗棋终局',createGame:flagDefense},
  {id:'dark-engineer-capacity-endgame',name:'已知转弯工兵与一枚可推断连长的终局',createGame:turnedEngineer}
];
module.exports={cases,openings,partial,turnedEngineer,flagDefense,twoHeadquarters,mineCorridor};
