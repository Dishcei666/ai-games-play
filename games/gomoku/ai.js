/* Offline Gomoku engine. Search works on a private board and yields to the UI. */
(function(root) {
  'use strict';
  const rules = typeof module === 'object' && module.exports ? require('./engine.js') : root.GomokuEngine;
  const proofAPI = typeof module==='object'&&module.exports?require('./proof.js'):root.GomokuProof;
  const threatsAPI = typeof module==='object'&&module.exports?require('./threats.js'):root.GomokuThreats;
  const forcingAPI = typeof module==='object'&&module.exports?require('./forcing.js'):root.GomokuForcing;
  const BUDGET_POLICY=Object.freeze({vcf:.25,vct:.45,opponent:.55,defense:.65});
  const DIRS = [[1,0],[0,1],[1,1],[1,-1]], WIN = 100000000;
  const SHAPE_VALUES = [null,[0,2,12],[0,40,350],[0,300,6000],[0,25000,180000]];
  // Standard and expert share one search policy. Their human turn-clock
  // rules belong to the app and must not change the AI's strength.
  const TURN_BUDGET_MS = 15000;
  const STRONG_LEVEL = Object.freeze({ depth:10, width:14 });
  const LEVELS = {
    casual: { depth:2, width:6 },
    standard: STRONG_LEVEL,
    sharp: STRONG_LEVEL
  };
  // Short, position-matched opening variations; all eight symmetries are supported.
  const BOOK = [
    { name:'中心斜向展开', moves:[[0,0],[1,1],[0,1],[0,-1],[1,0]] },
    { name:'中心直向展开', moves:[[0,0],[0,1],[1,0],[-1,0],[1,1]] },
    { name:'隔点布局', moves:[[0,0],[0,2],[1,1],[1,0],[-1,1]] },
    { name:'浦月变化', moves:[[0,0],[1,0],[0,1],[-1,1],[1,-1]] },
    { name:'花月变化', moves:[[0,0],[1,1],[-1,1],[0,-1],[2,0]] },
    { name:'斜月变化', moves:[[0,0],[1,-1],[0,1],[-1,0],[1,1]] },
    { name:'长星变化', moves:[[0,0],[0,2],[-1,1],[1,-1],[1,0]] },
    { name:'峡月变化', moves:[[0,0],[2,0],[1,1],[-1,-1],[0,1]] }
  ];
  // Shared endgame threshold so the sidebar phase label always agrees with the engine phase.
  function isEndgame(empty,n){ return empty<=Math.max(12,n); }
  function createEngine() {
    const table = new Map(), MAX_CACHE = 30000;
    function clear(){ table.clear(); }
    async function search({ grid, piece, difficulty='standard', rule='freestyle', onProgress=()=>{}, cancelled=()=>false, useBook=true, useCache=true, maxDepth, maxNodes, budgetMs, openingIndex=0, diagnostics=false, forcingOptions={} }) {
      if(!['freestyle','renju'].includes(rule))throw new Error('不支持的五子棋规则');
      if(rule==='renju'&&!rules)throw new Error('禁手搜索需要加载共享规则引擎');
      if(maxNodes!==undefined&&(!Number.isSafeInteger(maxNodes)||maxNodes<0))throw new RangeError('节点上限无效');
      const nodeLimit=maxNodes??null;
      const board=grid.map(row=>row.slice()), n=board.length, center=Math.floor(n/2);
      const config=Object.hasOwn(LEVELS,difficulty)?LEVELS[difficulty]:LEVELS.standard;
      const fullStrength=config===STRONG_LEVEL;
      const start=performance.now(), budget=typeof budgetMs==='number'&&Number.isFinite(budgetMs)?Math.max(0,Math.min(TURN_BUDGET_MS,budgetMs)):TURN_BUDGET_MS;
      let lastYield=start, lastReport=start, nodes=0, tacticalNodes=0, hits=0, cutoffs=0, completed=0, candidateMoves=null, pointCacheHits=0;
      let vctNodes=0,opponentThreats=0,protectedCandidates=0,refutedCandidates=0,opponentThreat=null;
      let empty=board.flat().filter(x=>x===0).length;
      const endgame=isEndgame(empty,n), exhaustive=empty<=10;
      const target=Math.min(empty, maxDepth ?? (exhaustive?empty:config.depth+(endgame?1:0)));
      const phase=endgame?'残局':empty>=n*n-5?'开局':'中盘';
      const STOP=Symbol('timeout'), NODE_STOP=Symbol('node limit'), CANCEL=Symbol('cancel'), TACTIC_STOP=Symbol('tactical slice');
      const limitReason=error=>error===STOP?'deadline':error===NODE_STOP?'node-limit':error===TACTIC_STOP?'stage-deadline':null;
      let tacticalDeadline=Infinity;
      const forcingStages=[];
      let searchStage='prepare',attackDepth=0,certificateStatus='none';
      let opponentSearch=null,defenseSearch=null;
      const searchedRoots=new Map();
      const leafVcfEnabled=fullStrength&&forcingOptions.leafVcf===true;
      const splitThreeEvaluation=fullStrength&&forcingOptions.splitThreeEvaluation===true;
      const legalThreeOrdering=rule==='renju'&&forcingOptions.legalThreeOrdering!==false;
      const leafStats={attempts:0,proved:0,unknown:0,elapsedMs:0};
      const leafAllowance=Math.min(400,budget*.12);
      const inside=(r,c)=>r>=0&&r<n&&c>=0&&c<n;
      // Every ply, hypothetical reply and tactical continuation uses the same
      // shared rules. Cache only with the full board, never root-only legality.
      // A ternary-encoded row fits exactly in 31 binary bits (3^19 - 1 < 2^31).
      // Two UTF-16 code units per row give an exact, collision-free position
      // identity; speculative placement changes only those two code units.
      const rowWeights=Array.from({length:n},(_,index)=>3**index),rowCodes=board.map(row=>row.reduce((code,p,index)=>code+p*rowWeights[index],0));
      let positionKey=rowCodes.map(code=>String.fromCharCode(code&65535,code>>>16)).join('');
      const rootPositionKey=positionKey,rootAttackCandidates=new Map();
      const legality=new Map();
      function legal(r,c,p){
        if(!inside(r,c)||board[r][c])return false;
        if(rule!=='renju'||p!==1)return true;
        const key=`${positionKey}|${r*n+c}`;
        if(legality.has(key))return legality.get(key);
        const result=rules.analyzeMove(board,r,c,p,rule).legal;
        if(legality.size>=30000)legality.delete(legality.keys().next().value);
        legality.set(key,result);return result;
      }
      const nearby=new Int16Array(n*n);
      function updateNearby(r,c,delta){for(let dr=-2;dr<=2;dr++)for(let dc=-2;dc<=2;dc++)if(inside(r+dr,c+dc))nearby[(r+dr)*n+c+dc]+=delta;}
      for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(board[r][c])updateNearby(r,c,1);
      // Five-cell windows make broken-four checks exact without rescanning
      // every candidate after every speculative placement or rollback.
      const flat=Int8Array.from(board.flat()),windowsAt=Array.from({length:n*n},()=>[]),winningCounts=[null,new Int16Array(n*n),new Int16Array(n*n)];
      const pointScores=[null,new Float64Array(n*n).fill(NaN),new Float64Array(n*n).fill(NaN)],pointAffected=Array.from({length:n*n},()=>[]);
      // Five-cell windows and nonsaturated runs depend on at most four cells
      // in each direction. More distant contiguous runs already score WIN.
      // Initial stones are never removed by search: only initially empty points
      // can be queried or changed. Avoid building occupied-point lists in endgames.
      for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(!board[r][c]){
        const affected=new Set();for(const[dr,dc]of DIRS)for(let step=-4;step<=4;step++)if(inside(r+dr*step,c+dc*step)&&!board[r+dr*step][c+dc*step])affected.add((r+dr*step)*n+c+dc*step);
        pointAffected[r*n+c]=[...affected];
      }
      let windowBalance=0;
      const fourBuilders=[0,0,0], winningWindows=[0,0,0];
      let forcedReplySkips=0;
      const rootRanks=diagnostics?new Map():null;
      const windowValues=[0,0,8,120,3000,0];
      function windowValue(window){
        if(window.black&&window.white)return 0;
        return window.black?windowValues[window.black]*(piece===1?1:-1):windowValues[window.white]*(piece===2?1:-1);
      }
      function changeThreat(window,delta){
        if(window.black===3&&window.white===0)fourBuilders[1]+=delta;
        if(window.white===3&&window.black===0)fourBuilders[2]+=delta;
        const p=window.black===4&&window.white===0?1:window.white===4&&window.black===0?2:0;if(!p)return;
        winningWindows[p]+=delta;
        for(const index of window.cells)if(flat[index]===0){winningCounts[p][index]+=delta;break;}
      }
      for(const[dr,dc]of DIRS)for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(inside(r+dr*4,c+dc*4)){
        const window={cells:Array.from({length:5},(_,i)=>(r+dr*i)*n+c+dc*i),black:0,white:0};
        for(const index of window.cells){const p=flat[index];if(p===1)window.black++;if(p===2)window.white++;windowsAt[index].push(window);}
        changeThreat(window,1);windowBalance+=windowValue(window);
      }
      // Retain the existing static evaluation exactly, but update only the
      // four complete lines through a changed cell instead of every leaf board.
      const evaluationLines=[],evaluationAt=Array.from({length:n*n},()=>[]),lineScores=[];
      let directionalBalance=0;
      function scoreLine(cells){
        let value=0;
        for(let i=0;i<cells.length;){
          const p=flat[cells[i]];if(!p){i++;continue;}
          const first=i;while(i<cells.length&&flat[cells[i]]===p)i++;
          const open=Number(first>0&&!flat[cells[first-1]])+Number(i<cells.length&&!flat[cells[i]]);
          const count=i-first;
          let local=lineValue(count,open);
          // An isolated single plus a pair can make an open four in one move.
          // Count the shape at its left run, with a single gap and two open ends.
          if(splitThreeEvaluation&&open===2&&count<=2){
            const end=i+4-count;
            const tailIsOwn=count===2?flat[cells[i+1]]===p:flat[cells[i+1]]===p&&flat[cells[i+2]]===p;
            if(tailIsOwn&&end<cells.length&&flat[cells[end]]===0&&
                (rule!=='renju'||p!==1||(flat[cells[first-2]]!==p&&flat[cells[end+1]]!==p)))local+=700;
          }
          value+=(p===piece?1:-1)*local;
        }
        return value;
      }
      for(const[dr,dc]of DIRS)for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(!inside(r-dr,c-dc)){
        const cells=[];for(let y=r,x=c;inside(y,x);y+=dr,x+=dc)cells.push(y*n+x);
        const id=evaluationLines.length;evaluationLines.push(cells);for(const index of cells)evaluationAt[index].push(id);
        const value=scoreLine(cells);lineScores.push(value);directionalBalance+=value;
      }
      // The threat classifier probes legality and wins on the board, then
      // rolls every probe back before asking for candidate scores.
      function placeOnBoard(r,c,p){
        const old=board[r][c];
        board[r][c]=p;
        rowCodes[r]+=(p-old)*rowWeights[c];
        positionKey=positionKey.slice(0,r*2)+String.fromCharCode(rowCodes[r]&65535,rowCodes[r]>>>16)+positionKey.slice(r*2+2);
      }
      function place(r,c,p){
        const index=r*n+c,old=flat[index],windows=windowsAt[index];
        for(const affected of pointAffected[index]){pointScores[1][affected]=NaN;pointScores[2][affected]=NaN;}
        for(const id of evaluationAt[index])directionalBalance-=lineScores[id];
        for(const window of windows){changeThreat(window,-1);windowBalance-=windowValue(window);}
        if(!old&&p)updateNearby(r,c,1);else if(old&&!p)updateNearby(r,c,-1);placeOnBoard(r,c,p);flat[index]=p;
        for(const window of windows){if(old===1)window.black--;if(old===2)window.white--;if(p===1)window.black++;if(p===2)window.white++;changeThreat(window,1);windowBalance+=windowValue(window);}
        for(const id of evaluationAt[index]){lineScores[id]=scoreLine(evaluationLines[id]);directionalBalance+=lineScores[id];}
      }
      const snapshot=(extra={})=>({
        nodes:nodes+tacticalNodes,searchNodes:nodes,tacticalNodes,vctNodes,
        opponentThreats,protectedCandidates,refutedCandidates,
        cacheHits:hits,cutoffs,pointCacheHits,
        depth:completed,targetDepth:target,budgetMs:budget,nodeLimit,rule,
        searchStage,attackDepth,certificateStatus,
        leafVcf:{enabled:leafVcfEnabled,...leafStats},
        forcingStages:forcingStages.map(stage=>({...stage})),
        forcingCacheHits:forcing.metrics().cacheHits,
        elapsed:Math.round(performance.now()-start),phase,
        ...(diagnostics?{
          staticScore:evaluate(), forcedReplySkips,
          rootRanks:Array.from(rootRanks.values()),
          tacticalCandidates:[...rootAttackCandidates.values()].map(move=>({...move})),
          ...(candidateMoves?{candidateMoves:candidateMoves.map(move=>({...move}))}:{})
        }:{}),
        ...(opponentSearch?{opponentSearch:{
          ...opponentSearch,
          excludedRoots:opponentSearch.excludedRoots.map(move=>({...move})),
          searchedRoots:[...searchedRoots.values()].map(move=>({...move}))
        }}:{}),
        ...(defenseSearch?{defenseSearch:{...defenseSearch}}:{}),
        ...(opponentThreat?{opponentThreat}:{}),...extra
      });
      function winAt(r,c,p) {
        if(rule==='renju')return Boolean(rules.winningLine(board,r,c,p,rule)?.length);
        return DIRS.some(([dr,dc])=>{let count=1;for(const sign of [-1,1]){let y=r+dr*sign,x=c+dc*sign;while(inside(y,x)&&board[y][x]===p){count++;y+=dr*sign;x+=dc*sign;}}return count>=5;});
      }
      function lineValue(count,open){
        if(count>=5)return WIN;
        if(!open)return 0;
        return SHAPE_VALUES[count]?.[open] || 0;
      }
      function pointValue(r,c,p) {
        const index=r*n+c;
        if(!Number.isNaN(pointScores[p][index])){pointCacheHits++;return pointScores[p][index];}
        return pointScores[p][index]=computePointValue(r,c,p);
      }
      function computePointValue(r,c,p) {
        let value=0;
        for(const [dr,dc] of DIRS){let count=1,open=0;for(const sign of [-1,1]){let y=r+dr*sign,x=c+dc*sign;while(inside(y,x)&&board[y][x]===p){count++;y+=dr*sign;x+=dc*sign;}if(inside(y,x)&&!board[y][x])open++;}value+=lineValue(count,open);}
        if(value>=WIN)return value;
        // A split four such as XX_XX is forcing even when its consecutive
        // segment is only two. Count distinct winning replies, not overlapping
        // windows of the same reply, before pruning the candidate list.
        const index=r*n+c,replies=new Set();let development=0;
        for(const window of windowsAt[index]){
          const own=p===1?window.black:window.white,other=p===1?window.white:window.black;
          if(other)continue;
          if(own===3){for(const cell of window.cells)if(cell!==index&&!flat[cell])replies.add(cell);}
          else if(own===2)development+=40;
        }
        value+=replies.size>1?180000:replies.size?25000:development;
        return value;
      }
      function evaluate(){
        const value=windowBalance+directionalBalance;
        return Math.max(-WIN/2,Math.min(WIN/2,value));
      }
      function developmentValue(r,c,p){
        let directions=0;
        for(const [dr,dc]of DIRS){
          let builder=false;
          // An open six-cell segment with three occupied middle cells after
          // this move has an open-four continuation, including X_XX/XX_X.
          for(let offset=-4;offset<=-1&&!builder;offset++){
            const y=r+offset*dr,x=c+offset*dc,ey=y+5*dr,ex=x+5*dc;
            if(!inside(y,x)||!inside(ey,ex)||board[y][x]||board[ey][ex])continue;
            let own=0,blocked=false;
            for(let i=1;i<=4;i++){const q=board[y+i*dr][x+i*dc];if(q===p)own++;else if(q)blocked=true;}
            if(!blocked&&own===2)builder=true;
          }
          if(builder)directions++;
        }
        // For black under Renju, a geometric three may have no legal open-four
        // continuation or legal winning endpoints. Only count rule-aware threes.
        if(directions&&legalThreeOrdering&&p===1)directions=threats.classifyMove({r,c},p).threes.length;
        return directions>1?8000:directions?1200:0;
      }
      function movesFor(p,rootPlanning=false){
        const available=[];
        for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(!board[r][c]){
          if((exhaustive||nearby[r*n+c])&&legal(r,c,p))available.push({r,c});
        }
        if(!available.length&&empty!==n*n)for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(legal(r,c,p))available.push({r,c});
        if(empty===n*n)return [{r:center,c:center,attack:0,defense:0,score:0}];
        const ranked=available.map(m=>{
          const plan=rootPlanning?developmentValue(m.r,m.c,p):0,enemyPlan=rootPlanning&&legal(m.r,m.c,3-p)?developmentValue(m.r,m.c,3-p):0;
          return {...m,attack:pointValue(m.r,m.c,p)+plan,defense:legal(m.r,m.c,3-p)?pointValue(m.r,m.c,3-p)+enemyPlan:0,critical:rootPlanning&&fullStrength&&(plan>=8000||enemyPlan>=8000)};
        });
        // Forced moves are detected before the candidate-width limit, including broken fours.
        const wins=ranked.filter(m=>m.attack>=WIN);
        const blocks=ranked.filter(m=>m.defense>=WIN);
        const choices=wins.length?wins:blocks.length?blocks:ranked;
        choices.forEach(m=>m.score=m.attack+m.defense*.95+center-Math.max(Math.abs(m.r-center),Math.abs(m.c-center)));
        choices.sort((a,b)=>b.score-a.score||a.r-b.r||a.c-b.c);
        if(rootPlanning&&rootRanks)choices.forEach(({r,c},i)=>rootRanks.set(r*n+c,{r,c,rank:i+1}));
        const selected=choices.slice(0,exhaustive||wins.length||blocks.length?choices.length:config.width);
        // Preserve forcing-fork starts and compound quiet threats at the root,
        // even if attractive but unrelated moves crowd out the ordinary width.
        if(rootPlanning&&fullStrength&&!wins.length&&!blocks.length)for(const move of choices)if((move.critical||move.attack>=180000||move.defense>=180000)&&!selected.includes(move))selected.push(move);
        return selected;
      }
      function immediateWinningMoves(p){
        if(!winningWindows[p])return [];
        const out=[];for(let index=0;index<n*n;index++)if(winningCounts[p][index]>0){const r=Math.floor(index/n),c=index%n;if(legal(r,c,p)&&(rule!=='renju'||p!==1||rules.analyzeMove(board,r,c,p,rule).winningCells.length))out.push({r,c});}return out;
      }
      // Every four or five needs an unblocked five-cell window containing
      // this point and at least three existing stones. A true three lies
      // inside an open six-cell segment, which also supplies a five-cell
      // window containing the point and its two existing stones.
      function mayAttack(r,c,p,includeThrees){
        const minimum=includeThrees?2:3;
        return windowsAt[r*n+c].some(window=>p===1
          ? window.black>=minimum&&window.white===0
          : window.white>=minimum&&window.black===0);
      }
      const threats=threatsAPI.createThreatGenerator({
        board,legal,place:forcingOptions.geometryOnly===false?place:placeOnBoard,winAt,checkpoint,rank:(m,p)=>pointValue(m.r,m.c,p),
        mayAttack:forcingOptions.windowPrefilter===false?undefined:mayAttack
      });
      function claimNode(kind){
        if(nodeLimit!==null&&nodes+tacticalNodes>=nodeLimit)throw NODE_STOP;
        if(kind==='search')nodes++;
        else{tacticalNodes++;if(kind==='vct')vctNodes++;}
      }
      const forcing=forcingAPI.createForcingSearch({board,legal,place,winAt,checkpoint,pointValue,rule,threats,immediateWinningMoves,cache:forcingOptions.cache!==false,
        positionKey:()=>positionKey,empty:()=>empty,changeEmpty:delta=>{empty+=delta;},visit:vct=>claimNode(vct?'vct':'tactical'),
        onIteration:info=>{attackDepth=info.attackDepth;},
        onAttacks:(p,moves)=>{if(diagnostics&&p===piece&&positionKey===rootPositionKey)for(const {r,c}of moves)rootAttackCandidates.set(r*n+c,{r,c});},
        isLimit:error=>Boolean(limitReason(error)),limitReason});
      async function forcingStage(fraction,label,attacker,run){
        const began=performance.now();
        const entry={stage:label,status:'running',reason:null,depth:0,completedDepth:0,nodes:0};
        forcingStages.push(entry);
        tacticalDeadline=start+budget*fraction;
        try{
          await checkpoint();
          const result=await run();
          Object.assign(entry,{status:result.status,reason:result.reason,depth:result.depth,completedDepth:result.completedDepth,nodes:result.nodes,cacheHits:result.cacheHits});
          if(result.status!=='proved')return null;
          const beganVerification=performance.now();
          try{
            entry.verification=await proofAPI.inspectForcedLineAsync(board,attacker,result.proof,{rule,maxDepth:result.depth,maxNodes:100000,deadline:tacticalDeadline,now:()=>performance.now(),checkpoint,cancelled});
          }catch(error){
            const reason=limitReason(error);
            if(!reason)throw error;
            entry.verification={status:'unknown',reason};
          }finally{entry.verificationMs=performance.now()-beganVerification;}
          certificateStatus=entry.verification.status;
          if(certificateStatus==='proved')return result;
          entry.status='unknown';entry.reason='verification-'+entry.verification.reason;
          return null;
        }catch(error){
          const reason=limitReason(error);
          if(!reason)throw error;
          entry.status='unknown';entry.reason=reason;
          return null;
        }finally{
          const ended=performance.now();
          entry.elapsed=Math.round(ended-start);entry.durationMs=ended-began;
          tacticalDeadline=Infinity;
        }
      }
      async function leafVcf(p){
        // An unblocked five-cell window containing three stones is necessary
        // to create a four. This counter is maintained by place()/rollback.
        if(!leafVcfEnabled||!fourBuilders[p]||leafStats.elapsedMs>=leafAllowance)return null;
        const began=performance.now(),previous=tacticalDeadline;
        searchStage='leaf-vcf';leafStats.attempts++;
        tacticalDeadline=Math.min(previous,start+budget,began+15,began+leafAllowance-leafStats.elapsedMs);
        try{
          const result=await forcing.deepenVcf(p,{maxDepth:4,maxNodes:128});
          if(result.status==='unknown'){leafStats.unknown++;return null;}
          if(result.status!=='proved')return null;
          const checked=await proofAPI.inspectForcedLineAsync(board,p,result.proof,{rule,maxDepth:result.depth,maxNodes:4000,deadline:tacticalDeadline,checkpoint,cancelled});
          if(checked.status!=='proved'){leafStats.unknown++;return null;}
          leafStats.proved++;
          return p===piece?WIN:-WIN;
        }catch(error){
          if(error!==TACTIC_STOP)throw error;
          leafStats.unknown++;return null;
        }finally{
          leafStats.elapsedMs+=performance.now()-began;
          tacticalDeadline=previous;searchStage='search';attackDepth=0;
        }
      }
      function protectProofMoves(proof,candidates){
        const points=new Map();
        function collect(node){
          if(!node)return;
          // A later compulsory block can also be a useful preemptive move.
          // Quiet AND branches enumerate the whole board, so their reply
          // points are not all treated as protected candidates.
          for(const move of [node.move,node.reply,...(node.winningPoints||[])])if(move&&legal(move.r,move.c,piece))points.set(move.r*n+move.c,move);
          collect(node.child);collect(node.pass);for(const edge of node.replies||[])collect(edge.child);
        }
        collect(proof);
        for(const point of points.values())if(!candidates.some(move=>move.r===point.r&&move.c===point.c)){
          const attack=pointValue(point.r,point.c,piece)+developmentValue(point.r,point.c,piece),defense=legal(point.r,point.c,3-piece)?pointValue(point.r,point.c,3-piece)+developmentValue(point.r,point.c,3-piece):0;
          candidates.push({...point,attack,defense,score:attack+defense*.95,critical:true});protectedCandidates++;
        }
      }
      function bookMove(){
        const count=n*n-empty;
        if(count===0&&piece===1)return {r:center,c:center,name:'天元起手'};
        const start=openingIndex%BOOK.length;
        for(let offset=0;offset<BOOK.length;offset++){
          const entry=BOOK[(start+offset)%BOOK.length];
          for(let symmetry=openingIndex%8;symmetry<openingIndex%8+8;symmetry++){
          if(count>=entry.moves.length||piece!==count%2+1)continue;
          const transformed=entry.moves.map(([a,b])=>{if(symmetry>=4)b=-b;for(let i=0;i<symmetry%4;i++)[a,b]=[b,-a];return {r:center+a,c:center+b};});
          if(transformed.slice(0,count).every((m,i)=>inside(m.r,m.c)&&board[m.r][m.c]===i%2+1)){
            const next=transformed[count];if(legal(next.r,next.c,piece))return {...next,name:entry.name};
          }
          }
        }
        return null;
      }
      async function checkpoint(){
        if(cancelled())throw CANCEL;
        let now=performance.now();
        if(now-lastYield>=12){
          if(now-lastReport>=80){
            const labels={prepare:'准备候选',vcf:'VCF 强制搜索',vct:'VCT 全防守搜索',opponent:'对手威胁检测',defense:'候选防守验真',search:'普通搜索','leaf-vcf':'叶端 VCF'};
            const detail=searchStage==='search'?`正在计算第 ${completed+1} 层`:`当前 ${attackDepth} 次进攻`;
            onProgress(snapshot({source:'SEARCH',message:`${labels[searchStage]} · ${detail} · 已用 ${((now-start)/1000).toFixed(1)} 秒`}));lastReport=now;
          }
          await new Promise(resolve=>setTimeout(resolve,0));lastYield=performance.now();
          if(cancelled())throw CANCEL;
        }
        if(performance.now()-start>=budget)throw STOP;
        if(performance.now()>=tacticalDeadline)throw TACTIC_STOP;
      }
      // Minimax with Alpha-Beta. Cache entries distinguish exact values from bounds.
      async function minimax(depth,alpha,beta,p,last,threatDepth=0){
        await checkpoint();claimNode('search');
        if(last&&winAt(last.r,last.c,3-p))return 3-p===piece?WIN:-WIN;
        if(!empty)return 0;
        const key=`${rule}|${n}|${piece}|${p}|${config.width}|${exhaustive}|${threatDepth}|${leafVcfEnabled}|${splitThreeEvaluation}|${positionKey}`;
        const alpha0=alpha,beta0=beta,cached=useCache?table.get(key):null;
        if(cached&&cached.depth>=depth){hits++;if(cached.flag==='EXACT')return cached.score;if(cached.flag==='LOWER')alpha=Math.max(alpha,cached.score);else beta=Math.min(beta,cached.score);if(alpha>=beta)return cached.score;}
        let best,bestMove=null;
        if(!depth){
          const wins=immediateWinningMoves(p),blocks=wins.length?[]:immediateWinningMoves(3-p);
          if(wins.length)best=p===piece?WIN:-WIN;
          else if(blocks.length>1)best=p===piece?-WIN:WIN;
          else if(blocks.length===1&&!legal(blocks[0].r,blocks[0].c,p))best=p===piece?-WIN:WIN;
          else if(blocks.length===1&&threatDepth<(fullStrength?6:4)){
            const move=blocks[0];place(move.r,move.c,p);empty--;
            try{best=await minimax(0,alpha,beta,3-p,move,threatDepth+1);}finally{place(move.r,move.c,0);empty++;}
          }else best=(await leafVcf(p))??evaluate();
        }
        else {
          best=p===piece?-Infinity:Infinity;
          // When only one legal block exists, ordering all other empty points
          // cannot change the reply. Always give an immediate counterwin priority.
          let moves;
          if(forcingOptions.forcedReplies!==false && winningWindows[3-p] && !immediateWinningMoves(p).length){
            const blocks=immediateWinningMoves(3-p);
            if(blocks.length===1 && legal(blocks[0].r,blocks[0].c,p)){
              moves=blocks;
              forcedReplySkips++;
            }
          }
          if(!moves)moves=movesFor(p);
          const preferred=cached&&cached.move;
          // A Renju black player with no legal placement must pass. Search
          // depth counts placements, so passing spends no depth: otherwise an
          // exhaustive last-cell draw could be reported as a solved win/loss.
          if(!moves.length)return rule==='renju'&&p===1?minimax(depth,alpha,beta,2,null,threatDepth):(p===piece?-WIN:WIN);
          if(preferred)moves.sort((a,b)=>Number(b.r===preferred.r&&b.c===preferred.c)-Number(a.r===preferred.r&&a.c===preferred.c));
          for(const move of moves){
            place(move.r,move.c,p);empty--;let value;
            try{value=await minimax(depth-1,alpha,beta,3-p,move);}finally{place(move.r,move.c,0);empty++;}
            if(p===piece){if(value>best){best=value;bestMove=move;}alpha=Math.max(alpha,best);}else{if(value<best){best=value;bestMove=move;}beta=Math.min(beta,best);}
            if(alpha>=beta){cutoffs++;break;}
          }
        }
        if(useCache){if(table.size>=MAX_CACHE)table.delete(table.keys().next().value);table.set(key,{score:best,depth,move:bestMove,flag:best<=alpha0?'UPPER':best>=beta0?'LOWER':'EXACT'});}
        return best;
      }
      if(cancelled())return null;
      // A real task boundary lets file:// fallback paint and process cancellation
      // before even the initial candidate scan; inner search yields about every 12ms.
      await new Promise(resolve=>setTimeout(resolve,0));
      if(cancelled())return null;
      if(!empty)return snapshot({move:null,source:'DRAW',stopReason:'draw',message:'棋盘已满，和棋'});
      // Do not allow an opening entry to override an immediate win or defense.
      let candidates=movesFor(piece,true);
      protectedCandidates=candidates.filter(move=>move.critical).length;
      // Optional benchmark evidence: report the actual pruned root list without
      // exposing evaluator scores or changing move generation/search ordering.
      if(diagnostics)candidateMoves=candidates.map(({r,c})=>({r,c}));
      let best=candidates[0],score=null;
      if(!best)return snapshot({move:null,source:'NO_LEGAL_MOVE',stopReason:'no-legal-move',message:'没有符合当前规则的合法落点'});
      const wins=immediateWinningMoves(piece);
      if(wins.length){
        const move=candidates.find(candidate=>wins.some(win=>win.r===candidate.r&&win.c===candidate.c))??wins[0];
        return snapshot({move,score:WIN,source:'TACTIC',stopReason:'immediate-win',message:'发现一步五连，直接取胜'});
      }
      // A point can win for the attacker yet be forbidden to the defender.
      // Count the attacker's wins before checking whether a block is legal.
      const blocks=immediateWinningMoves(3-piece);
      if(blocks.length>1)return snapshot({move:best,score:-WIN,source:'TACTIC',stopReason:'immediate-loss',message:'对手有多个成五点，单手无法全部封堵'});
      if(blocks.length===1){
        const {r,c}=blocks[0];
        if(!legal(r,c,piece))return snapshot({move:best,score:-WIN,source:'TACTIC',stopReason:'forbidden-defense',message:'对手唯一成五点是我方禁手，无法封堵'});
        const move=candidates.find(candidate=>candidate.r===r&&candidate.c===c)??blocks[0];
        return snapshot({move,source:'TACTIC',stopReason:'immediate-defense',message:'封堵对手的一步五连'});
      }
      const vcfDepth=fullStrength?(forcingOptions.vcfMaxDepth??16):0;
      let stopReason='depth-limit';
      try{
        if(vcfDepth){
          searchStage='vcf';
          const vcf=await forcingStage(BUDGET_POLICY.vcf,'vcf',piece,()=>forcing.deepenVcf(piece,{maxDepth:vcfDepth}));
          if(vcf)return snapshot({move:vcf.move,forcedLine:vcf.proof,tacticalDepth:vcf.depth,source:vcf.type,stopReason:'verified-forcing-line',message:vcf.type==='VCF'?`VCF 战术前置 · ${vcf.depth} 次进攻强制线`:'VCT 战术前置 · 制造双重威胁'});
        }
        if(fullStrength&&budget>=300&&!exhaustive){
          searchStage='vct';
          const vct=await forcingStage(BUDGET_POLICY.vct,'vct',piece,()=>forcing.proveVct(piece,{maxDepth:forcingOptions.vctMaxDepth??3}));
          if(vct)return snapshot({move:vct.move,forcedLine:vct.proof,tacticalDepth:vct.depth,source:'VCT',stopReason:'verified-forcing-line',message:`VCT 递归搜索 · 已验证 ${vct.depth} 次进攻的全部防守`});
          searchStage='opponent';
          const attacker=3-piece,opponentDepth=forcingOptions.opponentVctMaxDepth??3,rootCap=3;
          const beganOpponent=performance.now();
          const excludedRoots=[];
          const onRootVisit=({r,c})=>searchedRoots.set(r*n+c,{r,c});
          const dangerLines=[];
          opponentSearch={completed:false,completedScope:'remaining-vct-roots',stopReason:'running',lastStatus:'running',excludedRoots,maxRoots:rootCap,vcfMaxDepth:8,vctMaxDepth:opponentDepth};
          function acceptThreat(threat){
            if(!threat)return;
            dangerLines.push(threat);
            excludedRoots.push({r:threat.move.r,c:threat.move.c});
          }
          acceptThreat(await forcingStage(BUDGET_POLICY.opponent,'opponent-vcf',attacker,()=>forcing.deepenVcf(attacker,{maxDepth:8,onRootVisit})));
          const vcfStatus=forcingStages.at(-1).status;
          // The deeper VCF lane stops after its first proof. Only the remaining
          // VCT roots are enumerated, up to the shared certificate count cap.
          while(dangerLines.length<rootCap){
            const stage=dangerLines.length?'opponent-vct-alternative':'opponent-vct';
            const next=await forcingStage(BUDGET_POLICY.opponent,stage,attacker,()=>forcing.proveVct(attacker,{maxDepth:opponentDepth,excludeRoots:excludedRoots,onRootVisit}));
            if(!next)break;
            acceptThreat(next);
          }
          const last=forcingStages.at(-1),endedOpponent=performance.now();
          opponentSearch.lastStatus=last.status;
          opponentSearch.completed=last.status==='refuted';
          opponentSearch.stopReason=dangerLines.length===rootCap?'root-cap':opponentSearch.completed?'bounded-vct-complete':last.reason;
          opponentSearch.vcfStatus=vcfStatus;
          opponentSearch.elapsedMs=endedOpponent-beganOpponent;
          opponentSearch.remainingBudgetMs=Math.max(0,start+budget-endedOpponent);
          opponentSearch.remainingStageBudgetMs=Math.max(0,start+budget*BUDGET_POLICY.opponent-endedOpponent);
          if(dangerLines.length){
            const [threat]=dangerLines;
            opponentThreats=dangerLines.length;opponentThreat={attacker:3-piece,type:threat.type,proof:threat.proof,additionalProofs:dangerLines.slice(1).map(line=>line.proof)};
            for(const line of dangerLines)protectProofMoves(line.proof,candidates);
            const refuted=new Set();
            searchStage='defense';
            const beganDefense=performance.now();
            defenseSearch={checkedCandidates:0,totalCandidates:candidates.length,completed:false,stopReason:'running'};
            tacticalDeadline=start+budget*BUDGET_POLICY.defense;
            try{
              for(const move of candidates){
                await checkpoint();place(move.r,move.c,piece);empty--;
                try{for(const line of dangerLines)if(await forcing.replayThreat(line.proof,3-piece)){refuted.add(move);break;}}finally{place(move.r,move.c,0);empty++;}
                defenseSearch.checkedCandidates++;
              }
              defenseSearch.completed=true;defenseSearch.stopReason='candidate-list-complete';
            }catch(error){
              const reason=limitReason(error);
              if(!reason)throw error;
              defenseSearch.stopReason=reason;
            }finally{
              defenseSearch.elapsedMs=performance.now()-beganDefense;
              tacticalDeadline=Infinity;
            }
            // Taking one endpoint of a proved fork invalidates that certificate.
            // The other endpoint can still start a different forcing continuation.
            const survivors=candidates.filter(move=>!refuted.has(move));
            const needsReview=move=>dangerLines.length===rootCap||dangerLines.some(line=>
              line.proof.winningPoints?.some(point=>point.r===move.r&&point.c===move.c));
            const reviewMoves=survivors.filter(needsReview).slice(0,6);
            if(diagnostics){
              defenseSearch.replayRefuted=Array.from(refuted,({r,c})=>({r,c}));
              defenseSearch.reviewQueue=reviewMoves.map(({r,c})=>({r,c}));
            }
            if(forcingOptions.defenseVcf!==false&&defenseSearch.completed&&survivors.length>1&&reviewMoves.length){
              const audit={attempts:0,verified:0,unknown:0};
              defenseSearch.freshVcf=audit;
              if(diagnostics)audit.results=[];
              tacticalDeadline=Math.min(start+budget*BUDGET_POLICY.defense,performance.now()+Math.min(100,budget*.05));
              try{
                for(const move of reviewMoves){
                  await checkpoint();
                  place(move.r,move.c,piece);empty--;
                  try{
                    if(!fourBuilders[attacker])continue;
                    audit.attempts++;
                    const line=await forcing.deepenVcf(attacker,{maxDepth:4,maxNodes:256});
                    const record=diagnostics?{r:move.r,c:move.c,status:line.status==='proved'?'unverified':line.status,reason:line.reason}:null;
                    if(record)audit.results.push(record);
                    if(line.status==='unknown'){audit.unknown++;continue;}
                    if(line.status!=='proved')continue;
                    const proof=await proofAPI.inspectForcedLineAsync(board,attacker,line.proof,{rule,maxDepth:line.depth,maxNodes:8000,deadline:tacticalDeadline,now:()=>performance.now(),checkpoint,cancelled});
                    if(record){record.status=proof.status;record.reason=proof.reason;}
                    if(proof.status==='proved'){refuted.add(move);audit.verified++;}
                    else if(proof.status==='unknown')audit.unknown++;
                  }finally{place(move.r,move.c,0);empty++;}
                }
              }catch(error){
                if(!limitReason(error))throw error;
                audit.stopReason=limitReason(error);
              }finally{tacticalDeadline=Infinity;}
              defenseSearch.elapsedMs=performance.now()-beganDefense;
            }
            refutedCandidates=refuted.size;
            // Only certified losses are removed. Unchecked/unproved candidates
            // remain unknown, never labelled safe or a forced draw.
            const remaining=candidates.filter(move=>!refuted.has(move));
            if(remaining.length)candidates=remaining;
            best=candidates[0];
          }
        }
        if(diagnostics)candidateMoves=candidates.map(({r,c})=>({r,c}));
        searchStage='search';attackDepth=0;
        const opening=useBook?bookMove():null;
        if(opening)return snapshot({move:opening,source:'BOOK',stopReason:'opening-book',message:`开局库 · ${opening.name}`});
        for(let depth=1;depth<=target;depth++){
          let iterationBest=best,iterationScore=-Infinity,alpha=-Infinity;
          const ordered=[best,...candidates.filter(m=>m!==best)];
          for(const move of ordered){
            place(move.r,move.c,piece);empty--;let value;
            try{value=await minimax(depth-1,alpha,Infinity,3-piece,move);}finally{place(move.r,move.c,0);empty++;}
            if(value>iterationScore){iterationScore=value;iterationBest=move;}alpha=Math.max(alpha,value);
          }
          best=iterationBest;score=iterationScore;completed=depth;
          onProgress(snapshot({move:best,score,source:'SEARCH',message:`${phase} · 已完成 ${depth} 层搜索`}));
          // Heuristic candidate pruning is not a proof of a forced win outside exhaustive endgames.
          if(Math.abs(score)>=WIN){stopReason='bounded-score';break;}
        }
      }catch(error){
        if(error===CANCEL)return null;
        if(error!==STOP&&error!==NODE_STOP)throw error;
        stopReason=limitReason(error);
      }
      if(cancelled())return null;
      const solved=exhaustive&&(completed===empty||Math.abs(score)>=WIN);
      let message=solved?(score===0?'残局穷举：可守和':score>0?'残局穷举：可获胜':'残局穷举：对手可获胜'):
        completed?`${phase} · 已完成 ${completed} 层${completed<target?'（预算内）':''}`:`${stopReason==='node-limit'?'节点上限':'搜索预算'}到达，采用候选点评估`;
      if(!solved&&score!==null&&Math.abs(score)>=WIN)message+=' · 候选分支中发现强制胜负线';
      return snapshot({move:best,score,source:'SEARCH',stopReason,solved,message});
    }
    return {search,clear};
  }
  const api={createEngine,isEndgame,BUDGET_POLICY,verifyForcedLine:proofAPI.verifyForcedLine,inspectForcedLine:proofAPI.inspectForcedLine};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.NovaEngine=api;
})(globalThis);
