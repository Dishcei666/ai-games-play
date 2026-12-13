(function () {
  'use strict';
  const root = new URL('../', document.currentScript.src);
  const page = document.body.dataset.page || 'home';
  const games = globalThis.GameCatalog;
  if (!Array.isArray(games)) throw new Error('游戏清单未加载，请先加载 assets/catalog.js。');
  const readyCount = games.filter(game => game.ready).length;
  const url = path => new URL(path, root).href;
  const gameUrl = id => url('games/' + id + '/index.html');
  const host = document.getElementById('siteHeader');
  if (!host) return;
  const brandMark = `<svg class="site-mark-art" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" focusable="false">
    <defs><linearGradient id="site-brand-clay" x1="10" y1="4" x2="54" y2="60" gradientUnits="userSpaceOnUse"><stop stop-color="#a65f4a"/><stop offset="1" stop-color="#7d4337"/></linearGradient></defs>
    <rect width="64" height="64" rx="15" fill="url(#site-brand-clay)"/>
    <rect x="3.5" y="3.5" width="57" height="57" rx="12" fill="none" stroke="#f6e1bc" stroke-opacity=".22"/>
    <path class="brand-glyph" d="M170 73Q202 76 212.5 78.5Q223 81 231 75.5Q239 70 238.5 67Q238 64 219.5 64.5Q201 65 170 63Q170 9 168.5-5Q167-19 164-24.5Q161-30 158.5-12.5Q156 5 156 61Q134 59 102 57Q99 28 86 10.5Q73-7 51.5-14.5Q30-22 49.5-10Q69 2 78 19.5Q87 37 89 55Q65 51 53.5 49.5Q42 48 34.5 47.5Q27 47 18 54Q9 61 20 61Q31 61 45 61.5Q59 62 89 65Q89 74 86 80Q83 86 89 85Q95 84 100.5 81Q106 78 104.5 75Q103 72 103 66Q117 67 156 71Q155 87 151.5 93Q148 99 161.5 95Q175 91 172.5 87.5Q170 84 170 73Z M137 134Q137 155 134 165Q125 164 109 162Q118 155 116 150.5Q114 146 107 127Q100 108 86.5 95Q73 82 61.5 78Q50 74 64.5 86Q79 98 90.5 119.5Q102 141 101 161L72 156Q63 155 54.5 162Q46 169 59 168.5Q72 168 92.5 170Q113 172 141.5 176Q170 180 180 183Q190 186 198 180Q206 174 197.5 172.5Q189 171 174.5 169.5Q160 168 146 166Q154 156 151.5 152Q149 148 149.5 133Q150 118 150.5 110Q151 102 144.5 93Q138 84 135.5 91.5Q133 99 123 106Q113 113 122.5 110.5Q132 108 134.5 111Q137 114 137 134Z M177 128Q173 134 165.5 141.5Q158 149 176.5 142.5Q195 136 199 127Q203 118 199.5 110.5Q196 103 189 112.5Q182 122 177 128Z M65 135Q74 145 71.5 131Q69 117 58.5 107.5Q48 98 46 107.5Q44 117 50 121Q56 125 65 135Z" transform="translate(10.54 45.43) scale(.17 -.17)" fill="#f8ead8" stroke="#f8ead8" stroke-width="5" stroke-linejoin="round" paint-order="stroke fill"/>
    <g class="brand-star" fill="#efc77e"><path d="M32 4.2c.65 2.8 2.05 4.2 4.85 4.85-2.8.65-4.2 2.05-4.85 4.85-.65-2.8-2.05-4.2-4.85-4.85 2.8-.65 4.2-2.05 4.85-4.85Z"/></g>
    <circle class="brand-piece brand-piece-gold" cx="16.1" cy="48.2" r="1.8" fill="#efc77e" stroke="#7d4337" stroke-width=".55"/>
    <circle class="brand-piece brand-piece-ivory" cx="38" cy="49.2" r="1.65" fill="#fff5e5" stroke="#7d4337" stroke-width=".55"/>
  </svg>`;
  host.className = 'site-header';
  host.innerHTML = `<a class="site-brand" href="${url('index.html')}" aria-label="AI 游戏集，返回游戏大厅"><span class="site-mark" aria-hidden="true">${brandMark}</span><span>AI 游戏集</span></a>
    <div class="site-nav-rail" id="siteNavRail">
      <button class="site-nav-step" id="navPrevious" type="button" aria-label="向左浏览游戏" aria-controls="siteNav" hidden><span aria-hidden="true">‹</span></button>
      <nav class="site-nav" id="siteNav" aria-label="主导航"><a href="${url('index.html')}" ${page === 'home' ? 'aria-current="page"' : ''}>游戏大厅</a>${games.map(g => `<a href="${gameUrl(g.id)}" ${page === g.id ? 'aria-current="page"' : ''}>${g.name}${g.ready ? '' : '<span class="nav-soon">筹备</span>'}</a>`).join('')}</nav>
      <button class="site-nav-step" id="navNext" type="button" aria-label="向右浏览游戏" aria-controls="siteNav" hidden><span aria-hidden="true">›</span></button>
    </div>
    <div class="site-header-end"><button class="site-menu-button" type="button" id="allGamesButton" aria-haspopup="dialog" aria-controls="collectionMenu" aria-expanded="false"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1" y="1" width="5" height="5" rx="1"/><rect x="10" y="1" width="5" height="5" rx="1"/><rect x="1" y="10" width="5" height="5" rx="1"/><rect x="10" y="10" width="5" height="5" rx="1"/></svg>全部游戏</button></div>`;
  const navigation = host.querySelector('.site-nav'), activeLink = navigation.querySelector('[aria-current="page"]');
  const rail = document.getElementById('siteNavRail');
  const previous = document.getElementById('navPrevious'), next = document.getElementById('navNext');
  function revealActiveLink() {
    if (!activeLink) return;
    const viewport = navigation.getBoundingClientRect(), current = activeLink.getBoundingClientRect();
    if (current.right > viewport.right) navigation.scrollLeft += current.right - viewport.right;
    else if (current.left < viewport.left) navigation.scrollLeft -= viewport.left - current.left;
  }
  function updateNavigation() {
    // Measure the links independently of the arrow buttons, so fitting them never toggles in a loop.
    const links = Array.from(navigation.children);
    const contentWidth = links.length ? links.at(-1).offsetLeft + links.at(-1).offsetWidth - links[0].offsetLeft : 0;
    const overflowing = contentWidth > rail.clientWidth + 1;
    previous.hidden = next.hidden = !overflowing;
    previous.disabled = navigation.scrollLeft <= 1;
    next.disabled = navigation.scrollLeft >= navigation.scrollWidth - navigation.clientWidth - 1;
  }
  function scrollNavigation(direction) {
    navigation.scrollBy({ left: direction * Math.max(160, navigation.clientWidth * .75),
      behavior: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
  previous.addEventListener('click', () => scrollNavigation(-1));
  next.addEventListener('click', () => scrollNavigation(1));
  navigation.addEventListener('scroll', updateNavigation, { passive: true });
  navigation.addEventListener('wheel', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    const direction = Math.sign(event.deltaY);
    if (!direction || (direction < 0 ? previous.disabled : next.disabled)) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? navigation.clientWidth : 1;
    navigation.scrollLeft += event.deltaY * unit;
    event.preventDefault();
  }, { passive: false });
  function resizeNavigation() {
    updateNavigation();
    revealActiveLink();
    updateNavigation();
  }
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resizeNavigation).observe(rail);
  else globalThis.addEventListener?.('resize', resizeNavigation);
  document.fonts?.ready.then(resizeNavigation);
  resizeNavigation();
  const dialog = document.createElement('dialog');
  dialog.id = 'collectionMenu';
  dialog.className = 'collection-dialog';
  dialog.setAttribute('aria-labelledby', 'collectionMenuTitle');
  const pending = games.length - readyCount;
  dialog.innerHTML = `<div class="collection-dialog-head"><div><h2 id="collectionMenuTitle">全部游戏</h2><p>${readyCount} 款已开放${pending ? ` · ${pending} 款筹备中` : ''}</p></div><button class="collection-close" type="button" aria-label="关闭游戏菜单">×</button></div>
    <div class="collection-menu-grid">${games.map(g => `<a class="collection-menu-item" href="${gameUrl(g.id)}" ${page === g.id ? 'aria-current="page"' : ''}><img src="${url('assets/' + g.id + '-preview.svg')}" alt="" width="68" height="54"><div><strong>${g.name}</strong><small>${!g.ready ? '筹备中' : page === g.id ? '当前游戏' : g.category}</small></div></a>`).join('')}</div>`;
  document.body.append(dialog);
  const button = document.getElementById('allGamesButton');
  let menuActive = false;
  button.addEventListener('click', () => {
    if (dialog.open) return;
    menuActive = true;
    document.dispatchEvent(new CustomEvent('collection-menu-change', { detail: { open: true } }));
    dialog.showModal();
    button.setAttribute('aria-expanded', 'true');
  });
  function finishMenuClose() {
    // Native close events can arrive after a new focus or a subsequent open.
    if (dialog.open || !menuActive) return;
    menuActive = false;
    button.setAttribute('aria-expanded', 'false');
    document.dispatchEvent(new CustomEvent('collection-menu-change', { detail: { open: false } }));
    if (!document.activeElement || document.activeElement === document.body) button.focus();
  }
  function closeMenu() {
    dialog.close();
    finishMenuClose();
  }
  dialog.querySelector('.collection-close').addEventListener('click', closeMenu);
  dialog.addEventListener('click', e => { if (e.target === dialog) { const r = dialog.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeMenu(); } });
  dialog.addEventListener('close', finishMenuClose);
  for (const cover of document.querySelectorAll('.game-pause-cover')) {
    const targets = cover.parentElement.querySelectorAll('[data-pause-blur]');
    let paused = false, previousFocus = null;
    function syncPauseAccess() {
      const covered = !cover.hidden;
      for (const target of targets) {
        target.inert = covered;
        target.setAttribute('aria-disabled', String(covered));
      }
      if (covered && !paused) {
        previousFocus = document.activeElement;
        // A region keeps navigation and the sidebar accessible while the board rests.
        if (!document.querySelector('dialog[open]')) cover.querySelector('button')?.focus({ preventScroll: true });
      } else if (!covered && paused && cover.contains(document.activeElement) && previousFocus?.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
      paused = covered;
    }
    new MutationObserver(syncPauseAccess).observe(cover, { attributes: true, attributeFilter: ['hidden'] });
    syncPauseAccess();
  }
})();

