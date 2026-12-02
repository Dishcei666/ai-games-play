(function () {
  const C = 5, R = 12;
  const id = (r, c) => 'r' + String(r).padStart(2, '0') + 'c' + String(c).padStart(2, '0');
  const hq = { blue: [id(1, 2), id(1, 4)], red: [id(12, 2), id(12, 4)] };
  const camp = {
    blue: [id(3, 2), id(3, 4), id(4, 3), id(5, 2), id(5, 4)],
    red: [id(8, 2), id(8, 4), id(9, 3), id(10, 2), id(10, 4)]
  };

  const nodes = [];
  for (let r = 1; r <= R; r++) {
    for (let c = 1; c <= C; c++) {
      const owner = r <= 6 ? 'blue' : 'red';
      const key = id(r, c);
      nodes.push({
        id: key,
        row: r,
        col: c,
        owner,
        type: hq[owner].includes(key) ? 'headquarters' : camp[owner].includes(key) ? 'camp' : 'station',
        rail: [2, 6, 7, 11].includes(r) || ([1, 5].includes(c) && r >= 2 && r <= 11)
      });
    }
  }
  const byId = Object.fromEntries(nodes.map(n => [n.id, n]));

  const edges = [];
  for (const n of nodes) {
    for (const m of nodes) {
      // 字符串比较保证每条边只记录一次；山界（第 6/7 行之间）只有三条通路
      if (n.id >= m.id) continue;
      const dr = Math.abs(n.row - m.row), dc = Math.abs(n.col - m.col);
      const border = n.row === 6 && m.row === 7;
      if (border) {
        if (dc === 0 && [1, 3, 5].includes(n.col)) edges.push([n.id, m.id]);
        continue;
      }
      if (dr + dc === 1 || (dr === 1 && dc === 1 && (n.type === 'camp' || m.type === 'camp'))) edges.push([n.id, m.id]);
    }
  }
  const roadMap = Object.fromEntries(nodes.map(n => [n.id, []]));
  for (const [a,b] of edges) { roadMap[a].push(b); roadMap[b].push(a); }
  const roads = key => (roadMap[key] || []).slice();
  const railEdges = edges.filter(([a, b]) => {
    const n = byId[a], m = byId[b];
    return n.rail && m.rail && (n.row === m.row || n.col === m.col);
  });
  const railMap = Object.fromEntries(nodes.map(n => [n.id, []]));
  for (const [a,b] of railEdges) { railMap[a].push(b); railMap[b].push(a); }
  const railNeighbors = key => (railMap[key] || []).slice();

  window.JunqiBoard = {
    C, R, nodes, byId, hq, camp, edges, railEdges, railNeighbors,
    orth: roads,
    setupSlots: side => nodes.filter(n => n.owner === side && n.type !== 'camp').map(n => n.id),
    flipSlots: nodes.filter(n => n.type !== 'camp').map(n => n.id),
    isHQ: key => byId[key]?.type === 'headquarters',
    isCamp: key => byId[key]?.type === 'camp',
    isRail: key => !!byId[key]?.rail,
    owner: key => byId[key]?.owner || 'neutral'
  };
})();
