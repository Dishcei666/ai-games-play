(function () {
  'use strict';

  const carousel = document.getElementById('gameCarousel');
  const games = globalThis.GameCatalog.filter(game => game.ready);
  if (!carousel || games.length < 2) return;

  const stage = document.getElementById('carouselStage');
  const count = document.getElementById('carouselCount');
  const announcement = document.getElementById('carouselAnnouncement');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const cards = games.map(game => {
    const link = document.createElement('a');
    link.className = 'carousel-card';
    link.href = `games/${game.id}/index.html`;
    link.setAttribute('aria-label', game.name);

    const preview = document.createElement('img');
    preview.src = `assets/${game.id}-preview.svg`;
    preview.alt = '';

    const caption = document.createElement('span');
    caption.className = 'carousel-card-caption';
    const name = document.createElement('span');
    name.textContent = game.name;
    const action = document.createElement('small');
    action.textContent = `${game.action} →`;
    action.setAttribute('aria-hidden', 'true');
    caption.append(name, action);
    link.append(preview, caption);
    return link;
  });
  stage.append(...cards);

  let current = 0;
  let pointerOver = false;
  let inView = true;
  let timer;
  let wheelTotal = 0;
  let lastWheelTime = 0;
  let lastWheelStep = -Infinity;

  function schedule() {
    clearTimeout(timer);
    if (!motion.matches && inView && !document.hidden && !pointerOver && !carousel.contains(document.activeElement) && !document.querySelector('dialog[open]')) {
      timer = setTimeout(() => advance(1), 2000);
    }
  }

  function render() {
    const half = Math.floor(games.length / 2);
    const visibleDistance = 1;
    const focused = document.activeElement;
    cards.forEach((card, index) => {
      const slot = (index - current + games.length + half) % games.length - half;
      card.dataset.slot = slot;
      card.inert = Math.abs(slot) > visibleDistance;
      if (slot === 0) card.setAttribute('aria-current', 'true');
      else card.removeAttribute('aria-current');
    });
    if (cards.includes(focused) && focused.inert) cards[current].focus({ preventScroll: true });
    count.textContent = `${String(current + 1).padStart(2, '0')} / ${games.length}`;
  }

  function advance(direction, manual = false) {
    const focusOnCard = stage.contains(document.activeElement);
    current = (current + direction + games.length) % games.length;
    render();
    if (manual) {
      if (focusOnCard) cards[current].focus({ preventScroll: true });
      announcement.textContent = `${games[current].name}，第 ${current + 1} 项，共 ${games.length} 项`;
    }
    schedule();
  }

  document.getElementById('carouselPrev').addEventListener('click', () => advance(-1, true));
  document.getElementById('carouselNext').addEventListener('click', () => advance(1, true));
  carousel.addEventListener('wheel', event => {
    if (event.ctrlKey || event.metaKey) return;
    const distance = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (!distance) return;
    event.preventDefault();

    const now = performance.now();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1;
    const delta = distance * unit;
    // Accumulate small touchpad movements and absorb wheel bursts during a turn.
    if (now - lastWheelStep < 350) {
      wheelTotal = 0;
      lastWheelTime = now;
      return;
    }
    if (now - lastWheelTime > 160 || Math.sign(wheelTotal) !== Math.sign(delta)) wheelTotal = 0;
    lastWheelTime = now;
    wheelTotal += delta;
    if (Math.abs(wheelTotal) < 40) return;

    wheelTotal = 0;
    lastWheelStep = now;
    advance(Math.sign(delta), true);
  }, { passive: false });
  carousel.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    advance(event.key === 'ArrowLeft' ? -1 : 1, true);
  });
  carousel.addEventListener('pointerenter', event => {
    if (event.pointerType === 'touch') return;
    pointerOver = true;
    schedule();
  });
  carousel.addEventListener('pointerleave', () => {
    pointerOver = false;
    wheelTotal = 0;
    schedule();
  });
  carousel.addEventListener('focusin', schedule);
  carousel.addEventListener('focusout', () => queueMicrotask(schedule));
  document.addEventListener('collection-menu-change', () => queueMicrotask(schedule));
  document.addEventListener('visibilitychange', schedule);
  motion.addEventListener('change', schedule);
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      schedule();
    });
    observer.observe(stage);
  }

  render();
  carousel.hidden = false;
  schedule();
})();
