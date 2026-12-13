'use strict';
// 本轮开发题：公开支持较小，但随机截断可能漏掉决定防守的世界。
// 不加入既有核心或冻结留出集；正确答案由独立规则枚举验证。
const {partial}=require('./holdout-20261101.cjs');
function sixWorldFlagDefense(){
  const game=partial([
    ['red','flag','r12c02'],['red','regiment','r11c01'],['red','commander','r11c03'],
    ['blue','flag','r01c02',false],['blue','mine','r01c01',true],
    ['blue','commander','r11c02',false],['blue','company','r06c04',false],['blue','platoon','r02c03',false]
  ]);
  game.moveCount=94;
  return game;
}
const cases=[
  {id:'dev-dark-six-world-flag-defense',name:'六世界暗棋：覆盖暗子为司令的世界并解除下一手吃旗',category:'defense',createGame:sixWorldFlagDefense,
    expectedMoves:[{from:'r11c03',to:'r11c02'}],accept:(game,move)=>move?.from==='r11c03'&&move.to==='r11c02'}
];
module.exports={cases,sixWorldFlagDefense};
