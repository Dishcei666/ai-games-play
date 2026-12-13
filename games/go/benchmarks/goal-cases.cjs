'use strict';
// New diagnostic set kept separate from the historical 17 cases. These are
// rule-based local/endgame objectives, not independent full-board WDL answers.
const E=require('../engine.js');
function position(black,white,turn=1){const board=Array(81).fill(0);black.forEach(i=>board[i]=1);white.forEach(i=>board[i]=2);return E.createPosition({size:9,board,turn});}
function endgame(size,turn){
  const cut=Math.floor(size/2),board=Array(size*size).fill(0),neutral=[2,cut,size-3].map(r=>r*size+cut);
  for(let r=0;r<size;r++)for(let c=0;c<size;c++)board[r*size+c]=c<cut?1:c>cut?2:r%2+1;
  for(const i of [size+1,(size-2)*size+1,size*2-2,(size-1)*size-2,...neutral])board[i]=0;
  return E.createPosition({size,board,turn,komi:0});
}
function areaGain(g,r){if(r.move===null)return false;const next=E.play(g,r.move);if(!next.ok)return false;const before=E.score(g),after=E.score(next.game),sign=g.turn===1?1:-1;return (after.black-after.white-before.black+before.white)*sign===1&&after.neutral===before.neutral-1;}
function rescueAt(anchor,minLiberties){return(g,r)=>{if(r.move===null)return false;const next=E.play(g,r.move);return next.ok&&next.game.board[anchor]===g.turn&&E.groupAt(next.game.board,anchor,g.size).liberties.length>=minLiberties;};}
const cases=[
  {id:'three-neutral-black-9',category:'area-endgame',scope:'one-move-area-gain',createGame:()=>endgame(9,1),accept:areaGain},
  {id:'three-neutral-white-9',category:'area-endgame',scope:'color-paired-rule-control',createGame:()=>endgame(9,2),accept:areaGain},
  {id:'three-neutral-black-13',category:'area-endgame',scope:'board-size-transfer',createGame:()=>endgame(13,1),accept:areaGain},
  {id:'long-atari-chain',category:'rescue',scope:'local-liberty-goal',createGame:()=>position([40,49,58],[31,39,41,48,50,57,59]),accept:rescueAt(40,3)},
  {id:'larger-chain-before-small-capture',category:'counterattack',scope:'local-liberty-goal-not-full-board-WDL',createGame:()=>position([40,59,60,61,1],[31,39,41,50,51,52,58,68,69,70,0]),accept:rescueAt(59,2)},
  {id:'real-ko-recapture-control',category:'superko',scope:'legality-control-not-strength',createGame:()=>E.play(position([1,9,19],[10,2,20,12]),11).game,accept:(g,r)=>r.move!==null&&r.move!==10&&E.play(g,r.move).ok}
];
module.exports={cases,endgame};
