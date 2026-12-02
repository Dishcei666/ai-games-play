(function(root,factory){'use strict';if(typeof module==='object'&&module.exports)module.exports=factory(require('./engine.js'),require('./local-solver.js'));else root.GoEvaluation=factory(root.GoEngine,root.GoLocalSolver);})(typeof globalThis!=='undefined'?globalThis:this,function(E,Local){
  'use strict';
  const cache=new WeakMap(),topology=new Map(),openingCache=new WeakMap();
  function neighbors(size){if(!topology.has(size))topology.set(size,Array.from({length:size*size},(_,i)=>E.neighbors(i,size)));return topology.get(size);}
  function distance(board,size,color){const distances=new Int16Array(board.length);distances.fill(99);const queue=new Int16Array(board.length);let head=0,tail=0;for(let i=0;i<board.length;i++)if(board[i]===color){distances[i]=0;queue[tail++]=i;}const near=neighbors(size);while(head<tail){const i=queue[head++],d=distances[i]+1;for(const next of near[i])if(distances[next]>d){distances[next]=d;queue[tail++]=next;}}return distances;}
  function analyze(board,size){
    if(cache.has(board))return cache.get(board);
    const near=neighbors(size),seen=new Set(),groups=[],at=Array(board.length).fill(null),eyeOwner=Array(board.length).fill(0);let black=0,white=0;
    for(let i=0;i<board.length;i++){if(board[i]===1)black++;else if(board[i]===2)white++;if(!board[i]||seen.has(i))continue;const raw=E.groupAt(board,i,size),group={...raw,color:board[i],eyes:0};groups.push(group);for(const point of raw.stones){seen.add(point);at[point]=group;}}
    // Shape features are not unconditional-life certificates.
    for(let i=0;i<board.length;i++)if(!board[i]){const color=board[near[i][0]];if(!color||!near[i].every(n=>board[n]===color))continue;const row=Math.floor(i/size),col=i%size;let hostile=0,missing=0;for(const dr of [-1,1])for(const dc of [-1,1]){const r=row+dr,c=col+dc;if(r<0||c<0||r>=size||c>=size){missing++;continue;}if(board[r*size+c]!==color)hostile++;}if(hostile>(missing?0:1))continue;const blocks=new Set(near[i].map(n=>at[n]));if(blocks.size!==1)continue;eyeOwner[i]=color;blocks.values().next().value.eyes++;}
    const result={groups,at,black,white,count:black+white,eyeOwner,blackDistance:distance(board,size,1),whiteDistance:distance(board,size,2),near};cache.set(board,result);return result;
  }
  function globalFeatures(board,size,analysis){
    const a=analysis||analyze(board,size);if(a.globalFeatures)return a.globalFeatures;
    // Bounded diffusion counts support from more than the nearest stone. It
    // cannot travel through occupied enemy points, and fades in open space.
    // This is an estimate of influence, never a life or territory certificate.
    let black=new Float32Array(board.length),white=new Float32Array(board.length),nextBlack=new Float32Array(board.length),nextWhite=new Float32Array(board.length);
    for(const g of a.groups){const strength=g.eyes>=2?1:g.liberties.length===1?.45:g.liberties.length===2?.75:1;for(const i of g.stones)(g.color===1?black:white)[i]=strength;}
    for(let step=0;step<5;step++){
      for(let i=0;i<board.length;i++){
        if(board[i]){nextBlack[i]=black[i];nextWhite[i]=white[i];continue;}
        let b=0,w=0;for(const n of a.near[i]){b+=black[n];w+=white[n];}
        nextBlack[i]=b/a.near[i].length*.96;nextWhite[i]=w/a.near[i].length*.96;
      }
      [black,nextBlack]=[nextBlack,black];[white,nextWhite]=[nextWhite,white];
    }
    const territory=new Float32Array(board.length),regionArea=new Int16Array(board.length),regionColors=new Uint8Array(board.length),seen=new Uint8Array(board.length);
    for(let start=0;start<board.length;start++)if(!board[start]&&!seen[start]){
      const stack=[start],points=[],borders=new Set();let colors=0;seen[start]=1;
      while(stack.length){const i=stack.pop();points.push(i);for(const n of a.near[i]){if(board[n]){colors|=board[n];borders.add(a.at[n]);}else if(!seen[n]){seen[n]=1;stack.push(n);}}}
      let enclosure=0;
      if((colors===1||colors===2)&&points.length<=Math.max(8,size*1.5)){
        const distance=colors===1?a.blackDistance:a.whiteDistance,maxDepth=Math.max(...points.map(i=>distance[i]));
        const stability=Math.min(...[...borders].map(g=>g.eyes>=2?1:g.liberties.length>=4?.8:g.liberties.length===3?.6:g.liberties.length===2?.35:.1));
        enclosure=stability*.95/(1+Math.max(0,maxDepth-1)*.35);
      }
      for(const i of points){regionArea[i]=points.length;regionColors[i]=colors;const raw=black[i]-white[i];territory[i]=Math.max(-.98,Math.min(.98,colors===1?Math.max(raw,enclosure):colors===2?Math.min(raw,-enclosure):raw));}
    }
    a.globalFeatures={black,white,territory,regionArea,regionColors};return a.globalFeatures;
  }
  function inspect(game,perspective=game.turn,options={}){
    const sign=perspective===1?1:-1,area=game.size*game.size;
    if(game.phase==='finished'){
      const value=game.reason==='score'&&game.result?(game.result.black-game.result.white)*sign:game.winner===0?0:game.winner===perspective?area+Math.abs(game.komi)+1:-area-Math.abs(game.komi)-1;
      return{value,lower:value,upper:value,certainty:'exact',unit:'points',source:game.reason==='score'?'confirmed-area':'forfeit'};
    }
    let settlement=null;
    if(game.phase==='scoring'){
      settlement=Local.inspectSettlement(game,{dead:[]});
      if(settlement.canFinish&&!game.proposal?.dead?.length){const value=(settlement.score.black-settlement.score.white)*sign;return{value,lower:value,upper:value,certainty:'exact',unit:'points',source:'settled-area'};}
    }
    const {board,size}=game,a=analyze(board,size),global=options.global!==false,features=global?globalFeatures(board,size,a):null;let value=-game.komi,space=0,stones=0,shape=0;
    for(let i=0;i<board.length;i++)if(!board[i]){
      if(global){space+=features.territory[i];continue;}
      const b=Math.max(0,6-a.blackDistance[i]),w=Math.max(0,6-a.whiteDistance[i]);
      const support=options.contestedSpace?Math.max(b,w)/6:1;
      space+=(b-w)/(b+w+1)*.65*support*support;
      if(a.eyeOwner[i])space+=a.eyeOwner[i]===1?.3:-.3;
    }
    // An endangered chain must not become worth less than a captured chain.
    // The old penalty exceeded its material value and rewarded letting one's
    // own stones disappear. Discount survival while keeping value nonnegative.
    for(const group of a.groups){const libs=group.liberties.length,n=group.stones.length,sign=group.color===1?1:-1;
      const survival=group.eyes>=2?1:global?(libs===1?.55:libs===2?.8:libs===3?.95:1):(libs===1?.25:libs===2?.65:libs===3?.9:1);
      stones+=sign*n*survival;shape+=sign*(Math.min(libs,8)*(global?.035:.08)+Math.min(group.eyes,2)*(global?.08:.35));
    }
    value=(value+space+stones+shape)*sign;
    // Wide guaranteed limits deliberately retain uncertainty. A middle-game
    // heuristic is never presented as an exact score or a solved life status.
    const bounds=perspective===1?[-area-game.komi,area-game.komi]:[-area+game.komi,area+game.komi];
    value=Math.max(bounds[0],Math.min(bounds[1],value));
    return{value,lower:bounds[0],upper:bounds[1],certainty:settlement?'unknown':'estimate',unit:'points',source:settlement?'unsettled-double-pass':'position-estimate',components:{stones:stones*sign,space:space*sign,shape:shape*sign,komi:-game.komi*sign},global};
  }
  function evaluate(game,perspective=game.turn,options={}){return inspect(game,perspective,options).value;}
  function isOpening(game,limit=Math.min(24,game.size*1.5)){
    let metric=openingCache.get(game);if(!metric){const initial=game.initial?.board?.filter(Boolean).length||0,actions=game.history.reduce((n,e)=>n+(e.type==='play'||e.type==='pass'?1:0),0);metric={moves:actions+initial,captured:game.captures[1]+game.captures[2]};openingCache.set(game,metric);}
    return metric.moves<limit&&metric.captured<Math.max(3,Math.floor(game.size/3));
  }
  function openingValue(game,index,analysis){
    if(!isOpening(game))return 0;
    const a=analysis||analyze(game.board,game.size),size=game.size,row=Math.floor(index/size),col=index%size,edge=Math.min(row,col,size-1-row,size-1-col),distance=Math.min(a.blackDistance[index],a.whiteDistance[index]);let value=edge===3?22:edge===2?20:edge===1?-4:edge===0?-14:10;
    if(isOpening(game)){const line=size===9?2:3,centers=[[line,line],[line,size-1-line],[size-1-line,line],[size-1-line,size-1-line]];let best=-Infinity;for(const [r,c]of centers){const d=Math.abs(row-r)+Math.abs(col-c),corner=r*size+c,occupied=Math.min(a.blackDistance[corner],a.whiteDistance[corner]);best=Math.max(best,30-Math.min(d,15)*6-Math.max(0,5-occupied)*12);}value+=best;value+=Math.min(distance,7)*4;if(distance<=1)value-=28;}return value;
  }
  function strategicValue(game,index,analysis){
    const a=analysis||analyze(game.board,game.size),f=globalFeatures(game.board,game.size,a),mine=game.turn===1?f.black:f.white,theirs=game.turn===1?f.white:f.black;
    let value=0;for(const n of a.near[index])if(!game.board[n])value+=(1-Math.abs(f.territory[n]))*2;
    const own=mine[index],enemy=theirs[index],distance=game.turn===1?a.blackDistance[index]:a.whiteDistance[index],seal=sealingValue(game,index,a,f);
    if(own>.65&&enemy<.08&&!seal)value-=24; // avoid filling already strongly supported space
    if(enemy>.7&&own<.12)value-=18; // unsupported deep invasion, not free territory
    if(own+enemy>.2&&Math.abs(own-enemy)<.2)value+=4;
    if(distance>4&&enemy>.35)value-=10;
    if(f.regionArea[index]>game.size*2)value+=Math.min(5,distance)*.7;
    const r=Math.floor(index/game.size),c=index%game.size,edge=Math.min(r,c,game.size-1-r,game.size-1-c);
    // A line preference is useful only while the surrounding region is open;
    // tactical fights and already enclosed territory do not inherit it.
    if(own+enemy<.35)value+=edge===2?5:edge===3?4:edge===1?-3:edge===0?-7:1;
    value+=seal*3;
    return value;
  }
  function sealingValue(game,index,analysis,features){
    const a=analysis||analyze(game.board,game.size),f=features||globalFeatures(game.board,game.size,a),own=a.near[index].filter(n=>game.board[n]===game.turn),empty=a.near[index].filter(n=>!game.board[n]);
    if(own.length<2||empty.length<2||f.regionArea[index]<=game.size*1.5||!own.some((n,k)=>own.slice(k+1).some(m=>a.at[n]===a.at[m])))return 0;
    const limit=Math.ceil(game.size*1.5),complete=new Set();let gain=0;
    for(const start of empty)if(!complete.has(start)){
      const stack=[start],points=[],visited=new Set([index,start]);let hostile=false,truncated=false;
      while(stack.length){const i=stack.pop();points.push(i);if(points.length>limit){truncated=true;break;}for(const n of a.near[i]){if(game.board[n]){if(game.board[n]!==game.turn)hostile=true;}else if(!visited.has(n)){visited.add(n);stack.push(n);}}}
      if(!truncated)points.forEach(i=>complete.add(i));
      if(!hostile&&!truncated&&points.length>=2)gain=Math.max(gain,points.length*.5);
    }
    return Math.min(12,gain);
  }
  return Object.freeze({analyze,inspect,evaluate,isOpening,openingValue,strategicValue,sealingValue,globalFeatures,neighbors});
});
