(function (root, factory) {
  'use strict';
  const engine = typeof module === 'object' && module.exports ? require('./engine.js') : root.TetrisEngine;
  const api = factory(engine, root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TetrisRenderer = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E, environment) {
  'use strict';
  const WIDTH = 320, HEIGHT = 640, CELL = 32;
  const TYPES = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];
  const PALETTE = Object.freeze({
    I: Object.freeze({ fill: '#3399b4', edge: '#24657b' }),
    O: Object.freeze({ fill: '#d6a535', edge: '#8f641a' }),
    T: Object.freeze({ fill: '#9c6bb4', edge: '#654078' }),
    S: Object.freeze({ fill: '#4d9c6d', edge: '#326649' }),
    Z: Object.freeze({ fill: '#c85e56', edge: '#873b36' }),
    J: Object.freeze({ fill: '#527eb9', edge: '#345583' }),
    L: Object.freeze({ fill: '#d28a40', edge: '#8b5626' }),
    G: Object.freeze({ fill: '#929f90', edge: '#63745f' })
  });
  const previews = new WeakMap();
  const clock = () => environment.performance && typeof environment.performance.now === 'function' ? environment.performance.now() : Date.now();
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  function shape(active) {
    if (!active || !TYPES.includes(active.type) || !E || typeof E.cells !== 'function') return [];
    try {
      const cells = E.cells(active);
      if (!Array.isArray(cells)) return [];
      return cells.map(cell => Array.isArray(cell) ? { x: cell[0], y: cell[1] } : cell).filter(cell => cell && Number.isInteger(cell.x) && Number.isInteger(cell.y));
    } catch (_) { return []; }
  }
  function rounded(ctx, x, y, w, h, radius) {
    ctx.beginPath();ctx.moveTo(x + radius, y);ctx.lineTo(x + w - radius, y);ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);ctx.quadraticCurveTo(x, y + h, x, y + h - radius);ctx.lineTo(x, y + radius);ctx.quadraticCurveTo(x, y, x + radius, y);ctx.closePath();
  }
  function tile(ctx, x, y, kind, ghost) {
    const colors = PALETTE[kind] || PALETTE.G, left = x * CELL + 1.4, top = y * CELL + 1.4, size = CELL - 2.8;
    ctx.save();
    if (ghost) {
      ctx.fillStyle = colors.fill;rounded(ctx,left + 1,top + 1,size - 2,size - 2,3);ctx.globalAlpha = .13;ctx.fill();
      ctx.globalAlpha = 1;ctx.lineWidth = 2.2;ctx.strokeStyle = colors.edge;ctx.stroke();
      ctx.globalAlpha = .8;ctx.fillStyle = colors.edge;ctx.fillRect(x * CELL + 14.5,y * CELL + 14.5,3,3);
    } else {
      ctx.fillStyle = '#4c594b30';rounded(ctx,left,top + 1.5,size,size,3);ctx.fill();
      const gradient = ctx.createLinearGradient(left,top,left + size,top + size);
      gradient.addColorStop(0,'#ffffff66');gradient.addColorStop(.43,colors.fill);gradient.addColorStop(1,colors.fill);
      ctx.fillStyle = colors.fill;rounded(ctx,left,top,size,size,3);ctx.fill();ctx.fillStyle = gradient;ctx.fill();
      ctx.strokeStyle = colors.edge;ctx.lineWidth = 1.25;ctx.stroke();
      ctx.strokeStyle = '#ffffff52';ctx.lineWidth = 1;rounded(ctx,left + 2.6,top + 2.6,size - 5.2,size - 5.2,1.5);ctx.stroke();
      ctx.fillStyle = '#ffffff32';ctx.fillRect(left + 4,top + 3,size - 8,2);
    }
    ctx.restore();
  }
  function background(ctx) {
    ctx.fillStyle = '#dce4d6';ctx.fillRect(0,0,WIDTH,HEIGHT);
    for (let band = 0; band < 4; band++) if (band % 2) {ctx.fillStyle = '#d4decd';ctx.fillRect(0,band * 5 * CELL,WIDTH,5 * CELL);}
    ctx.beginPath();
    for (let col = 0; col <= 10; col++) {ctx.moveTo(col * CELL + .5,0);ctx.lineTo(col * CELL + .5,HEIGHT);}
    for (let row = 0; row <= 20; row++) {ctx.moveTo(0,row * CELL + .5);ctx.lineTo(WIDTH,row * CELL + .5);}
    ctx.lineWidth = 1;ctx.strokeStyle = '#a7b59c';ctx.stroke();
    ctx.fillStyle = '#fffefa5c';ctx.fillRect(0,0,WIDTH,3);
  }
  function create(canvas) {
    const ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    const reducedQuery = typeof environment.matchMedia === 'function' ? environment.matchMedia('(prefers-reduced-motion: reduce)') : null;
    let disposed = false, seenEvent = -1, effect = null;
    function draw(game, options = {}) {
      if (disposed || !ctx) return false;
      const dpr = Math.max(1,Math.min(2,finite(environment.devicePixelRatio) ? environment.devicePixelRatio : 1));
      // Keep the fixed logical grid while matching the actual displayed size.
      // CSS sets both dimensions, so backing-store changes cannot resize layout.
      const bounds = typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null;
      const displayWidth = bounds && finite(bounds.width) && bounds.width > 0 ? bounds.width : WIDTH;
      const targetWidth = Math.round(displayWidth * dpr),targetHeight = targetWidth * 2;
      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {canvas.width = targetWidth;canvas.height = targetHeight;}
      ctx.setTransform(targetWidth / WIDTH,0,0,targetHeight / HEIGHT,0,0);ctx.clearRect(0,0,WIDTH,HEIGHT);background(ctx);
      if (!game || !Array.isArray(game.board) || game.board.length !== 24) return false;
      const hidden = E && Number.isInteger(E.HIDDEN) ? E.HIDDEN : 4;
      const event = options.event || game.lastEvent, eventId = Number.isSafeInteger(game.eventId) ? game.eventId : 0;
      const now = finite(options.now) ? options.now : clock();
      const reduced = !!(reducedQuery && reducedQuery.matches);
      const animated = options.animation !== false && !reduced;
      if (eventId < seenEvent) {seenEvent = -1;effect = null;}
      if (eventId !== seenEvent) {
        seenEvent = eventId;effect = null;
        if (animated && event && Number.isInteger(event.cleared) && event.cleared > 0 && event.cleared <= 4) {
          effect = { at: now, cleared: event.cleared, rows: Array.isArray(event.rows) ? event.rows.filter(row => Number.isInteger(row) && row >= hidden && row < 24) : [] };
        }
      }
      if (!animated) effect = null;
      for (let row = hidden; row < 24; row++) for (let col = 0; col < 10; col++) {
        const value = game.board[row] && game.board[row][col];
        if (Number.isInteger(value) && value > 0 && value <= 8) tile(ctx,col,row - hidden,value === 8 ? 'G' : TYPES[value - 1],false);
      }
      if (game.status === 'playing' && game.active && options.ghost !== false && E && typeof E.ghost === 'function') {
        const shadow = E.ghost(game);
        for (const cell of shape(shadow)) if (cell.x >= 0 && cell.x < 10 && cell.y >= hidden && cell.y < 24) tile(ctx,cell.x,cell.y - hidden,game.active.type,true);
      }
      // 清行高光在当前块下方绘制，避免把新活动块染成其他颜色。
      if (effect) {
        const age = Math.max(0,now - effect.at), life = 1 - age / 340;
        if (life <= 0) effect = null;
        else {
          ctx.save();ctx.globalAlpha = life * .48;ctx.fillStyle = '#fffce6';
          for (const row of effect.rows) ctx.fillRect(0,(row - hidden) * CELL,WIDTH,CELL);
          ctx.globalAlpha = life * .76;ctx.strokeStyle = '#d2b66e';ctx.lineWidth = 1.5;
          for (const row of effect.rows) {const y = (row - hidden + .5) * CELL;ctx.beginPath();ctx.moveTo(WIDTH / 2 - (1 - life) * WIDTH / 2,y);ctx.lineTo(WIDTH / 2 + (1 - life) * WIDTH / 2,y);ctx.stroke();}
          ctx.restore();
        }
      }
      if (game.active) for (const cell of shape(game.active)) if (cell.x >= 0 && cell.x < 10 && cell.y >= hidden && cell.y < 24) tile(ctx,cell.x,cell.y - hidden,game.active.type,false);
      if (effect) {
        const life = Math.max(0,1 - Math.max(0,now - effect.at) / 340);
        ctx.save();ctx.globalAlpha = life;ctx.font = '600 17px "Microsoft YaHei",sans-serif';ctx.textAlign = 'center';ctx.textBaseline = 'middle';
        const label = effect.cleared === 4 ? '四行消除' : effect.cleared + ' 行消除', y = 99 - (1 - life) * 12;
        ctx.lineWidth = 4;ctx.strokeStyle = '#fffef8';ctx.strokeText(label,WIDTH / 2,y);ctx.fillStyle = '#8c7947';ctx.fillText(label,WIDTH / 2,y);ctx.restore();
      }
      return true;
    }
    function dispose() {disposed = true;effect = null;}
    return Object.freeze({draw,dispose});
  }
  function preview(container, type) {
    if (!container || typeof container.appendChild !== 'function') return false;
    const key = TYPES.includes(type) ? type : null;
    if (previews.has(container) && previews.get(container) === key) return true;
    const doc = container.ownerDocument || environment.document;
    if (!doc || typeof doc.createElement !== 'function') return false;
    container.textContent = '';
    if (!key) {const empty = doc.createElement('span');empty.className = 'preview-empty';empty.textContent = '—';container.appendChild(empty);container.setAttribute('aria-label','暂无方块');previews.set(container,key);return true;}
    const cells = shape({type:key,rotation:0,x:0,y:0});
    if (!cells.length) return false;
    const minX = Math.min(...cells.map(cell => cell.x)),minY = Math.min(...cells.map(cell => cell.y));
    const width = Math.max(...cells.map(cell => cell.x)) - minX + 1;
    const grid = doc.createElement('span');grid.className = 'mini-piece piece-' + key.toLowerCase();grid.style.gridTemplateColumns = 'repeat(' + width + ',var(--mini-cell))';grid.setAttribute('aria-hidden','true');
    for (const cell of cells) {const block = doc.createElement('i');block.className = 'mini-cell';block.style.gridColumn = String(cell.x - minX + 1);block.style.gridRow = String(cell.y - minY + 1);grid.appendChild(block);}
    container.appendChild(grid);container.setAttribute('role','img');container.setAttribute('aria-label',key + '形方块');previews.set(container,key);return true;
  }
  return Object.freeze({create,preview,PALETTE});
});
