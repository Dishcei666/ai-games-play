(function (root, factory) {
  'use strict';
  const engine = typeof module === 'object' && module.exports ? require('./engine.js') : root.XiangqiEngine;
  const scriptURL = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : null;
  const api = factory(engine, scriptURL);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.XiangqiAI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E, scriptURL) {
  'use strict';
  const VALUE = { K: 100000, R: 900, C: 450, H: 420, E: 200, A: 200, P: 100 };
  const STRONG_LEVEL = Object.freeze({ depth: 8, time: 10000, nodes: 800000, quiet: 3 });
  const LEVELS = Object.freeze({ easy: { depth: 1, time: 90, nodes: 3000, quiet: 1 }, medium: STRONG_LEVEL, hard: STRONG_LEVEL });
  const MATE = 1000000, STOP = Symbol('search budget'), CANCEL = Symbol('search cancelled');
  const TT_CAPACITY = 50000;
  // 置换表中的将杀分按“距当前节点的步数”存储，取出时再平移回当前 ply，避免跨层命中虚报将杀距离。
  const mateStore = (score, ply) => score > MATE - 1000 ? score + ply : score < -MATE + 1000 ? score - ply : score;
  const mateLoad = (score, ply) => score > MATE - 1000 ? score - ply : score < -MATE + 1000 ? score + ply : score;
  const now = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
  // 每16ms让出宏任务，保持菜单、暂停和取消响应，不增加搜索总预算。
  const YIELD_INTERVAL_MS = 16;
  const pauseTask = () => new Promise(resolve => setTimeout(resolve, 0));
  const other = side => side === 'red' ? 'black' : 'red';
  const sideOf = piece => piece && (piece[0] === 'r' ? 'red' : 'black');
  const makeBoard = (board, move) => { const next = board.slice(); next[move.to] = next[move.from]; next[move.from] = null; return next; };
  const ROW=Array.from({length:90},(_,i)=>Math.floor(i/9)),COL=Array.from({length:90},(_,i)=>i%9);
  const inside=(r,c)=>r>=0&&r<10&&c>=0&&c<9;
  const palace=(r,c,side)=>c>=3&&c<=5&&(side==='red'?r>=7:r<=2);
  function influence(board,side){
    const count=new Uint8Array(90),least=new Int32Array(90);least.fill(100001);let mobility=0,majors=0;
    const hit=(to,piece)=>{count[to]++;least[to]=Math.min(least[to],VALUE[piece[1]]);};
    for(let from=0;from<90;from++){
      const piece=board[from];if(sideOf(piece)!==side)continue;
      const kind=piece[1],r=ROW[from],c=COL[from];
      if('RHC'.includes(kind))majors++;
      if(kind==='R'||kind==='C'){
        for(const[dr,dc]of[[-1,0],[1,0],[0,-1],[0,1]]){
          let screen=false;
          for(let nr=r+dr,nc=c+dc;inside(nr,nc);nr+=dr,nc+=dc){
            const to=nr*9+nc,target=board[to];
            if(kind==='R'){hit(to,piece);if(!target||sideOf(target)!==side)mobility+=2;if(target)break;}
            else if(!screen){if(target)screen=true;else mobility++;}
            else{hit(to,piece);if(target){if(sideOf(target)!==side)mobility+=2;break;}}
          }
        }
        continue;
      }
      let offsets;
      if(kind==='H')offsets=[[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
      else if(kind==='E')offsets=[[-2,-2],[-2,2],[2,-2],[2,2]];
      else if(kind==='A')offsets=[[-1,-1],[-1,1],[1,-1],[1,1]];
      else if(kind==='K')offsets=[[-1,0],[1,0],[0,-1],[0,1]];
      else offsets=side==='red'?(r<=4?[[-1,0],[0,-1],[0,1]]:[[-1,0]]):(r>=5?[[1,0],[0,-1],[0,1]]:[[1,0]]);
      for(const[dr,dc]of offsets){
        const nr=r+dr,nc=c+dc;if(!inside(nr,nc))continue;
        if((kind==='K'||kind==='A')&&!palace(nr,nc,side))continue;
        if(kind==='E'&&((side==='red'?nr<5:nr>4)||board[(r+dr/2)*9+c+dc/2]))continue;
        if(kind==='H'&&board[Math.abs(dr)===2?(r+Math.sign(dr))*9+c:r*9+c+Math.sign(dc)])continue;
        const to=nr*9+nc;hit(to,piece);
        if(!board[to]||sideOf(board[to])!==side)mobility+=kind==='H'?4:kind==='P'?2:0;
      }
    }
    return{count,least,mobility,majors};
  }
  function evaluate(board, side) {
    const red=influence(board,'red'),black=influence(board,'black');
    let total = red.mobility-black.mobility;
    for (let i = 0; i < 90; i++) {
      const p = board[i]; if (!p) continue;
      const owner = sideOf(p), r = Math.floor(i / 9), c = i % 9, progress = owner === 'red' ? 9 - r : r, center = 4 - Math.abs(4 - c);
      let score = VALUE[p[1]];
      switch (p[1]) {
        case 'P': score += progress * 6 + (progress >= 5 ? 70 + center * 7 : 0); if (progress === 9) score -= 25; break;
        case 'H': {
          score += center * 8 + Math.min(progress, 6) * 6;
          for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) if (r + dr >= 0 && r + dr < 10 && c + dc >= 0 && c + dc < 9 && board[(r + dr) * 9 + c + dc]) score -= 7;
          break;
        }
        case 'R': score += center * 3 + Math.min(progress, 7) * 3; break;
        case 'C': score += center * 4 + (progress > 1 && progress < 7 ? 10 : 0); break;
        case 'E': case 'A': score += center * 2; break;
        case 'K': score -= Math.max(0, progress - 1) * 12; break;
      }
      const own=owner==='red'?red:black,enemy=owner==='red'?black:red;
      if(p[1]==='K'){
        let pressure=0;
        for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++)if(inside(r+dr,c+dc)&&palace(r+dr,c+dc,owner))pressure+=Math.min(3,enemy.count[(r+dr)*9+c+dc])*(dr===0&&dc===0?14:7);
        score-=Math.round(pressure*Math.min(1,enemy.majors/2));
      }else{
        if(enemy.count[i])score-=!own.count[i]?Math.min(110,Math.round(VALUE[p[1]]*.12)):enemy.least[i]<VALUE[p[1]]?Math.min(55,Math.round((VALUE[p[1]]-enemy.least[i])*.08)):0;
        if(own.count[i]&&'RHC'.includes(p[1]))score+=5;
      }
      total += owner === 'red' ? score : -score;
    }
    return side==='red'?total:-total;
  }
  function settings(options) {
    const difficulty = Object.hasOwn(LEVELS, options.difficulty) ? options.difficulty : 'medium', level = LEVELS[difficulty];
    const multiplier = difficulty === 'easy' && options.thinkingTime === 'deep' ? 3 : 1;
    return {
      difficulty,
      depth: Number.isInteger(options.maxDepth) ? Math.max(1, Math.min(8, options.maxDepth)) : level.depth,
      time: Number.isFinite(options.timeLimitMs) ? Math.max(0, Math.min(10000, options.timeLimitMs)) : level.time * multiplier,
      nodes: Number.isInteger(options.nodeLimit) ? Math.max(1, Math.min(1000000, options.nodeLimit)) : level.nodes * multiplier,
      quiet: level.quiet,
      useRootPvs: options.useRootPvs === true || difficulty !== 'easy' && options.useRootPvs !== false,
      ttPolicy: options.ttPolicy === 'two-slot' ? 'two-slot' : 'legacy',
      ttCapacity: Number.isInteger(options.ttCapacity) ? Math.min(TT_CAPACITY, Math.max(2, options.ttCapacity)) : TT_CAPACITY
    };
  }
  function cancelledResult(start) { return { move: null, depth: 0, nodes: 0, elapsedMs: Math.round(now() - start), score: 0, cancelled: true, stopReason: 'cancelled' }; }
  function checkpoint(ctx) {
    ctx.nodes++;
    if (ctx.signal && ctx.signal.aborted) throw CANCEL;
    if (ctx.nodes >= ctx.limit) { ctx.stopReason = 'node-limit'; throw STOP; }
    if((ctx.nodes&15)===0){const clock=now();if(clock>=ctx.deadline){ctx.stopReason='time-limit';throw STOP;}return ctx.cooperative&&clock>=ctx.nextYield;}
    return false;
  }
  async function yieldSearch(ctx){await pauseTask();ctx.nextYield=now()+YIELD_INTERVAL_MS;if(ctx.signal&&ctx.signal.aborted)throw CANCEL;}
  function orderMoves(moves, preferred, killers, history) {
    const rank = move => (preferred && move.from === preferred.from && move.to === preferred.to ? 10000000 : 0) + (move.captured ? 100000 + VALUE[move.captured[1]] * 10 - VALUE[move.piece[1]] : 0) + (killers && killers.some(k => k.from === move.from && k.to === move.to) ? 50000 : 0)+(history?history[move.from*90+move.to]:0);
    return moves.map(move => ({ move, rank: rank(move) })).sort((a, b) => b.rank - a.rank || a.move.from - b.move.from || a.move.to - b.move.to).map(item => item.move);
  }
  const GEOMETRY_CACHE_LIMIT = 12000;
  function transpositionTable(cfg) {
    const bucketCount = Math.floor(cfg.ttCapacity / 2);
    const slots = cfg.ttPolicy === 'two-slot' ? new Array(bucketCount * 2) : null;
    const map = slots ? null : new Map();
    let entries = 0, hits = 0, replacements = 0, sameKeyUpdates = 0, writes = 0;
    const hitsByDepth = {};

    function index(key) {
      if (!slots) return -1;
      let hash = 2166136261;
      for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
      return ((hash >>> 0) % bucketCount) * 2;
    }
    function get(key, first) {
      // A bucket match is never sufficient for a score hit. The complete
      // position, halfmove and repetition-context key must agree.
      const entry = map ? map.get(key) : slots[first]?.key === key ? slots[first] : slots[first + 1]?.key === key ? slots[first + 1] : undefined;
      if (entry) {
        hits++;
        hitsByDepth[entry.depth] = (hitsByDepth[entry.depth] || 0) + 1;
      }
      return entry;
    }
    function set(key, first, entry) {
      if (map) {
        if (entries >= cfg.ttCapacity) return;
        if (map.has(key)) sameKeyUpdates++;
        else entries++;
        map.set(key, entry);
      } else {
        const a = slots[first], b = slots[first + 1];
        let target;
        if (a?.key === key || b?.key === key) {
          target = a?.key === key ? first : first + 1;
          const previous = slots[target];
          if (previous.depth > entry.depth || previous.depth === entry.depth && previous.flag === 'exact' && entry.flag !== 'exact') return;
          sameKeyUpdates++;
        } else if (!a || !b) {
          target = a ? first + 1 : first;
          entries++;
        } else {
          // Keep the stronger of the two entries and leave the other slot
          // available to incoming positions even when every bucket is full.
          const stronger = a.depth > b.depth || a.depth === b.depth && a.flag === 'exact' && b.flag !== 'exact';
          target = stronger ? first + 1 : first;
          replacements++;
        }
        slots[target] = { key, ...entry };
      }
      writes++;
    }
    return { index, get, set, metrics: () => ({
      ttPolicy: cfg.ttPolicy, tableCapacity: slots ? slots.length : cfg.ttCapacity, tableEntries: entries,
      tableHits: hits, tableReplacements: replacements, tableSameKeyUpdates: sameKeyUpdates, tableWrites: writes,
      tableHitsByDepth: { ...hitsByDepth }
    }) };
  }
  // These entries depend only on the board and side. Search scores and proof
  // results still use their own repetition-aware keys and checks.
  function geometryEntry(position, ctx) {
    if (!ctx.geometry) return null;
    let entry = ctx.geometry.get(position);
    if (!entry) {
      if (ctx.geometry.size >= GEOMETRY_CACHE_LIMIT) ctx.geometry.delete(ctx.geometry.keys().next().value);
      entry = {};
      ctx.geometry.set(position, entry);
    }
    return entry;
  }
  function currentGeometry(ctx) {
    return geometryEntry(ctx.path[ctx.path.length - 1], ctx);
  }
  function legalMoves(board, side, ctx) {
    const entry = currentGeometry(ctx);
    if (entry?.moves) { ctx.geometryCacheHits++; return entry.moves; }
    const moves = E.getLegalMoves(board, side);
    if (entry) { entry.moves = moves; entry.hasMove = moves.length > 0; }
    return moves;
  }
  function legalCaptures(board, side, ctx) {
    const entry = currentGeometry(ctx);
    if (entry?.captures) { ctx.geometryCacheHits++; return entry.captures; }
    const captures = entry?.moves ? entry.moves.filter(move => move.captured) : E.getLegalCaptures(board, side);
    if (entry?.moves) ctx.geometryCacheHits++;
    if (entry) { entry.captures = captures; if (captures.length) entry.hasMove = true; }
    return captures;
  }
  function hasLegalMove(board, side, ctx) {
    const entry = currentGeometry(ctx);
    if (typeof entry?.hasMove === 'boolean') { ctx.geometryCacheHits++; return entry.hasMove; }
    const result = E.hasLegalMove(board, side);
    if (entry) entry.hasMove = result;
    return result;
  }
  function checked(board, side, position, ctx) {
    const entry = geometryEntry(position, ctx);
    if (typeof entry?.check === 'boolean') { ctx.geometryCacheHits++; return entry.check; }
    const result = E.isInCheck(board, side);
    if (entry) entry.check = result;
    return result;
  }
  function staticValue(board, side, ctx) {
    const entry = currentGeometry(ctx);
    if (typeof entry?.evaluation === 'number') { ctx.evaluationCacheHits++; return entry.evaluation; }
    const value = evaluate(board, side);
    if (entry) entry.evaluation = value;
    return value;
  }
  function cacheMetrics(ctx) {
    return { geometryCacheHits: ctx.geometryCacheHits, evaluationCacheHits: ctx.evaluationCacheHits, geometryCacheEntries: ctx.geometry?.size || 0, geometryCacheLimit: GEOMETRY_CACHE_LIMIT,
      ...ctx.table.metrics(), useRootPvs: ctx.useRootPvs, rootPvsProbes: ctx.rootPvsProbes, rootPvsResearches: ctx.rootPvsResearches,
      proofNodes: ctx.proofNodes, proofStopReason: ctx.proofStopReason,
      ...(ctx.collectTiming ? { proofMs: ctx.proofMs, ordinaryMs: ctx.ordinaryStart === null ? 0 : Math.round(now() - ctx.ordinaryStart) } : {}) };
  }
  function ruleScore(board, side, halfmove, ply, ctx) {
    const repeated = E.repetitionResult(ctx.path, ctx.ruleMoves);
    if (repeated) return repeated.winner ? repeated.winner === side ? MATE - ply : -MATE + ply : 0;
    if (halfmove >= 120 || !board.some(p => p && 'RHCP'.includes(p[1]))) return 0;
    return null;
  }
  async function visit(board, side, move, halfmove, ctx, searchChild) {
    const next = makeBoard(board, move), nextSide = other(side), previousContext = ctx.ruleContext;
    const position = E.positionKey(next, nextSide);
    ctx.path.push(position);
    ctx.ruleMoves.push({ side, check: checked(next, nextSide, position, ctx) });
    // A capture makes every earlier position impossible to repeat. Otherwise
    // keep the exact rule path in the cache key, so different repetition and
    // no-capture contexts cannot reuse a board-only score.
    if (move.captured) ctx.ruleContext = 0;
    else {
      const edge = previousContext + ':' + move.from + ':' + move.to;
      if (!ctx.ruleContexts.has(edge)) ctx.ruleContexts.set(edge, ctx.ruleContexts.size + 1);
      ctx.ruleContext = ctx.ruleContexts.get(edge);
    }
    try { return await searchChild(next, nextSide, move.captured ? 0 : halfmove + 1); }
    finally { ctx.path.pop(); ctx.ruleMoves.pop(); ctx.ruleContext = previousContext; }
  }
  function orderExchanges(board,side,moves){
    if(moves.length<2)return moves;
    const opponent=other(side);
    return moves.map(move=>{
      const cost=VALUE[move.piece[1]],gain=VALUE[move.captured[1]];
      const recaptured=E.canCaptureAt(makeBoard(board,move),opponent,move.to);
      return {move,net:gain-(recaptured?cost:0),rank:gain*10-cost};
    }).sort((a,b)=>b.net-a.net||b.rank-a.rank||a.move.from-b.move.from||a.move.to-b.move.to).map(item=>item.move);
  }
  async function quiesce(board, side, alpha, beta, remaining, ply, ctx, halfmove) {
    if (checkpoint(ctx)) await yieldSearch(ctx);
    const check=checked(board,side,ctx.path[ctx.path.length-1],ctx);
    let moves;
    const terminal = ruleScore(board, side, halfmove, ply, ctx);
    if (check) {
      // Every legal evasion must be available even beyond the capture horizon.
      moves = legalMoves(board, side, ctx);
      if (!moves.length) return -MATE + ply;
      if (terminal !== null) return terminal;
    } else {
      if (terminal !== null) return hasLegalMove(board, side, ctx) ? terminal : -MATE + ply;
      const value = staticValue(board, side, ctx);
      // Stand-pat and a completed horizon need only a legal-move check.
      // In Xiangqi a side with no move loses even without check.
      if (value >= beta || remaining <= 0) {
        if (!hasLegalMove(board, side, ctx)) return -MATE + ply;
        return value >= beta ? value : Math.max(value, alpha);
      }
      alpha = Math.max(value, alpha);
      moves = legalCaptures(board, side, ctx);
      if (!moves.length) return hasLegalMove(board, side, ctx) ? alpha : -MATE + ply;
    }
    let ordered;
    if(ctx.orderExchanges&&!check&&moves.length>1){
      const entry=currentGeometry(ctx);
      ordered=entry?.exchangeOrder??orderExchanges(board,side,moves);
      if(entry)entry.exchangeOrder=ordered;
    }else ordered=moves.length<2?moves:orderMoves(moves);
    for (const move of ordered) {
      const score = -await visit(board, side, move, halfmove, ctx, (next, turn, quiet) => quiesce(next, turn, -beta, -alpha, remaining - 1, ply + 1, ctx, quiet));
      if (score >= beta) return score;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }
  async function negamax(board, side, depth, alpha, beta, ply, ctx, halfmove) {
    if (depth <= 0) return quiesce(board, side, alpha, beta, ctx.quiet, ply, ctx, halfmove);
    if (checkpoint(ctx)) await yieldSearch(ctx);
    const terminal = ruleScore(board, side, halfmove, ply, ctx);
    if (terminal !== null) return hasLegalMove(board,side,ctx)?terminal:-MATE+ply;
    const key = ctx.path[ctx.path.length - 1] + '|' + halfmove + '|' + ctx.ruleContext;
    const bucket = ctx.table.index(key), entry = ctx.table.get(key, bucket), originalAlpha = alpha, originalBeta = beta;
    if (entry && entry.depth >= depth) {
      const score = mateLoad(entry.score, ply);
      if (entry.flag === 'exact') return score;
      if (entry.flag === 'lower') alpha = Math.max(alpha, score);
      else beta = Math.min(beta, score);
      if (alpha >= beta) return score;
    }
    const moves = legalMoves(board, side, ctx);
    if (!moves.length) return -MATE + ply;
    let best = -Infinity, bestMove = null;
    let first=true;
    for (const move of orderMoves(moves, entry && entry.move, ctx.killers[ply],ctx.history)) {
        let score;
        if(first||!Number.isFinite(alpha))score=-await visit(board,side,move,halfmove,ctx,(next,turn,quiet)=>negamax(next,turn,depth-1,-beta,-alpha,ply+1,ctx,quiet));
        else{
          score=-await visit(board,side,move,halfmove,ctx,(next,turn,quiet)=>negamax(next,turn,depth-1,-alpha-1,-alpha,ply+1,ctx,quiet));
          if(score>alpha&&score<beta)score=-await visit(board,side,move,halfmove,ctx,(next,turn,quiet)=>negamax(next,turn,depth-1,-beta,-alpha,ply+1,ctx,quiet));
        }
        first=false;
        if (score > best) { best = score; bestMove = move; }
        if (score > alpha) alpha = score;
        if (alpha >= beta) {
          if (!move.captured) {ctx.killers[ply] = [move, ...(ctx.killers[ply] || []).slice(0, 1)];ctx.history[move.from*90+move.to]=Math.min(30000,ctx.history[move.from*90+move.to]+depth*depth);}
          break;
        }
    }
    ctx.table.set(key, bucket, { depth, score: mateStore(best, ply), move: bestMove, flag: best <= originalAlpha ? 'upper' : best >= originalBeta ? 'lower' : 'exact' });
    return best;
  }
  // Independent AND/OR proof search: the attacking side needs one winning
  // continuation, while every legal defence must be covered. Sparse endings
  // include quiet zugzwang/stalemate plans; checking moves alone cannot prove
  // those wins. Larger positions use the narrower checking-only attack scope.
  // No partial tree or static evaluation is ever reported as a forced win.
  async function proveWin(board, side, attacker, remaining, ctx, halfmove, memo, sparse, suppliedMoves) {
    if (checkpoint(ctx)) await yieldSearch(ctx);
    const position = ctx.path[ctx.path.length - 1];
    let moves = suppliedMoves || ctx.proofMoves.get(position);
    if (!moves) { moves = legalMoves(board, side, ctx);if (ctx.proofMoves.size < 12000) ctx.proofMoves.set(position, moves); }
    if (!moves.length) {
      if (side === attacker) return null;
      const leaf = { side, plies: 0, terminal: checked(board, side, position, ctx) ? 'checkmate' : 'stalemate' };
      ctx.proofFootprints.set(leaf, new Set([position]));return leaf;
    }
    if (ruleScore(board, side, halfmove, 0, ctx) !== null) { ctx.proofRuleCuts++;return null; }
    if (remaining <= 0) return null;
    // Board-only proof reuse is allowed only when none of its positions occur
    // in the incoming history. A failed probe is cached only if no history-rule
    // cutoff contributed to it. This gains real transpositions without reusing
    // a repetition-dependent proof in a different rule context.
    const cacheKey = position + '|' + halfmove + '|' + remaining, cutsBefore = ctx.proofRuleCuts;
    if (memo.has(cacheKey)) {
      const cached = memo.get(cacheKey);
      if (!cached || !ctx.path.slice(0,-1).some(key => ctx.proofFootprints.get(cached).has(key))) return cached;
    }
    let result = null;
    if (side === attacker) {
      const candidates = [];
      for (const move of moves) {
        if (ctx.signal?.aborted) throw CANCEL;
        if (ctx.nodes >= ctx.limit || now() >= ctx.deadline) {
          ctx.stopReason = ctx.nodes >= ctx.limit ? 'node-limit' : 'time-limit';
          throw STOP;
        }
        const next = makeBoard(board, move), turn = other(side);
        const nextKey = E.positionKey(next, turn), check = checked(next, turn, nextKey, ctx);
        if (!sparse && !check) continue;
        // Legal geometry is history-independent. Cache it separately from proof
        // results, whose reuse still checks the full repetition context below.
        let replies = ctx.proofMoves.get(nextKey);
        if (!replies) {
          const childEntry = geometryEntry(nextKey, ctx);
          if (childEntry?.moves) { ctx.geometryCacheHits++; replies = childEntry.moves; }
          else { replies = E.getLegalMoves(next, turn); if (childEntry) { childEntry.moves = replies; childEntry.hasMove = replies.length > 0; } }
          if (ctx.proofMoves.size < 12000) ctx.proofMoves.set(nextKey, replies); }
        candidates.push({ move, replies, rank: replies.length * 100 - (check ? 15 : 0) - (move.captured ? VALUE[move.captured[1]] / 100 : 0) });
      }
      const orientation = attacker === 'red' ? 1 : -1;
      candidates.sort((a,b)=>a.rank-b.rank||orientation*(a.move.from-b.move.from)||orientation*(a.move.to-b.move.to));
      for (const candidate of candidates) {
        const child = await visit(board, side, candidate.move, halfmove, ctx, (next, turn, quiet) => proveWin(next, turn, attacker, remaining - 1, ctx, quiet, memo, sparse, candidate.replies));
        if (child) { result = { side, plies: child.plies + 1, edges: [{ from: candidate.move.from, to: candidate.move.to, next: child }] }; break; }
      }
    } else {
      const edges = [];let longest = 0, complete = true;
      for (const move of orderMoves(moves)) {
        const child = await visit(board, side, move, halfmove, ctx, (next, turn, quiet) => proveWin(next, turn, attacker, remaining - 1, ctx, quiet, memo, sparse));
        if (!child) { complete = false;break; }
        longest = Math.max(longest, child.plies);edges.push({ from: move.from, to: move.to, next: child });
      }
      if (complete) result = { side, plies: longest + 1, edges };
    }
    if (result) {
      const footprint = new Set([position]);
      for (const edge of result.edges) for (const key of ctx.proofFootprints.get(edge.next)) footprint.add(key);
      ctx.proofFootprints.set(result, footprint);
    }
    if (memo.size < 12000 && (result || cutsBefore === ctx.proofRuleCuts)) memo.set(cacheKey, result);
    return result;
  }
  async function forcingProof(game, cfg, ctx, rootMoves) {
    const count = game.board.reduce((sum, piece) => sum + Number(!!piece), 0), sparse = count <= 10;
    const oldDeadline = ctx.deadline, oldLimit = ctx.limit;
    // This budget is taken from, not added to, the existing search allowance.
    // Normal middle games pay only a small probe, while sparse endings can
    // reserve more of the same allowance for quiet forcing plans.
    const fraction = sparse ? .45 : .10;
    ctx.deadline = Math.min(oldDeadline, now() + cfg.time * fraction);
    ctx.limit = Math.min(oldLimit, ctx.nodes + Math.max(16, Math.floor(cfg.nodes * fraction)));
    ctx.proofFootprints = new WeakMap();ctx.proofRuleCuts = 0;ctx.proofMoves = new Map([[E.positionKey(game.board, game.turn), rootMoves]]);
    const memo = new Map(), maxPlies = Math.min(9, cfg.depth + (cfg.depth % 2 ? 0 : 1));
    let proof = null, complete = true;
    try {
      for (let plies = 1; plies <= maxPlies; plies += 2) {
        proof = await proveWin(game.board, game.turn, game.turn, plies, ctx, ctx.halfmove, memo, sparse, rootMoves);
        if (proof) break;
      }
    } catch (error) {
      if (error === CANCEL) throw error;
      if (error !== STOP) throw error;
      complete = false;
    } finally { ctx.deadline = oldDeadline;ctx.limit = oldLimit; }
    return { proof, scope: sparse ? 'all-legal-attacks' : 'checking-attacks', complete, maxPlies };
  }
  async function search(game, options = {}) {
    const start = now();
    if (options.signal && options.signal.aborted) return cancelledResult(start);
    if (!game || !['red', 'black'].includes(game.turn) || game.status && game.status !== 'playing') return { move: null, depth: 0, nodes: 0, elapsedMs: 0, score: 0, stopReason: 'invalid-or-ended' };
    const cfg = settings(options), legalMoves = E.getLegalMoves(game.board, game.turn);
    const restricted = options.rootMove !== undefined;
    const rootMoves = restricted ? legalMoves.filter(move => options.rootMove && move.from === options.rootMove.from && move.to === options.rootMove.to) : legalMoves;
    if (restricted && !rootMoves.length) return { move: null, depth: 0, nodes: 0, elapsedMs: Math.round(now() - start), score: 0, error: true, stopReason: 'invalid-root-move' };
    if (!rootMoves.length) return { move: null, depth: 0, nodes: 0, elapsedMs: Math.round(now() - start), score: -MATE, stopReason: 'no-legal-moves' };
    if (cfg.time === 0) {
      const move = rootMoves[0];
      return { move: { from: move.from, to: move.to }, depth: 0, nodes: 0, elapsedMs: Math.round(now() - start), score: 0, difficulty: cfg.difficulty, budgetReached: true, requestedTimeMs: 0, source: options.cooperative === false ? 'search' : 'cooperative', maxDepth: cfg.depth, stopReason: 'time-limit' };
    }
    const canProve = cfg.difficulty !== 'easy' && !restricted && rootMoves.length > 1 && options.forcingSearch !== false && cfg.nodes >= 100 && cfg.time >= 40;
    const rootEnds = new Map();
    let immediateProof = null;
    if (Array.isArray(game.history) && Array.isArray(game.moves) && Number.isInteger(game.halfmove)) {
      for (const move of rootMoves) {
        const next = E.applyMove(game, move.from, move.to);
        if (next?.status !== 'ended') continue;
        rootEnds.set(move.from + ':' + move.to, next.winner ? next.winner === game.turn ? MATE - 1 : -MATE + 1 : 0);
        // A legal immediate stalemate can be quiet even when the longer proof
        // search is restricted to checks. Use the rule result before that filter.
        if (canProve && next.winner === game.turn && (next.reason === 'checkmate' || next.reason === 'stalemate')) {
          const leaf = { side: next.turn, plies: 0, terminal: next.reason };
          immediateProof = { side: game.turn, plies: 1, edges: [{ from: move.from, to: move.to, next: leaf }] };
          break;
        }
      }
    }
    // 唯一合法应着无需等待完整搜索；受限rootMove用于复盘同深度比较，仍正常搜索。
    if(!restricted&&rootMoves.length===1){
      const move=rootMoves[0],key=move.from+':'+move.to;
      return{move:{from:move.from,to:move.to},depth:0,nodes:1,elapsedMs:Math.round(now()-start),score:rootEnds.has(key)?rootEnds.get(key):-evaluate(makeBoard(game.board,move),other(game.turn)),difficulty:cfg.difficulty,budgetReached:false,requestedTimeMs:cfg.time,source:options.cooperative===false?'search':'cooperative',maxDepth:cfg.depth,forcedMove:true,stopReason:'only-legal-move'};
    }
    const ctx = {
      geometry: options.geometryCache === false ? null : new Map(), geometryCacheHits: 0, evaluationCacheHits: 0,
      nodes: 0, limit: cfg.nodes, deadline: start + cfg.time, nextYield: start + YIELD_INTERVAL_MS, cooperative: options.cooperative !== false,
      orderExchanges: options.orderExchanges===true, signal: options.signal, quiet: cfg.quiet, table: transpositionTable(cfg), killers: [], history: new Int32Array(8100),
      path: [], ruleMoves: [], ruleContexts: new Map(), ruleContext: 0,
      halfmove: Number.isInteger(game.halfmove) ? Math.max(0, Math.min(120, game.halfmove)) : 0,
      stopReason: 'depth-limit', useRootPvs: cfg.useRootPvs, rootPvsProbes: 0, rootPvsResearches: 0,
      proofNodes: 0, proofMs: 0, proofStopReason: 'skipped', collectTiming: options.collectTiming === true, ordinaryStart: null
    };
    // Retain positions and checking moves since the last actual capture. The
    // same engine helper adjudicates third repetition and unilateral checking.
    let historyStart = 0;
    if (Array.isArray(game.moves)) for (let i = game.moves.length - 1; i >= 0; i--) if (game.moves[i].captured) { historyStart = i + 1; break; }
    if (Array.isArray(game.history)) for (let i = historyStart; i < game.history.length; i++) { ctx.path.push(E.positionKey(game.history[i].board, game.history[i].turn)); ctx.ruleMoves.push(Array.isArray(game.moves) ? game.moves[i] || null : null); }
    let bestMove = rootMoves.find(move => rootEnds.get(move.from + ':' + move.to) !== -MATE + 1) || rootMoves[0], bestScore = evaluate(game.board, game.turn), completedDepth = 0, exhausted = false;
    ctx.path.push(E.positionKey(game.board, game.turn));
    try {
      if (canProve) {
        const proofStart = ctx.collectTiming ? now() : 0;
        const forced = immediateProof
          ? { proof: immediateProof, scope: 'all-legal-attacks', complete: true }
          : await forcingProof(game, cfg, ctx, rootMoves);
        ctx.proofNodes = ctx.nodes;
        if (ctx.collectTiming) ctx.proofMs = Math.round(now() - proofStart);
        ctx.proofStopReason = forced.proof ? 'proved' : forced.complete ? 'search-complete' : ctx.stopReason;
        ctx.stopReason = 'depth-limit';
        if (forced.proof) {
          if (ctx.signal?.aborted) return { ...cancelledResult(start), nodes: ctx.nodes };
          const edge = forced.proof.edges[0];
          return { ...cacheMetrics(ctx), move: { from: edge.from, to: edge.to }, depth: 0, nodes: ctx.nodes, elapsedMs: Math.round(now() - start), score: MATE - forced.proof.plies, difficulty: cfg.difficulty, budgetReached: false, requestedTimeMs: cfg.time, source: ctx.cooperative ? 'cooperative' : 'search', maxDepth: cfg.depth, forcedWin: true, matePlies: forced.proof.plies, mateProof: { attacker: game.turn, scope: forced.scope, tree: forced.proof }, stopReason: 'forced-proof' };
        }
      }
      if (ctx.collectTiming) ctx.ordinaryStart = now();
      for (let depth = 1; depth <= cfg.depth; depth++) {
        let iterationBest = null, iterationScore = -Infinity, alpha = -Infinity;
        try {
          for (const move of orderMoves(rootMoves, bestMove)) {
            const key = move.from + ':' + move.to;
            let score = rootEnds.get(key);
            if (score === undefined && ctx.useRootPvs && Number.isFinite(alpha)) {
              ctx.rootPvsProbes++;
              score = -await visit(game.board, game.turn, move, ctx.halfmove, ctx, async (next, turn, quiet) => {
                const bound = await negamax(next, turn, depth - 1, -alpha - 1, -alpha, 1, ctx, quiet);
                if (-bound <= alpha) return bound;
                ctx.rootPvsResearches++;
                return negamax(next, turn, depth - 1, -Infinity, -alpha, 1, ctx, quiet);
              });
            } else if (score === undefined) {
              score = -await visit(game.board, game.turn, move, ctx.halfmove, ctx, (next, turn, quiet) => negamax(next, turn, depth - 1, -Infinity, -alpha, 1, ctx, quiet));
            }
            if (score > iterationScore) { iterationScore = score; iterationBest = move; }
            if (score > alpha) alpha = score;
          }
          bestMove = iterationBest; bestScore = iterationScore; completedDepth = depth;
          if (Math.abs(bestScore) >= MATE - 100) { ctx.stopReason = 'mate-score'; break; }
          if(ctx.cooperative)await yieldSearch(ctx);
        } catch (error) {
          if (error === CANCEL) return { ...cancelledResult(start), nodes: ctx.nodes, depth: completedDepth };
          if (error !== STOP) throw error;
          exhausted = true; break;
        }
      }
    } catch (error) {
      if (error === CANCEL) return { ...cancelledResult(start), nodes: ctx.nodes, depth: completedDepth };
      throw error;
    } finally { ctx.path.pop(); }
    if (options.signal && options.signal.aborted) return { ...cancelledResult(start), nodes: ctx.nodes, depth: completedDepth };
    return { ...cacheMetrics(ctx), move: { from: bestMove.from, to: bestMove.to }, depth: completedDepth, nodes: ctx.nodes, elapsedMs: Math.round(now() - start), score: Math.round(bestScore), difficulty: cfg.difficulty, budgetReached: exhausted, requestedTimeMs:cfg.time, source:ctx.cooperative?'cooperative':'search', maxDepth:cfg.depth, stopReason:ctx.stopReason };
  }
  // 同一页面内复用搜索 Worker，避免每次思考都重建线程；仅在 abort 与错误路径销毁并清空缓存。
  let idleWorker = null;
  async function chooseMove(game, options = {}) {
    if (options.signal && options.signal.aborted) return cancelledResult(now());
    if (options.useWorker === false || !scriptURL || scriptURL.startsWith('file:') || typeof Worker === 'undefined') return search(game, options);
    const start = now(), budget = settings(options).time;
    return new Promise(resolve => {
      let worker = null, done = false,timer=null;
      function detach() { if (options.signal) options.signal.removeEventListener('abort', abort); }
      function release(kill) { if (!worker) return; worker.onmessage = null; worker.onerror = null; if (kill || idleWorker) worker.terminate(); else idleWorker = worker; worker = null; }
      function finish(result) { if (done) return; done = true;clearTimeout(timer); detach(); release(false); resolve(result); }
      function abort() { if (done) return; release(true); finish(cancelledResult(start)); }
      function fallback() {
        if (done) return;
        clearTimeout(timer);
        release(true);
        done = true;
        detach();
        // Worker startup and failure spend the same allowance as fallback.
        const remaining = Math.max(0, budget - (now() - start));
        search(game, { ...options, timeLimitMs: remaining }).then(result => resolve({
          ...result,
          elapsedMs: Math.round(now() - start),
          requestedTimeMs: budget,
          fallbackTimeMs: remaining
        }), () => resolve({ move: null, depth: 0, nodes: 0, elapsedMs: Math.round(now() - start), score: 0, error: true }));
      }
      try {
        worker = idleWorker || new Worker(new URL('ai-worker.js', scriptURL)); idleWorker = null;
        worker.onmessage = event => finish({ ...event.data, source:'worker',elapsedMs: Math.round(now() - start) });
        worker.onerror = event => { event.preventDefault(); fallback(); };
        if (options.signal) options.signal.addEventListener('abort', abort, { once: true });
        if (options.signal && options.signal.aborted) { abort(); return; }
        timer=setTimeout(fallback,budget+1500);
        worker.postMessage({ game: { board: game.board.slice(), turn: game.turn, status: game.status, history: game.history, moves: game.moves, halfmove: game.halfmove }, options: { difficulty: options.difficulty,thinkingTime:options.thinkingTime,timeLimitMs: options.timeLimitMs, maxDepth: options.maxDepth, nodeLimit: options.nodeLimit, rootMove: options.rootMove, forcingSearch: options.forcingSearch, geometryCache: options.geometryCache, useRootPvs: options.useRootPvs, ttPolicy: options.ttPolicy, ttCapacity: options.ttCapacity, collectTiming: options.collectTiming, useWorker: false,cooperative:false } });
      } catch (_) { fallback(); }
    });
  }
  return Object.freeze({ chooseMove, search, evaluate });
});
