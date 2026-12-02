(function(root,factory){'use strict';if(typeof module==='object'&&module.exports)module.exports=factory(require('./engine.js'),require('./evaluation.js'),require('./tactics.js'),require('./life-death.js'));else root.GoCandidates=factory(root.GoEngine,root.GoEvaluation,root.GoTactics,root.GoLifeDeath);})(typeof globalThis!=='undefined'?globalThis:this,function(E,V,T,Life){
  'use strict';const compare=(a,b)=>b.score-a.score||a.move-b.move,repetitions=new WeakMap();
  function context(game,options){
    let history=repetitions.get(game.positions);
    if(!history){history=new Set(game.positions);repetitions.set(game.positions,history);}
    return{analysis:V.analyze(game.board,game.size),history,key:options.useCandidateSummary===false?null:game.board.join('')};
  }
  function summarize(game,index,a,history,key){
    const own=new Set(),enemy=new Set(),liberties=new Set();
    for(const point of a.near[index]){
      const block=a.at[point];
      if(!block)liberties.add(point);
      else (block.color===game.turn?own:enemy).add(block);
    }
    let stones=1,captured=0,attacked=0,atariBlocks=0,nextBoard=null,rescuedBlocks;
    for(const block of own){
      stones+=block.stones.length;
      for(const point of block.liberties)if(point!==index)liberties.add(point);
    }
    for(const block of enemy){
      if(block.liberties.length===1){
        nextBoard??=game.board.slice();
        captured+=block.stones.length;
        for(const point of block.stones){
          nextBoard[point]=0;
          // An atari chain away from the placement keeps its old liberty
          // and gains this vacated intersection. Count each chain once.
          for(const n of a.near[point]){
            const neighbor=a.at[n];
            if(neighbor?.color===game.turn&&neighbor.liberties.length===1&&!own.has(neighbor)){
              (rescuedBlocks??=new Set()).add(neighbor);
            }
          }
          if(a.near[point].some(n=>n===index||own.has(a.at[n])))liberties.add(point);
        }
      }else if(block.liberties.length===2){
        // Distinct enemy chains cannot border each other orthogonally. Removing
        // one never grants a liberty to another surviving enemy chain.
        attacked+=block.stones.length;atariBlocks++;
      }
    }
    if(!liberties.size)return null;
    if(nextBoard)nextBoard[index]=game.turn;
    const position=nextBoard?nextBoard.join(''):key.slice(0,index)+game.turn+key.slice(index+1);
    if(history.has(position))return null;
    let indirectRescue=0;
    if(rescuedBlocks)for(const block of rescuedBlocks)indirectRescue+=block.stones.length;
    return T.scoreSummary(game,index,a,own,stones,liberties.size,captured,{count:attacked,blocks:atariBlocks,hasEnemy:enemy.size>0},indirectRescue);
  }
  function candidate(game,index,state,options){
    const {analysis,history,key}=state;
    let tactical;
    if(key===null){
      const local=E.analyzeMove(game.board,index,game.turn,game.size);
      if(!local.ok||history.has(local.board.join('')))return null;
      tactical=T.describe(game,index,local,local.captured,analysis);
    }else tactical=summarize(game,index,analysis,history,key);
    if(!tactical)return null;
    const strategicScore=options.global===false?0:V.strategicValue(game,index,analysis);
    return{move:index,...tactical,strategicScore,score:tactical.score+V.openingValue(game,index,analysis)+strategicScore};
  }
  function select(game,all,options){
    const width=Math.max(1,Math.min(64,options.width||12)),protectedMoves=all.filter(m=>m.protected),quiet=all.filter(m=>!m.protected).sort(compare),selected=protectedMoves.slice(),seen=new Set(selected.map(m=>m.move));
    if(V.isOpening(game)){const quadrants=new Set();for(const m of quiet){const r=Math.floor(m.move/game.size),c=m.move%game.size,q=(r<(game.size-1)/2?0:2)+(c<(game.size-1)/2?0:1);if(!quadrants.has(q)){quadrants.add(q);selected.push(m);seen.add(m.move);}}}
    else if(options.global!==false&&options.coverage!==false&&width>=4&&quiet.length){const first=quiet[0],gap=Math.max(3,Math.floor(game.size/3));selected.push(first);seen.add(first.move);const second=quiet.find(m=>m.score>=first.score-24&&Math.max(Math.abs(Math.floor(m.move/game.size)-Math.floor(first.move/game.size)),Math.abs(m.move%game.size-first.move%game.size))>=gap);if(second){selected.push({...second,regionCandidate:true});seen.add(second.move);}}
    for(const m of quiet){if(selected.length>=protectedMoves.length+width)break;if(!seen.has(m.move)){selected.push(m);seen.add(m.move);}}selected.sort(compare);if(options.includePass===true||options.includePass==='settled'&&passStatus(game,all).canPass)selected.push({move:null,score:-1000,protected:false,captured:0,rescued:0,reasons:['pass']});return selected;
  }
  function passStatus(game,moves){
    const all=moves||inspect(game);
    if(!all.length)return{canPass:true,reason:'no-legal-move'};
    const alive=new Set(Life.analyze(game).alive),visited=new Set(),stable=new Set();
    // Only completely enclosed empty regions bordered by unconditionally alive
    // chains are settled territory. An early lone stone cannot claim the board.
    for(let start=0;start<game.board.length;start++)if(!game.board[start]&&!visited.has(start)){
      const stack=[start],points=[],colors=new Set();let safe=true;visited.add(start);
      while(stack.length){const i=stack.pop();points.push(i);for(const n of E.neighbors(i,game.size)){
        if(game.board[n]){colors.add(game.board[n]);if(!alive.has(n))safe=false;}
        else if(!visited.has(n)){visited.add(n);stack.push(n);}
      }}
      if(safe&&colors.size===1&&points.every(i=>E.neighbors(i,game.size).some(n=>game.board[n]&&alive.has(n))))points.forEach(i=>stable.add(i));
    }
    const productive=all.filter(m=>m.captured||m.rescued||m.attacked||!m.eye&&m.liberties>1&&!stable.has(m.move));
    return{canPass:productive.length===0,reason:productive.length?'useful-moves-remain':'settled-position',productive:productive.map(m=>m.move)};
  }
  function inspect(game,options={}){if(game.phase!=='playing')return[];const state=context(game,options),all=[];for(let i=0;i<game.board.length;i++)if(!game.board[i]){const m=candidate(game,i,state,options);if(m)all.push(m);}return all.sort(compare);}
  function generate(game,options={}){return select(game,inspect(game,options),options);}
  async function generateAsync(game,options={},checkpoint){
    if(game.phase!=='playing')return{moves:[],complete:true};
    const state=context(game,options),all=[];let scanned=0;
    for(let i=0;i<game.board.length;i++)if(!game.board[i]){
      // An incomplete scan cannot establish that no productive move remains.
      if(checkpoint&&++scanned%8===0&&!await checkpoint())return{moves:select(game,all,options.includePass==='settled'?{...options,includePass:false}:options),complete:false};
      const m=candidate(game,i,state,options);if(m)all.push(m);
    }
    return{moves:select(game,all,options),complete:true,...(options.collectAll?{allMoves:all}:{})};
  }
  return Object.freeze({generate,generateAsync,inspect,passStatus});
});
