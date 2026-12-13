'use strict';
const assert=require('node:assert/strict'),E=require('../engine.js'),{createThreatGenerator}=require('../threats.js');
const DIRS=[[1,0],[0,1],[1,1],[1,-1]],key=m=>m.r+','+m.c;
function setup(n,black,white=[],rule='freestyle'){
  const board=Array.from({length:n},()=>Array(n).fill(0));for(const[r,c]of black)board[r][c]=1;for(const[r,c]of white)board[r][c]=2;
  return {board,rule,legal:(r,c,p)=>E.isLegalMove(board,r,c,p,rule),place:(r,c,p)=>{board[r][c]=p;},winAt:(r,c,p)=>!!E.winningLine(board,r,c,p,rule),checkpoint:async()=>{}};
}
// Brute-force legal placements via shared RULES, not production threat windows,
// incremental counters, shape scores or candidate lists.
function oracle(a,move,p){
  if(!a.legal(move.r,move.c,p))return null;const b=a.board,n=b.length,types=new Set(),wins=[];b[move.r][move.c]=p;
  try{
    if(a.winAt(move.r,move.c,p))return {win:true,wins,three:false};
    for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(a.legal(r,c,p)){
      b[r][c]=p;try{if(a.winAt(r,c,p))wins.push({r,c});}finally{b[r][c]=0;}
    }
    // A real open-three continuation makes a straight four through BOTH
    // placements with two legal ends. Whole lines, no six-cell templates.
    for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(a.legal(r,c,p)){
      b[r][c]=p;
      try{for(let d=0;d<4;d++){
        const[dr,dc]=DIRS[d],cells=[{r,c}];let ends=[];
        for(const sign of [-1,1]){let y=r+dr*sign,x=c+dc*sign;while(b[y]?.[x]===p){cells.push({r:y,c:x});y+=dr*sign;x+=dc*sign;}ends.push({r:y,c:x});}
        if(cells.length===4&&cells.some(m=>key(m)===key(move))&&ends.every(m=>a.legal(m.r,m.c,p)))types.add(d);
      }}finally{b[r][c]=0;}
    }
    return {win:false,wins,three:types.size>0};
  }finally{b[move.r][move.c]=0;}
}
(async()=>{
  const fixtures=[
    setup(9,[[0,0],[0,1],[0,3]],[[1,0],[1,2]]),
    setup(9,[[4,2],[4,5],[2,4],[5,4]],[[0,0],[8,8]]),
    setup(9,[[2,2],[3,3],[5,5],[6,2]],[[4,0],[4,1]]),
    setup(9,[[4,2],[4,5],[2,4],[5,4]],[[0,0],[8,8]],'renju'),
    setup(15,[[0,10],[0,11],[0,13],[12,1],[13,2]],[[2,10],[4,10]])
  ];
  for(const a of fixtures){const before=JSON.stringify(a.board),T=createThreatGenerator(a);
    for(const p of [1,2]){
      const expected=[];
      for(let r=0;r<a.board.length;r++)for(let c=0;c<a.board.length;c++){
        const reference=oracle(a,{r,c},p),actual=T.classifyMove({r,c},p);
        if(!reference){assert.equal(actual,null);continue;}
        assert.equal(actual.types.includes('WIN'),reference.win);
        assert.deepEqual(actual.winningPoints.map(key).sort(),reference.wins.map(key).sort());
        assert.equal(actual.threes.length>0,reference.three);
        if(reference.win||reference.wins.length)expected.push(r+','+c);
      }
      assert.deepEqual((await T.generateAttacks(p,{includeThrees:false})).map(key).sort(),expected.sort(),'Complete tactical set is independent of ordinary candidate width');
    }assert.equal(JSON.stringify(a.board),before);
  }
  const fork=setup(9,[[4,2],[4,5],[2,4],[5,4]]),T=createThreatGenerator(fork);
  assert(T.classifyMove({r:4,c:4},1).types.includes('DOUBLE_THREE'));
  const forbidden=setup(9,[[4,2],[4,5],[2,4],[5,4]],[],'renju');assert.equal(createThreatGenerator(forbidden).classifyMove({r:4,c:4},1),null);
  const crowded=setup(19,[0,3,6,9,12,15,18].flatMap(r=>[[r,3],[r,4]]));
  const complete=await createThreatGenerator({...crowded,rank:()=>-100000}).generateAttacks(1);
  assert(complete.length>14,'Tactical generation must actually exceed the ordinary fourteen-candidate width');
  for(const r of [0,3,6,9,12,15,18])for(const c of [2,5])assert(complete.some(m=>m.r===r&&m.c===c));
  console.log('Threat generator passed: exhaustive rule-only cross-check of wins, fours, true threes, edge/broken/compound patterns, black forbidden moves, white exemption and rollback.');
})().catch(error=>{console.error(error);process.exitCode=1;});
