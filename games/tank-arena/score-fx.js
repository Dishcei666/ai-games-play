(function (root) {
  'use strict';

  const clouds = [
    [-24, -17, 29, -4], [0, -25, 32, 12], [23, -16, 25, 18],
    [24, 10, 27, 28], [6, 22, 22, 32], [-23, 13, 23, 18],
  ];
  const fragments = [
    [-33, -26, 7, -132], [-13, -38, 6, -63], [17, -34, 7, 53],
    [35, -16, 6, 155], [34, 10, 6, 194], [-32, 15, 6, -173],
  ];

  function clear(score) {
    const effect = score.nextElementSibling;
    if (effect?.hasAttribute('data-score-burst')) effect.remove();
  }

  function particle(document, className, x, y, size, detail) {
    const element = document.createElement('span');
    element.className = className;
    element.style.setProperty('--burst-x', x + 'px');
    element.style.setProperty('--burst-y', y + 'px');
    element.style.setProperty('--burst-size', size + 'px');
    if (className === 'tank-score-smoke') element.style.setProperty('--burst-delay', detail + 'ms');
    else element.style.setProperty('--burst-spin', detail + 'deg');
    return element;
  }

  function burst(score) {
    clear(score);
    const document = score.ownerDocument;
    const effect = document.createElement('span');
    effect.className = 'tank-score-burst';
    effect.setAttribute('data-score-burst', '');
    effect.setAttribute('aria-hidden', 'true');
    for (const [x, y, size, delay] of clouds) {
      effect.append(particle(document, 'tank-score-smoke', x, y, size, delay));
    }
    for (const [x, y, size, spin] of fragments) {
      effect.append(particle(document, 'tank-score-shard', x, y, size, spin));
    }
    effect.addEventListener('animationend', event => {
      if (event.target === effect) effect.remove();
    });
    score.after(effect);
  }

  root.TankScoreFX = Object.freeze({ burst, clear });
})(globalThis);
