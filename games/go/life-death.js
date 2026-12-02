/* Conservative unconditional-life analysis; an unproved chain is not dead. */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.GoLifeDeath = factory(root.GoEngine);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E) {
  'use strict';
  function analyze(game) {
    const { board, size } = game, seen = new Set(), groups = [], at = Array(board.length).fill(-1), regions = [];
    for (let index = 0; index < board.length; index++) if (board[index] && !seen.has(index)) {
      const chain = E.groupAt(board, index, size), id = groups.length;
      for (const stone of chain.stones) { seen.add(stone); at[stone] = id; }
      groups.push({ id, color: board[index], stones: chain.stones.slice(), liberties: chain.liberties.slice(), status: 'unknown', eyes: [] });
    }
    seen.clear();
    for (let index = 0; index < board.length; index++) if (!board[index] && !seen.has(index)) {
      const points = [], border = new Set(), colors = new Set(), stack = [index]; seen.add(index);
      while (stack.length) {
        const point = stack.pop(); points.push(point);
        for (const next of E.neighbors(point, size)) {
          if (board[next]) { colors.add(board[next]); border.add(at[next]); }
          else if (!seen.has(next)) { seen.add(next); stack.push(next); }
        }
      }
      if (colors.size === 1) regions.push({ points, color: colors.values().next().value, border: Array.from(border) });
    }
    // Restrict Benson's elimination to completely empty regions bordered by one
    // color. Regions containing enemy stones are deliberately never proved safe.
    for (const color of [E.BLACK, E.WHITE]) {
      const candidates = new Set(groups.filter(group => group.color === color).map(group => group.id));
      let activeRegions = regions.filter(region => region.color === color), changed = true;
      const vital = (region, id) => region.points.every(point => E.neighbors(point, size).some(next => at[next] === id));
      while (changed) {
        changed = false;
        activeRegions = activeRegions.filter(region => region.border.every(id => candidates.has(id)));
        for (const id of Array.from(candidates)) if (activeRegions.filter(region => vital(region, id)).length < 2) {
          candidates.delete(id); changed = true;
        }
      }
      activeRegions = activeRegions.filter(region => region.border.every(id => candidates.has(id)));
      for (const id of candidates) {
        groups[id].status = 'alive';
        groups[id].eyes = activeRegions.filter(region => vital(region, id)).map(region => region.points.slice());
      }
    }
    return { groups, alive: groups.filter(group => group.status === 'alive').flatMap(group => group.stones),
      unknown: groups.filter(group => group.status !== 'alive').flatMap(group => group.stones),
      method: 'conservative-benson-empty-regions', regions };
  }
  return Object.freeze({ analyze });
});
