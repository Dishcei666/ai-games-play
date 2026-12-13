'use strict';
const {createContext}=require('../tests/ai-fixture.cjs');
const api=createContext(),S=api.JunqiState,R=api.JunqiRules;
function position(mode,items){
  const game=S.createState(mode,'ai','hard',20261027);if(mode==='翻翻棋')S.assignFlipSides(game,'red');game.pieces.forEach(p=>{p.alive=false;p.position=null;p.revealed=true;});
  const used=new Set();
  for(const [side,kind,to,revealed=true]of items){const p=game.pieces.find(p=>p.side===side&&p.kind===kind&&!used.has(p.id));if(!p)throw Error('Fixture piece missing');used.add(p.id);Object.assign(p,{alive:true,position:to,revealed});}
  return game;
}
const flags=[['red','flag','r12c02'],['blue','flag','r01c02']];
const cases=[
  {id:'capture-flag',name:'军旗可直接吃到必须结束对局',createGame:()=>position('明棋',[...flags,['red','engineer','r02c02'],['blue','company','r04c01']]),accept:(g,m)=>{if(!m)return false;const s=structuredClone(g);R.apply(s,m);return s.result?.winner==='red';}},
  {id:'engineer-mine',name:'军旗有守子时先用工兵无损排公开地雷',createGame:()=>position('明棋',[...flags,['red','commander','r06c01'],['red','engineer','r05c05'],['blue','mine','r06c02'],['blue','commander','r02c02']]),accept:(g,m)=>m?.to==='r06c02'&&R.piece(g,m.pieceId)?.kind==='engineer'},
  {id:'bomb-trade',name:'炸弹换司令优于无收益移动',createGame:()=>position('明棋',[...flags,['red','bomb','r07c03'],['red','regiment','r09c01'],['blue','commander','r06c03'],['blue','company','r04c01']]),accept:(g,m)=>m?.to==='r06c03'&&R.piece(g,m.pieceId)?.kind==='bomb'},
  {id:'avoid-poison',name:'司令不能贪工兵后让炸弹换掉',createGame:()=>position('明棋',[...flags,['red','commander','r06c01'],['blue','engineer','r06c02'],['blue','bomb','r06c03']]),accept:(g,m)=>!!m&&!(m.to==='r06c02'&&R.piece(g,m.pieceId)?.kind==='commander')},
  {id:'defend-flag',name:'先解军旗一手威胁再贪远处子',createGame:()=>position('明棋',[...flags,['red','regiment','r11c03'],['red','commander','r06c01'],['blue','engineer','r11c02'],['blue','battalion','r06c02']]),accept:(g,m)=>m?.to==='r11c02'},
  {id:'hidden-remaining-mines',name:'公开剩余只有雷和旗时用工兵而非司令试探',createGame:()=>position('暗棋',[['red','flag','r12c02'],['blue','flag','r01c02',false],['blue','mine','r02c02',false],['blue','mine','r01c01',false],['blue','mine','r01c05',false],['red','commander','r02c01'],['red','engineer','r03c05'],['blue','engineer','r04c03']]),accept:(g,m)=>m?.to==='r02c02'&&R.piece(g,m.pieceId)?.kind==='engineer'},
  {id:'public-engineer-capacity',name:'铁路转弯占用最后工兵名额，剩余暗子可按连长处理',createGame:()=>{
    const game=position('暗棋',[...flags,['red','commander','r06c01'],['blue','engineer','r02c03',false],['blue','company','r06c02',false]]);
    // 残局只有一名未知工兵和一名未知连长；公开后缀证明上方是工兵。
    // 缺失早期交战前缀，不能假称这是初始局面或读取真实暗子补账本。
    game.replay=[{action:'move',from:'r06c01',to:'r02c03',result:'move'}];game.moveCount=1;game.publicHistoryComplete=false;return game;
  },accept:(g,m)=>m?.to==='r06c02'&&R.piece(g,m.pieceId)?.kind==='commander'}
];
module.exports={cases,position};
