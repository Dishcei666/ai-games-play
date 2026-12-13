(function () {
  'use strict';
  const games = new Map(globalThis.GameCatalog.filter(game => game.ready).map(game => [game.id, game]));
  const filters = document.getElementById('catalogFilters');
  const search = document.getElementById('catalogSearch');
  const random = document.getElementById('randomGame');
  const empty = document.getElementById('catalogEmpty');
  const result = document.getElementById('catalogResult');
  const cards = Array.from(document.querySelectorAll('.game-card[data-game]'));
  const normalize = value => value.normalize('NFKC').toLowerCase().replace(/\s/g, '');
  const entries = cards.map(card => {
    const game = games.get(card.dataset.game);
    return { card, category: game.category, text: normalize(`${game.name} ${game.id} ${game.summary}`) };
  });
  let category = '';
  let visible = cards;

  function filterGames() {
    const term = normalize(search.value);
    visible = [];
    for (const entry of entries) {
      entry.card.hidden = Boolean(category && entry.category !== category) || !entry.text.includes(term);
      if (!entry.card.hidden) visible.push(entry.card);
    }
    for (const button of filters.children) button.setAttribute('aria-pressed', String(button.value === category));
    empty.hidden = visible.length !== 0;
    random.disabled = !visible.length;
    result.textContent = `找到 ${visible.length} 款游戏`;
  }

  for (const group of new Set(['', ...entries.map(entry => entry.category)])) {
    const button = document.createElement('button');
    button.type = 'button';
    button.value = group;
    button.textContent = group || '全部';
    button.addEventListener('click', () => {
      category = group;
      filterGames();
    });
    filters.append(button);
  }
  search.addEventListener('input', filterGames);
  search.addEventListener('keydown', event => {
    if (event.isComposing || event.key !== 'Enter' || !visible.length) return;
    if (visible.length === 1) visible[0].click();
    else visible[0].focus();
  });
  document.getElementById('clearFilters').addEventListener('click', () => {
    search.value = category = '';
    filterGames();
    search.focus();
  });
  random.addEventListener('click', () => visible[Math.floor(Math.random() * visible.length)]?.click());
  filters.hidden = search.parentElement.hidden = random.hidden = false;
  filterGames();
  window.addEventListener('pageshow', filterGames);
})();
