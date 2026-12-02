(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.XiangqiEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const SIDES = ['red', 'black'];
  const LABELS = { rK: '帅', rA: '仕', rE: '相', rH: '马', rR: '车', rC: '炮', rP: '兵', bK: '将', bA: '士', bE: '象', bH: '马', bR: '车', bC: '炮', bP: '卒' };
  const MAX = { K: 1, A: 2, E: 2, H: 2, R: 2, C: 2, P: 5 };
  const MAX_PLIES = 4096;
  const REASONS = ['checkmate', 'stalemate', 'repetition', 'perpetual-check', 'no-capture', 'resignation', 'timeout', '双方均无进攻子力'];
  const opposite = side => side === 'red' ? 'black' : 'red';
  const pieceSide = piece => typeof piece === 'string' && Object.hasOwn(LABELS, piece) ? piece[0] === 'r' ? 'red' : 'black' : null;
  const validIndex = n => Number.isInteger(n) && n >= 0 && n < 90;
  const validBoard = board => Array.isArray(board) && board.length === 90 && Array.from(board).every(p => p === null || pieceSide(p));
  const at = (r, c) => r * 9 + c;
  const inside = (r, c) => r >= 0 && r < 10 && c >= 0 && c < 9;
  const palace = (r, c, side) => c >= 3 && c <= 5 && (side === 'red' ? r >= 7 && r <= 9 : r >= 0 && r <= 2);
  const ownHalf = (r, side) => side === 'red' ? r >= 5 : r <= 4;
  function initialBoard() {
    const board = Array(90).fill(null);
    ['R', 'H', 'E', 'A', 'K', 'A', 'E', 'H', 'R'].forEach((kind, c) => { board[c] = 'b' + kind; board[81 + c] = 'r' + kind; });
    for (const c of [1, 7]) { board[at(2, c)] = 'bC'; board[at(7, c)] = 'rC'; }
    for (const c of [0, 2, 4, 6, 8]) { board[at(3, c)] = 'bP'; board[at(6, c)] = 'rP'; }
    return board;
  }
  function createGame() { return { board: initialBoard(), turn: 'red', status: 'playing', winner: null, reason: null, history: [], moves: [], halfmove: 0 }; }
  function rayCount(board, from, to) {
    const fr = Math.floor(from / 9), fc = from % 9, tr = Math.floor(to / 9), tc = to % 9;
    if (fr !== tr && fc !== tc || from === to) return -1;
    const step = fr === tr ? Math.sign(tc - fc) : 9 * Math.sign(tr - fr);
    let count = 0;
    for (let i = from + step; i !== to; i += step) if (board[i]) count++;
    return count;
  }
  // This geometric attack test also includes the flying general rule.
  function attacks(board, from, to) {
    const p = board[from], side = pieceSide(p);
    if (!side || from === to) return false;
    const fr = Math.floor(from / 9), fc = from % 9, tr = Math.floor(to / 9), tc = to % 9;
    const dr = tr - fr, dc = tc - fc, ar = Math.abs(dr), ac = Math.abs(dc);
    switch (p[1]) {
      case 'K': return (ar + ac === 1 && palace(tr, tc, side)) || (fc === tc && board[to] === (side === 'red' ? 'bK' : 'rK') && rayCount(board, from, to) === 0);
      case 'A': return ar === 1 && ac === 1 && palace(tr, tc, side);
      case 'E': return ar === 2 && ac === 2 && ownHalf(tr, side) && !board[at(fr + dr / 2, fc + dc / 2)];
      case 'H': return (ar === 2 && ac === 1 && !board[at(fr + Math.sign(dr), fc)]) || (ar === 1 && ac === 2 && !board[at(fr, fc + Math.sign(dc))]);
      case 'R': return rayCount(board, from, to) === 0;
      case 'C': return rayCount(board, from, to) === 1;
      case 'P': return (dc === 0 && dr === (side === 'red' ? -1 : 1)) || (!ownHalf(fr, side) && dr === 0 && ac === 1);
      default: return false;
    }
  }
  // 由目标格反查攻击者，避免每次试走都扫描90格再反复数整条射线。
  function attackedUnchecked(board, target, bySide) {
    const prefix=bySide==='red'?'r':'b',r=Math.floor(target/9),c=target%9;
    for(const [dr,dc] of [[-1,0],[1,0],[0,-1],[0,1]]){
      let screen=false;
      for(let nr=r+dr,nc=c+dc;inside(nr,nc);nr+=dr,nc+=dc){
        const p=board[at(nr,nc)];if(!p)continue;
        if(!screen){
          if(p[0]===prefix&&(p[1]==='R'||p[1]==='K'&&dc===0&&board[target]===(bySide==='red'?'bK':'rK')))return true;
          screen=true;
        }else{if(p===prefix+'C')return true;break;}
      }
    }
    for(const [dr,dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]){
      const nr=r+dr,nc=c+dc;if(!inside(nr,nc)||board[at(nr,nc)]!==prefix+'H')continue;
      if(!board[Math.abs(dr)===2?at(nr-Math.sign(dr),nc):at(nr,nc-Math.sign(dc))])return true;
    }
    const pawnRow=r+(bySide==='red'?1:-1);
    if(inside(pawnRow,c)&&board[at(pawnRow,c)]===prefix+'P')return true;
    if(!ownHalf(r,bySide))for(const dc of [-1,1])if(inside(r,c+dc)&&board[at(r,c+dc)]===prefix+'P')return true;
    if(palace(r,c,bySide)){
      for(const [dr,dc] of [[-1,0],[1,0],[0,-1],[0,1]])if(inside(r+dr,c+dc)&&board[at(r+dr,c+dc)]===prefix+'K')return true;
      for(const [dr,dc] of [[-1,-1],[-1,1],[1,-1],[1,1]])if(inside(r+dr,c+dc)&&board[at(r+dr,c+dc)]===prefix+'A')return true;
    }
    if(ownHalf(r,bySide))for(const [dr,dc] of [[-2,-2],[-2,2],[2,-2],[2,2]])if(inside(r+dr,c+dc)&&board[at(r+dr,c+dc)]===prefix+'E'&&!board[at(r+dr/2,c+dc/2)])return true;
    return false;
  }
  function checkUnchecked(board, side) {
    const king=board.indexOf(side==='red'?'rK':'bK');
    return king<0||attackedUnchecked(board,king,opposite(side));
  }
  function isInCheck(board, side) { return validBoard(board) && SIDES.includes(side) ? checkUnchecked(board, side) : false; }
  function pseudoMoves(board, from, capturesOnly=false) {
    const piece = board[from], side = pieceSide(piece);
    if (!side) return [];
    const r = Math.floor(from / 9), c = from % 9, moves = [];
    function add(tr, tc) {
      if (!inside(tr, tc)) return;
      const to = at(tr, tc), target = board[to];
      if (capturesOnly && !target) return;
      if (pieceSide(target) === side || target && target[1] === 'K') return;
      moves.push({ from, to, piece, captured: target });
    }
    if (piece[1] === 'R' || piece[1] === 'C') {
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        let screen = false;
        for (let tr = r + dr, tc = c + dc; inside(tr, tc); tr += dr, tc += dc) {
          const target = board[at(tr, tc)];
          if (piece[1] === 'R') { if(target||!capturesOnly)add(tr, tc); if (target) break; }
          else if (!screen) { if (target) screen = true; else if(!capturesOnly)add(tr, tc); }
          else if (target) { add(tr, tc); break; }
        }
      }
      return moves;
    }
    let offsets;
    switch (piece[1]) {
      case 'K': offsets = [[-1, 0], [1, 0], [0, -1], [0, 1]]; break;
      case 'A': offsets = [[-1, -1], [-1, 1], [1, -1], [1, 1]]; break;
      case 'E': offsets = [[-2, -2], [-2, 2], [2, -2], [2, 2]]; break;
      case 'H': offsets = [[-2, -1], [-2, 1], [2, -1], [2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2]]; break;
      case 'P': offsets = [[side === 'red' ? -1 : 1, 0], [0, -1], [0, 1]]; break;
      default: return moves;
    }
    for (const [dr, dc] of offsets) {
      const tr = r + dr, tc = c + dc;
      if (inside(tr, tc) && (!capturesOnly||board[at(tr,tc)]) && attacks(board, from, at(tr, tc))) add(tr, tc);
    }
    return moves;
  }
  function legalFromUnchecked(board, from) {
    const side = pieceSide(board[from]);
    if (!side) return [];
    return pseudoMoves(board, from).filter(move => {
      const next = board.slice(); next[move.to] = next[move.from]; next[move.from] = null;
      return !checkUnchecked(next, side);
    });
  }
  function getLegalMovesFrom(board, from) { return validBoard(board) && validIndex(from) ? legalFromUnchecked(board, from) : []; }
  function getLegalMoves(board, side) {
    if (!validBoard(board) || !SIDES.includes(side)) return [];
    const moves = [];
    for (let i = 0; i < 90; i++) if (pieceSide(board[i]) === side) moves.push(...legalFromUnchecked(board, i));
    return moves;
  }
  function getLegalCaptures(board,side){
    if(!validBoard(board)||!SIDES.includes(side))return[];
    const moves=[];
    for(let from=0;from<90;from++)if(pieceSide(board[from])===side)for(const move of pseudoMoves(board,from,true)){const next=board.slice();next[move.to]=move.piece;next[from]=null;if(!checkUnchecked(next,side))moves.push(move);}
    return moves;
  }
  function canCaptureAt(board,side,target){
    if(!validBoard(board)||!SIDES.includes(side)||!Number.isInteger(target)||target<0||target>=90)return false;
    const victim=board[target];
    if(!victim||pieceSide(victim)===side||victim[1]==='K'||!attackedUnchecked(board,target,side))return false;
    for(let from=0;from<90;from++)if(pieceSide(board[from])===side&&attacks(board,from,target)){
      const next=board.slice();next[target]=board[from];next[from]=null;
      if(!checkUnchecked(next,side))return true;
    }
    return false;
  }
  function hasLegalMove(board,side){
    if(!validBoard(board)||!SIDES.includes(side))return false;
    for(let from=0;from<90;from++)if(pieceSide(board[from])===side)for(const move of pseudoMoves(board,from)){const next=board.slice();next[move.to]=move.piece;next[from]=null;if(!checkUnchecked(next,side))return true;}
    return false;
  }
  function evaluateEnd(board, turn) {
    if (!validBoard(board) || !SIDES.includes(turn)) return null;
    if (!getLegalMoves(board, turn).length) return { winner: opposite(turn), reason: checkUnchecked(board, turn) ? 'checkmate' : 'stalemate' };
    return null;
  }
  function positionKey(board, turn) { return validBoard(board) && SIDES.includes(turn) ? board.map(p => p || '.').join('') + ':' + turn : ''; }
  function notation(board, move) {
    const side = pieceSide(move.piece), fr = Math.floor(move.from / 9), tr = Math.floor(move.to / 9), fc = move.from % 9, tc = move.to % 9;
    const digits = '零一二三四五六七八九';
    const num = n => side === 'red' ? digits[n] : String(n);
    const file = c => num(side === 'red' ? 9 - c : c + 1);
    let prefix = LABELS[move.piece] + file(fc);
    const twins = board.map((p, i) => p === move.piece && i % 9 === fc ? i : -1).filter(i => i >= 0).sort((a, b) => side === 'red' ? a - b : b - a);
    if (twins.length === 2) prefix = (twins[0] === move.from ? '前' : '后') + LABELS[move.piece];
    // 三枚及以上同列：红方“前”为行号更小（更靠对方）一侧，黑方相反；三枚用前/中/后，四五枚用一/二/三/四/五。
    else if (twins.length >= 3) prefix = (twins.length === 3 ? ['前', '中', '后'][twins.indexOf(move.from)] : digits[1 + twins.indexOf(move.from)]) + LABELS[move.piece];
    const direction = fr === tr ? '平' : (side === 'red' ? tr < fr : tr > fr) ? '进' : '退';
    const tail = fr === tr || ['H', 'A', 'E'].includes(move.piece[1]) ? file(tc) : num(Math.abs(tr - fr));
    return prefix + direction + tail;
  }
  function snapshot(game) {
    // Moves live once at the top level. Repeating them inside every snapshot
    // would make a long game's localStorage save grow quadratically.
    return { board: game.board.slice(), turn: game.turn, status: game.status, winner: game.winner, reason: game.reason, halfmove: game.halfmove, ply: game.moves.length };
  }
  function repetitionResult(keys, moves) {
    const key = keys[keys.length - 1], matches = [];
    for (let i = 0; i < keys.length - 1; i++) if (keys[i] === key) matches.push(i);
    if (matches.length < 2) return null;
    const segment = moves.slice(matches[matches.length - 2]);
    const perpetual = SIDES.filter(side => { const own = segment.filter(m => m && m.side === side); return own.length >= 2 && own.every(m => m.check); });
    return perpetual.length === 1 ? { winner: opposite(perpetual[0]), reason: 'perpetual-check' } : { winner: null, reason: 'repetition' };
  }
  function repeatedEnd(game) {
    // A position before the last capture has a different piece count, so it
    // cannot repeat. Limit the scan to the current no-capture sequence.
    const start = Math.max(0, game.history.length - game.halfmove);
    const keys = game.history.slice(start).map(s => positionKey(s.board, s.turn));
    keys.push(positionKey(game.board, game.turn));
    return repetitionResult(keys, game.moves.slice(start));
  }
  // 双方均无车马炮兵存活时，任何一方都无法将死对方，立即判和。
  function bareEnd(board) {
    for (let i = 0; i < 90; i++) if (board[i] && 'RHCP'.includes(board[i][1])) return null;
    return { winner: null, reason: '双方均无进攻子力' };
  }
  function applyMove(game, from, to) {
    if (!game || game.status !== 'playing' || !validBoard(game.board) || !SIDES.includes(game.turn) || !validIndex(from) || !validIndex(to) || !Array.isArray(game.moves) || !Array.isArray(game.history) || !Number.isInteger(game.halfmove) || game.halfmove < 0 || pieceSide(game.board[from]) !== game.turn) return null;
    const move = legalFromUnchecked(game.board, from).find(m => m.to === to);
    if (!move) return null;
    const board = game.board.slice(); board[to] = board[from]; board[from] = null;
    const turn = opposite(game.turn);
    const next = { board, turn, status: 'playing', winner: null, reason: null, history: game.history.concat(snapshot(game)), moves: game.moves.concat({ ...move, side: game.turn, check: checkUnchecked(board, turn), notation: notation(game.board, move) }), halfmove: move.captured ? 0 : game.halfmove + 1 };
    const end = evaluateEnd(board, turn) || bareEnd(board) || repeatedEnd(next) || (next.halfmove >= 120 ? { winner: null, reason: 'no-capture' } : null);
    if (end) { next.status = 'ended'; next.winner = end.winner; next.reason = end.reason; }
    return next;
  }
  function undo(game, plies = 1) {
    if (!game || !Number.isInteger(plies) || plies < 1 || !Array.isArray(game.history) || !game.history.length) return null;
    const index = Math.max(0, game.history.length - plies), previous = game.history[index];
    return { board: previous.board.slice(), turn: previous.turn, status: previous.status, winner: previous.winner, reason: previous.reason, halfmove: previous.halfmove, moves: game.moves.slice(0, index).map(m => ({ ...m })), history: game.history.slice(0, index) };
  }
  function forfeit(game, loser, reason = 'timeout') {
    if (!game || game.status !== 'playing' || loser !== game.turn || reason !== 'timeout' || !validateGame(game)) return null;
    if (evaluateEnd(game.board, game.turn) || bareEnd(game.board)) return null;
    return {
      ...game,
      board: game.board.slice(),
      moves: game.moves.map(move => ({ ...move })),
      history: game.history.slice(),
      status: 'ended',
      winner: opposite(loser),
      reason,
      forfeitedBy: loser
    };
  }
  function physicalBoard(board) {
    if (!validBoard(board)) return false;
    const counts = { red: {}, black: {} };
    for (let i = 0; i < 90; i++) {
      const p = board[i]; if (!p) continue;
      const side = pieceSide(p), kind = p[1], r = Math.floor(i / 9), c = i % 9;
      counts[side][kind] = (counts[side][kind] || 0) + 1;
      if (counts[side][kind] > MAX[kind]) return false;
      const homeRow = side === 'red' ? 9 - r : r;
      if (kind === 'K' && !palace(r, c, side)) return false;
      if (kind === 'A' && !(palace(r, c, side) && (homeRow % 2 === 0 ? c === 3 || c === 5 : c === 4))) return false;
      if (kind === 'E' && !((homeRow === 0 || homeRow === 4) && (c === 2 || c === 6) || homeRow === 2 && [0, 4, 8].includes(c))) return false;
      if (kind === 'P' && (homeRow < 3 || homeRow < 5 && c % 2 !== 0)) return false;
    }
    return counts.red.K === 1 && counts.black.K === 1;
  }
  function sameBoard(a, b) { return a.every((p, i) => p === b[i]); }
  function basicState(game, history) {
    if (!game || typeof game !== 'object' || !physicalBoard(game.board) || !SIDES.includes(game.turn) || !['playing', 'ended'].includes(game.status) || !(game.winner === null || SIDES.includes(game.winner)) || !(game.reason === null || REASONS.includes(game.reason)) || !Number.isInteger(game.halfmove) || game.halfmove < 0 || game.halfmove > 120) return false;
    if (game.status === 'playing' && (game.winner !== null || game.reason !== null)) return false;
    if (game.status === 'ended' && !game.reason) return false;
    if (game.reason === 'resignation' && (!SIDES.includes(game.resignedBy === undefined ? game.turn : game.resignedBy) || game.winner !== opposite(game.resignedBy === undefined ? game.turn : game.resignedBy))) return false;
    if (game.reason === 'timeout' && (game.forfeitedBy !== game.turn || game.winner !== opposite(game.turn))) return false;
    if (game.forfeitedBy !== undefined && game.reason !== 'timeout') return false;
    if (history && (!Array.isArray(game.moves) || game.moves.length > MAX_PLIES || !Array.isArray(game.history) || game.history.length !== game.moves.length)) return false;
    if (!history && (!Number.isInteger(game.ply) || game.ply < 0 || game.ply > MAX_PLIES)) return false;
    // The side that just moved may not have left its own general in check.
    if (checkUnchecked(game.board, opposite(game.turn))) return false;
    return true;
  }
  function sameMove(a, b) {
    return a && b && ['from', 'to', 'piece', 'captured', 'side', 'check'].every(key => a[key] === b[key]) && (a.notation === undefined || a.notation === b.notation);
  }
  function sameState(a, b) {
    return sameBoard(a.board, b.board) && ['turn', 'status', 'winner', 'reason', 'halfmove'].every(key => a[key] === b[key]) && a.moves.length === b.moves.length && a.moves.every((m, i) => sameMove(m, b.moves[i]));
  }
  function validateGame(game) {
    if (!basicState(game, true)) return false;
    for (let i = 0; i < game.history.length; i++) if (!basicState(game.history[i], false) || game.history[i].status !== 'playing' || game.history[i].ply !== i) return false;
    if (!game.history.length) {
      if (game.moves.length || game.halfmove !== 0) return false;
      const end = evaluateEnd(game.board, game.turn);
      if (game.reason === 'resignation') return true;
      if (game.reason === 'timeout') return !end && !bareEnd(game.board);
      return end ? game.status === 'ended' && game.winner === end.winner && game.reason === end.reason : game.status === 'playing';
    }
    const first = game.history[0];
    let replay = { board: first.board.slice(), turn: first.turn, status: first.status, winner: first.winner, reason: first.reason, halfmove: first.halfmove, moves: [], history: [] };
    if (replay.halfmove !== 0) return false;
    for (let i = 0; i < game.moves.length; i++) {
      if (!sameBoard(replay.board, game.history[i].board) || !['turn', 'status', 'winner', 'reason', 'halfmove'].every(key => replay[key] === game.history[i][key])) return false;
      const move = game.moves[i];
      if (!move || !validIndex(move.from) || !validIndex(move.to)) return false;
      replay = applyMove(replay, move.from, move.to);
      if (!replay || !sameMove(replay.moves[i], move)) return false;
    }
    if (game.reason === 'resignation' || game.reason === 'timeout') return replay.status === 'playing' && sameBoard(game.board, replay.board) && game.turn === replay.turn && game.halfmove === replay.halfmove;
    return sameState(game, replay);
  }
  return Object.freeze({ initialBoard, createGame, pieceSide, getLegalMoves, getLegalCaptures, canCaptureAt, hasLegalMove, getLegalMovesFrom, isInCheck, applyMove, undo, forfeit, validateGame, evaluateEnd, positionKey, notation, repetitionResult, pieceLabel: piece => LABELS[piece] || '', opposite });
});
