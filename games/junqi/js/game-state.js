(function () {
  const B = window.JunqiBoard, C = window.JunqiConfig;
  const template = [
    ['commander', '司令', 10, 1],
    ['general', '军长', 9, 1],
    ['division', '师长', 8, 2],
    ['brigade', '旅长', 7, 2],
    ['regiment', '团长', 6, 2],
    ['battalion', '营长', 5, 2],
    ['company', '连长', 4, 3],
    ['platoon', '排长', 3, 3],
    ['engineer', '工兵', 2, 3],
    ['bomb', '炸弹', 0, 2],
    ['mine', '地雷', 0, 3],
    ['flag', '军旗', 0, 1]
  ];
  const short = { commander: '司', general: '军', division: '师', brigade: '旅', regiment: '团', battalion: '营', company: '连', platoon: '排', engineer: '工', bomb: '炸', mine: '雷', flag: '旗' };

  function piecesFor(side) {
    const arr = [];
    for (const [kind, label, rank, count] of template) {
      for (let i = 0; i < count; i++) arr.push({ id: `${side}-${kind}-${i}`, side, kind, label, short: short[kind], rank, position: null, alive: true, revealed: false });
    }
    return arr;
  }

  function createRng(seed) {
    let x = (seed >>> 0) || 123456789;
    return {
      next() { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; },
      get seed() { return x >>> 0; }
    };
  }

  function shuffle(a, rng) {
    const x = [...a];
    for (let i = x.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [x[i], x[j]] = [x[j], x[i]];
    }
    return x;
  }

  function setupAllowed(p, pos) {
    const n = B.byId[pos];
    if (!n || n.owner !== p.side || n.type === 'camp') return false;
    if (p.kind === 'flag') return n.type === 'headquarters';
    if (p.kind === 'mine') return p.side === 'red' ? n.row >= 11 : n.row <= 2;
    if (p.kind === 'bomb') return p.side === 'red' ? n.row !== 7 : n.row !== 6;
    return true;
  }

  function assignDefault(state) {
    const rng = createRng(state.seed);
    for (const side of ['red', 'blue']) {
      const pieces = state.pieces.filter(p => p.side === side);
      const flag = pieces.find(p => p.kind === 'flag');
      flag.position = B.hq[side][Math.floor(rng.next() * B.hq[side].length)];
      flag.revealed = state.mode === '明棋';
      const used = new Set([flag.position]);
      const order = p => p.kind === 'mine' ? 0 : p.kind === 'bomb' ? 1 : 2;
      for (const p of pieces.filter(p => p.kind !== 'flag').sort((a, b) => order(a) - order(b))) {
        const slots = shuffle(B.setupSlots(side).filter(x => !used.has(x)), rng);
        const pos = slots.find(x => setupAllowed(p, x));
        if (!pos) throw new Error(`无法为${side}${p.label}生成合法布阵`);
        p.position = pos;
        p.revealed = state.mode === '明棋';
        used.add(pos);
      }
    }
  }

  function setupFlip(state) {
    const rng = createRng(state.seed);
    const positions = shuffle(B.flipSlots, rng).slice(0, C.flipPieceCount);
    const all = shuffle([...state.pieces], rng);
    all.forEach((p, i) => {
      p.position = positions[i];
      p.revealed = false;
      p.flipColor = p.side;
      p.side = 'unassigned';
    });
  }

  function assignFlipSides(state, firstColor) {
    state.flipAssigned = true;
    state.flipFirst = firstColor;
    for (const p of state.pieces) p.side = p.flipColor === firstColor ? 'red' : 'blue';
  }

  function createState(mode = '明棋', opponent = 'ai', difficulty = 'medium', seed = 42) {
    const state = {
      version: 1,
      ruleVersion: C.ruleVersion,
      mode,
      opponent,
      difficulty,
      phase: 'playing',
      turn: 'red',
      humanSide: 'red',
      aiSide: 'blue',
      viewerSide: 'red',
      selected: null,
      round: 1,
      moveCount: 0,
      history: [],
      replay: [],
      logs: [],
      captures: { red: [], blue: [] },
      undoLeft: { red: C.maxUndo, blue: C.maxUndo },
      pieces: [...piecesFor('red'), ...piecesFor('blue')],
      flipAssigned: false,
      flipFirst: null,
      seed,
      rngState: seed,
      result: null,
      lastMove: null,
      hintMove: null,
      noCapturePlies: 0,
      turnStartedAt: Date.now(),
      settings: { sound: true, animation: true, showCombat: true, theme: 'classic' },
      createdAt: Date.now()
    };
    if (mode === '翻翻棋') setupFlip(state);
    else assignDefault(state);
    return state;
  }

  function snapshot(state) {
    return JSON.stringify({ ...state, history: [], selected: null, hintMove: null });
  }

  function restorePrevious(state) {
    if (!state.history.length) return null;
    const restored = deserializeState(state.history.pop());
    restored.history = state.history;
    restored.selected = null;
    restored.hintMove = null;
    return restored;
  }

  function compactHistory(state) {
    state.history = (state.history || []).map(raw => snapshot(deserializeState(raw)));
    return state;
  }

  function serializeState(state) {
    return JSON.stringify({ schemaVersion: 1, state });
  }

  function deserializeState(raw) {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return data.state || data;
  }

  window.JunqiState = {
    template, short, piecesFor, createRng, shuffle, setupAllowed,
    createState, assignFlipSides, snapshot, restorePrevious, compactHistory,
    serializeState, deserializeState
  };
})();
