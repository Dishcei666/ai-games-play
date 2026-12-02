(function(root,factory){'use strict';if(typeof module==='object'&&module.exports)module.exports=factory(require('./engine.js'),require('./evaluation.js'));else root.GoTactics=factory(root.GoEngine,root.GoEvaluation);})(typeof globalThis!=='undefined'?globalThis:this,function(E,V){
  'use strict';
  function scoreSummary(game,move,a,own,stones,liberties,captured,attacked,indirectRescue=0){
    const reasons=[];let rescued=indirectRescue,reinforced=0;
    if(indirectRescue)reasons.push('rescue');
    for(const block of own)if(block.liberties.length===1&&liberties>1){rescued+=block.stones.length;reasons.push('rescue');}
    for(const block of own)if(block.liberties.length>=2&&block.liberties.length<=3&&liberties>block.liberties.length){reinforced+=Math.min(6,block.stones.length);reasons.push('reinforce');}
    if(attacked.count)for(let i=0;i<attacked.blocks;i++)reasons.push('atari');
    if(captured)reasons.push('capture');if(own.size>1)reasons.push('connect');const eye=a.eyeOwner[move]===game.turn;let value=captured*100+rescued*85+attacked.count*12+reinforced*5+Math.max(0,own.size-1)*10+Math.min(liberties,7)*2;
    if(liberties===1)value-=90+stones*75;if(eye&&!captured)value-=1200;if(own.size===1&&!attacked.hasEnemy&&!captured&&!rescued)value-=12;
    return{score:value,captured,rescued,reinforced,attacked:attacked.count,liberties,eye,protected:captured>0||rescued>0,reasons};
  }
  function describe(game,move,next,captured,analysis){
    const a=analysis||V.analyze(game.board,game.size),own=new Set(),enemy=new Set();
    for(const i of a.near[move])if(a.at[i])(a.at[i].color===game.turn?own:enemy).add(a.at[i]);
    const group=E.groupAt(next.board,move,game.size),attacked={count:0,blocks:0,hasEnemy:enemy.size>0};
    for(const block of enemy)if(next.board[block.stones[0]]){
      const after=E.groupAt(next.board,block.stones[0],game.size);
      if(after.liberties.length===1&&block.liberties.length>1){attacked.count+=block.stones.length;attacked.blocks++;}
    }
    let indirectRescue=0;
    if(captured.length)for(const block of a.groups){
      if(block.color!==game.turn||block.liberties.length!==1||own.has(block))continue;
      if(E.groupAt(next.board,block.stones[0],game.size).liberties.length>1)indirectRescue+=block.stones.length;
    }
    return scoreSummary(game,move,a,own,group.stones.length,group.liberties.length,captured.length,attacked,indirectRescue);
  }
  function urgentPoints(game){const out=new Set();for(const group of V.analyze(game.board,game.size).groups)if(group.liberties.length<=2)for(const point of group.liberties)out.add(point);return out;}
  function unsettled(game,focus=game.lastMove){
    if(!Number.isInteger(focus))return false;
    const a=V.analyze(game.board,game.size),local=new Set([a.at[focus],...a.near[focus].map(i=>a.at[i])]);
    return [...local].some(g=>g&&g.liberties.length<=2&&g.eyes<2);
  }
  return Object.freeze({describe,scoreSummary,urgentPoints,unsettled});
});
