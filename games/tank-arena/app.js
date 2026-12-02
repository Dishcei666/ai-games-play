(function () {
  'use strict';

  const engine = globalThis.TankArenaEngine;
  const botEngine = globalThis.TankArenaAI;
  const { createRenderer, HIT_ANIMATION_MS } = globalThis.TankArenaRenderer;
  const scoreEffects = globalThis.TankScoreFX;
  const byId = id => document.getElementById(id);
  const ui = Object.fromEntries([
    'tankBoard', 'roundValue', 'modeBadge', 'roundTime', 'readyCover', 'readyKeys', 'startButton',
    'roundCover', 'roundTitle', 'roundDescription', 'nextRoundButton', 'resultCover', 'resultTitle',
    'resultSummary', 'resultReason', 'playAgainButton', 'inspectButton', 'pauseCover', 'resumeButton',
    'boardInstructions', 'gameMessage', 'newGameButton', 'pauseButton', 'controlGroup',
    'scoreboard', 'keySequenceHint', 'mouseHelpLabel',
    'fireKeySettingsButton', 'fireKeyDialog', 'fireKeyStatus', 'closeFireKeyButton', 'resetFireKeysButton',
    'tankRecord', 'soundToggle', 'boardSoundToggle', 'rulesButton', 'confirmDialog', 'confirmDescription',
    'cancelConfirmButton', 'confirmActionButton', 'rulesDialog', 'closeRulesButton',
  ].map(id => [id, byId(id)]));
  const seats = Array.from(document.querySelectorAll('.tank-score')).map((card, index) => ({
    card, label: byId('playerLabel' + index), info: byId('playerInfo' + index), score: byId('playerScore' + index),
  }));
  const modeButtons = Array.from(document.querySelectorAll('[data-mode]'));
  const controlButtons = Array.from(document.querySelectorAll('[data-control]'));
  const helpRows = Array.from(document.querySelectorAll('[data-control-help]'));
  const fireKeyButtons = Array.from(ui.fireKeyDialog.querySelectorAll('[data-player]'));
  const fireKeyLabels = [0, 1].map(player => Array.from(document.querySelectorAll('[data-fire-key="' + player + '"]')));
  const renderer = createRenderer(ui.tankBoard, ui.tankBoard.closest('.tank-workspace'), () => playAudio('hit'));
  const MODES = {
    ai: { label: '单人对战', count: 2 },
    local: { label: '双人对战', count: 2 },
    mixed: { label: '双人 + 电脑', count: 3 },
    three: { label: '三人对战', count: 3 },
  };
  const MOVEMENT_KEYS = [
    { forward: 'KeyE', reverse: 'KeyD', left: 'KeyS', right: 'KeyF' },
    { forward: 'ArrowUp', reverse: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
  ];
  const MOVEMENT_CODES = new Set(MOVEMENT_KEYS.flatMap(keys => Object.values(keys)));
  const DRIVE_HINTS = ['EDSF', '方向键'];
  const DEFAULT_FIRE_KEYS = [{ code: 'KeyQ', label: 'Q' }, { code: 'KeyM', label: 'M' }];
  const PRINTABLE_FIRE_KEY = /^(?:Key[A-Z]|Digit[0-9]|Numpad[0-9]|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Backquote|Comma|Period|Slash|IntlBackslash|IntlRo|IntlYen)$/;
  const FIRE_KEY_NAMES = {
    Space: '空格', Enter: 'Enter', ShiftLeft: '左 Shift', ShiftRight: '右 Shift',
    Backspace: '退格', Delete: '删除', Insert: 'Insert', Home: 'Home', End: 'End',
    PageUp: 'Page Up', PageDown: 'Page Down', NumpadEnter: '小键盘 Enter',
    NumpadAdd: '小键盘 +', NumpadSubtract: '小键盘 −',
    NumpadMultiply: '小键盘 ×', NumpadDivide: '小键盘 ÷', NumpadDecimal: '小键盘 .',
    NumpadComma: '小键盘 ,', NumpadEqual: '小键盘 =',
  };
  const MOUSE_CONTROL = 'mouse';
  const MOUSE_HINT = '鼠标引路 · 左键开火';
  const TARGET_SCORE = 5;
  const SOUNDS = {
    shot: ['square', 240, 100, .036, .08],
    bounce: ['sine', 485, 330, .01, .055],
    hit: ['triangle', 115, 40, .11, .18],
    pickup: ['sine', 340, 640, .055, .15],
    laser: ['triangle', 840, 155, .084, .185],
    'bomb-launch': ['square', 173, 79, .037, .1],
    'mine-laid': ['triangle', 260, 144, .033, .09],
    'mine-trigger': ['sine', 530, 790, .055, .12],
    blast: ['triangle', 156, 42, .14, .27],
  };
  const NEXT_ROUND_MS = 2500;
  const ROUND_COVER_DELAY_MS = 1000;
  const RESULT_COVER_DELAY_MS = 1750;
  const STORAGE_KEY = 'ai-games:tank-arena:v1';
  const held = new Set();
  const shotKeys = new Set();
  let pointer = null;
  let pointerShot = false;
  let game;
  let bot;
  let humanSeat;
  let waitingForFireKey = null;
  let started = false;
  let paused = false;
  let menuOpen = false;
  let hideResult = false;
  let roundDelay = 0;
  let actionNotice = null;
  let pending = null;
  let recorded = false;
  let frameId = 0;
  let lastFrame = 0;
  let audio = null;
  const lastSound = new Map();
  const { settings, record } = loadStorage();

  function loadStorage() {
    let saved;
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch {}
    const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
    return {
      settings: {
        mode: Object.hasOwn(MODES, saved?.mode) ? saved.mode : 'ai',
        control: saved?.control === MOUSE_CONTROL ? MOUSE_CONTROL : saved?.control === 1 ? 1 : 0,
        sound: saved?.sound !== false,
        fireKeys: loadFireKeys(saved?.fireKeys),
      },
      record: { wins: count(saved?.wins), losses: count(saved?.losses) },
    };
  }

  function gameFireCode(code) {
    return typeof code === 'string' && code !== 'KeyP' && !MOVEMENT_CODES.has(code) &&
      (PRINTABLE_FIRE_KEY.test(code) || Object.hasOwn(FIRE_KEY_NAMES, code));
  }

  function loadFireKeys(saved) {
    if (!Array.isArray(saved) || saved.length !== 2 || saved[0]?.code === saved[1]?.code ||
        !saved.every(key => gameFireCode(key?.code))) return DEFAULT_FIRE_KEYS.slice();
    return saved.map(({ code, label }) => ({
      code,
      label: typeof label === 'string' && label.length > 0 && label.length <= 24
        ? label : fireKeyName({ code, key: '' }),
    }));
  }

  function saveStorage() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...settings, ...record })); } catch {}
  }

  function setText(element, value) {
    const content = String(value);
    if (element.textContent !== content) element.textContent = content;
  }

  function setHidden(element, hidden) {
    if (element.hidden !== hidden) element.hidden = hidden;
  }

  function setAttribute(element, name, value) {
    if (element.getAttribute(name) !== value) element.setAttribute(name, value);
  }

  function aiIndex() {
    if (settings.mode === 'ai') return 1 - humanSeat;
    return settings.mode === 'mixed' ? 2 : -1;
  }

  function mouseSeat() {
    if (settings.mode === 'three') return 2;
    return settings.mode === 'ai' && settings.control === MOUSE_CONTROL ? humanSeat : -1;
  }

  function label(index) {
    return index === aiIndex() ? 'AI 对手' : '玩家 ' + (index + 1);
  }

  function winnerLabel(index) {
    return settings.mode === 'ai' && index === humanSeat ? '你' : label(index);
  }

  function isSettled() {
    return game.phase === 'finished';
  }

  function canTick() {
    return started && (!isSettled() || roundDelay > 0);
  }

  function dialogOpen() {
    return ui.confirmDialog.open || ui.rulesDialog.open || ui.fireKeyDialog.open;
  }

  function isSuspended() {
    return paused || menuOpen || document.hidden || dialogOpen();
  }

  function roundReason() {
    const outcome = game.roundOutcome;
    if (!outcome) return '';
    if (outcome.reason === 'timeout') return '时间到，仍有 ' + outcome.survivors.length + ' 辆坦克存活。';
    if (outcome.reason === 'mutual') return '所有坦克均被击毁，本回合无人得分。';
    const hit = game.hits.at(-1);
    if (!hit) return winnerLabel(game.roundWinner) + '最后存活。';
    const attack = {
      ricochet: '反弹弹', shell: '炮弹', laser: '激光', mine: '地雷碎片', bomb: '炸弹碎片', 'bomb-impact': '炸弹',
    }[hit.source] ?? '炮火';
    const shooter = hit.owner === hit.tank ? '自己的' : label(hit.owner) + '的';
    return label(hit.tank) + '被' + shooter + attack + '击毁。';
  }

  function updateStatus() {
    const ready = !started;
    const between = game.phase === 'between';
    const finished = isSettled();
    const hitPending = renderer.isHitPending();
    const pauseUnavailable = !canTick();
    const showPause = paused && !pauseUnavailable;
    const showImpact = between && game.tanks.some(tank => !tank.alive) &&
      roundDelay > NEXT_ROUND_MS - ROUND_COVER_DELAY_MS;
    ui.scoreboard.classList.toggle('is-suspended', isSuspended());
    setHidden(ui.readyCover, !ready);
    setHidden(ui.pauseCover, !showPause);
    setHidden(ui.roundCover, !between || showPause || showImpact);
    const showFinalImpact = roundDelay > HIT_ANIMATION_MS - RESULT_COVER_DELAY_MS;
    setHidden(ui.resultCover, !finished || hideResult || showPause || showFinalImpact || hitPending);
    if (ui.pauseButton.disabled !== pauseUnavailable) ui.pauseButton.disabled = pauseUnavailable;
    setAttribute(ui.pauseButton, 'aria-pressed', String(showPause));
    setText(ui.pauseButton, showPause ? '继续对战' : 'Ⅱ 暂停');
    setText(ui.roundValue, '第 ' + game.round + ' 回合');
    setText(ui.modeBadge, MODES[settings.mode].label);
    const seconds = Math.max(0, Math.ceil(game.timeLeft / 1000));
    const time = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
    setText(ui.roundTime, time);
    ui.roundTime.classList.toggle('is-low', started && seconds <= 10);
    const ammunition = Array(game.tanks.length).fill(engine.constants.MAX_SHELLS);
    for (const shell of game.shells) {
      if (!shell.kind) ammunition[shell.owner]--;
    }
    for (let index = 0; index < seats.length; index++) {
      const { card, label: name, info, score } = seats[index];
      const tank = game.tanks[index];
      setHidden(card, !tank);
      if (!tank) continue;
      card.classList.toggle('is-ai', index === aiIndex());
      const playerName = label(index);
      setText(name, settings.mode === 'ai' && index === humanSeat ? playerName + ' · 你' : playerName);
      if (renderer.isHitPending(index)) continue;
      card.classList.toggle('is-out', !tank.alive);
      const weapon = tank.weapon;
      const supply = weapon?.kind === 'mine' ? '地雷 ×' + weapon.charges
        : weapon?.kind === 'bomb' && weapon.projectileId !== undefined ? '碎片炸弹 · 再按引爆'
        : weapon ? engine.POWER_UPS[weapon.kind].label + ' · 就绪'
        : '弹药 ' + ammunition[index] + '/' + engine.constants.MAX_SHELLS;
      setText(info, tank.alive ? supply : '已淘汰');
      card.classList.toggle('has-weapon', tank.alive && Boolean(weapon));
      setAttribute(score, 'aria-label', playerName + '得分');
      if (!hitPending) {
        const points = game.scores[index];
        const gainedPoint = started && points > Number(score.textContent);
        setText(score, points);
        if (gainedPoint) scoreEffects.burst(score);
      }
    }
    if (showPause) setText(ui.gameMessage, '对战已暂停。');
    else if (hitPending) return;
    else if (finished) {
      const winner = winnerLabel(game.winner);
      setText(ui.resultTitle, winner + '赢得整场');
      setText(ui.resultSummary, game.scores.join(' – '));
      setText(ui.resultReason, roundReason());
      setText(ui.gameMessage, winner + '赢得整场 · ' + game.scores.join(' – '));
    } else if (between) {
      const result = game.roundWinner === null
        ? '本回合平局' : winnerLabel(game.roundWinner) + '最后存活，得 1 分';
      const reason = roundReason();
      setText(ui.roundTitle, result);
      setText(ui.roundDescription, reason);
      setText(ui.gameMessage, result + '。' + reason);
    } else if (game.phase === 'settling') setText(ui.gameMessage, '场上还有余弹或已触发的地雷，回合尚未结算。');
    else if (ready) setText(ui.gameMessage, '准备对战，先到 ' + TARGET_SCORE + ' 分获胜。');
    else if (actionNotice && game.timeLeft > actionNotice.until) setText(ui.gameMessage, actionNotice.text);
    else if (game.mines.some(mine => mine.triggeredBy !== null && mine.release === null)) {
      setText(ui.gameMessage, '雷盘上仍有坦克。全部驶离后引爆。');
    } else setText(ui.gameMessage, '对战进行中 · 先到 ' + TARGET_SCORE + ' 分获胜。');
  }

  function updateSettings() {
    const solo = settings.mode === 'ai';
    ui.controlGroup.hidden = !solo;
    modeButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === settings.mode)));
    const control = String(settings.control);
    controlButtons.forEach(button => setAttribute(button, 'aria-pressed', String(button.dataset.control === control)));
    helpRows.forEach(row => {
      const profile = row.dataset.controlHelp;
      row.hidden = solo ? profile !== control : profile === MOUSE_CONTROL && settings.mode !== 'three';
    });
    setText(ui.mouseHelpLabel, solo ? '鼠标' : '玩家 3');
    setHidden(ui.keySequenceHint, solo && control === MOUSE_CONTROL);
    settings.fireKeys.forEach((key, index) => {
      fireKeyLabels[index].forEach(element => setText(element, key.label));
    });
    let controls = MOUSE_HINT;
    if (!solo) {
      controls = 'P1：EDSF / ' + settings.fireKeys[0].label + ' · P2：方向键 / ' + settings.fireKeys[1].label;
      if (settings.mode === 'three') controls += ' · P3：鼠标';
    } else if (settings.control !== MOUSE_CONTROL) {
      controls = DRIVE_HINTS[control] + ' 驾驶 · ' + settings.fireKeys[control].label + ' 开火';
    }
    const fireLabels = solo ? settings.fireKeys[control]?.label : settings.fireKeys.map(key => key.label).join(' / ');
    const clickToStart = mouseSeat() >= 0;
    const ready = fireLabels && clickToStart ? '按 ' + fireLabels + ' 或点击场地开始'
      : fireLabels ? '按 ' + fireLabels + ' 开始' : '点击场地开始';
    setText(ui.readyKeys, ready);
    ui.readyCover.classList.toggle('is-pointer-ready', clickToStart);
    setText(ui.boardInstructions, controls + ' · P / Esc 暂停');
    setText(ui.tankRecord, '人机战绩 ' + record.wins + ' 胜 · ' + record.losses + ' 负');
    updateSound();
  }

  function selectFireKey(player, message) {
    waitingForFireKey = player;
    fireKeyButtons.forEach(button => setAttribute(button, 'aria-pressed', String(Number(button.dataset.player) === player)));
    setText(ui.fireKeyStatus, message);
  }

  function fireKeyName({ code, key }) {
    if (FIRE_KEY_NAMES[code]) return FIRE_KEY_NAMES[code];
    if (code.startsWith('Numpad')) return '小键盘 ' + code.slice(6);
    return key.length === 1 ? key.toUpperCase() : code;
  }

  function captureFireKey(event) {
    const player = waitingForFireKey;
    if (player === null) return;
    const { code } = event;
    if (code === 'Escape' || code === 'Tab') {
      if (code === 'Escape') event.preventDefault();
      selectFireKey(null, '已取消改键。');
      return;
    }
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (event.repeat) return;
    if (MOVEMENT_CODES.has(code) || code === 'KeyP') {
      setText(ui.fireKeyStatus, '这个键已用于驾驶或暂停，请换一个。');
      return;
    }
    const other = 1 - player;
    if (settings.fireKeys[other].code === code) {
      setText(ui.fireKeyStatus, '这个键是玩家 ' + (other + 1) + ' 的开火键，请换一个。');
      return;
    }
    if (!gameFireCode(code)) {
      setText(ui.fireKeyStatus, '请选择可用的键，例如字母、数字或空格。');
      return;
    }
    const label = fireKeyName(event);
    settings.fireKeys[player] = { code, label };
    saveStorage();
    updateSettings();
    selectFireKey(null, '玩家 ' + (player + 1) + ' 的开火键已保存为 ' + label + '。');
  }

  function updateSound() {
    ui.soundToggle.checked = settings.sound;
    setAttribute(ui.boardSoundToggle, 'aria-pressed', String(!settings.sound));
    ui.boardSoundToggle.title = settings.sound ? '静音' : '开启音效';
  }

  function changeSound(enabled) {
    settings.sound = enabled;
    updateSound();
    saveStorage();
    prepareAudio();
  }

  function resetInputs() {
    held.clear();
    shotKeys.clear();
    pointer = null;
    pointerShot = false;
    lastFrame = 0;
  }

  function syncLoop() {
    const running = canTick() && !isSuspended();
    if (running && !frameId) frameId = requestAnimationFrame(tick);
    if (!running && frameId) {
      cancelAnimationFrame(frameId);
      frameId = 0;
    }
  }

  function startMatch(playNow) {
    for (const seat of seats) {
      scoreEffects.clear(seat.score);
      setText(seat.score, '0');
    }
    humanSeat = settings.control === 1 ? 1 : 0;
    game = engine.createGame({ playerCount: MODES[settings.mode].count, targetScore: TARGET_SCORE });
    bot = aiIndex() >= 0 ? botEngine.createBot(aiIndex()) : null;
    started = playNow;
    paused = false;
    hideResult = false;
    roundDelay = 0;
    actionNotice = null;
    recorded = false;
    resetInputs();
    updateSettings();
    updateStatus();
    renderer.draw(game, aiIndex());
    if (playNow) ui.tankBoard.focus({ preventScroll: true });
    syncLoop();
  }

  function startPlaying() {
    if (started) return;
    started = true;
    resetInputs();
    prepareAudio();
    updateStatus();
    ui.tankBoard.focus({ preventScroll: true });
    syncLoop();
  }

  function nextRound() {
    if (game.phase !== 'between' || isSuspended()) return;
    const focusBoard = ui.roundCover.contains(document.activeElement);
    engine.nextRound(game);
    bot?.reset();
    roundDelay = 0;
    actionNotice = null;
    resetInputs();
    updateStatus();
    renderer.draw(game, aiIndex());
    if (focusBoard) ui.tankBoard.focus({ preventScroll: true });
    syncLoop();
  }

  function keyboardControls(index) {
    const key = MOVEMENT_KEYS[index];
    const fire = settings.fireKeys[index].code;
    return {
      throttle: Number(held.has(key.forward)) - Number(held.has(key.reverse)),
      turn: Number(held.has(key.right)) - Number(held.has(key.left)),
      fire: held.has(fire) || shotKeys.has(fire),
      firePressed: shotKeys.has(fire),
    };
  }

  function mouseControls(tank) {
    if (!pointer || !tank.alive) return { throttle: 0, turn: 0, fire: false };
    const dx = pointer.x - tank.x;
    const dy = pointer.y - tank.y;
    const bearing = Math.atan2(dy, dx) - tank.angle;
    const angle = Math.atan2(Math.sin(bearing), Math.cos(bearing));
    const far = Math.hypot(dx, dy) > engine.constants.TANK_RADIUS + 6;
    return {
      throttle: far && Math.abs(angle) < .75 ? 1 : 0,
      turn: far ? Math.max(-1, Math.min(1, angle * 4)) : 0,
      fire: pointerShot,
      firePressed: pointerShot,
    };
  }

  function tick(stamp) {
    frameId = 0;
    if (!canTick() || isSuspended()) return;
    const dt = lastFrame ? Math.min(64, stamp - lastFrame) : 0;
    lastFrame = stamp;
    if (dt > 0) {
      if (game.phase === 'between' || isSettled()) {
        shotKeys.clear();
        pointerShot = false;
        roundDelay = Math.max(0, roundDelay - dt);
        renderer.draw(game, aiIndex(), dt, false);
        if (game.phase === 'between' && roundDelay === 0) nextRound();
        else updateStatus();
      } else {
        const opponent = aiIndex();
        const pointerPlayer = mouseSeat();
        const controls = game.tanks.map((tank, index) => {
          if (index === opponent) return bot.controls(game, dt);
          if (index === pointerPlayer) return mouseControls(tank);
          return keyboardControls(settings.mode === 'ai' ? settings.control : index);
        });
        engine.step(game, controls, dt);
        shotKeys.clear();
        pointerShot = false;
        if (game.phase === 'between') roundDelay = NEXT_ROUND_MS;
        else if (isSettled()) roundDelay = HIT_ANIMATION_MS;
        renderer.draw(game, opponent, dt);
        for (const event of game.events) {
          if (event.type !== 'hit') playAudio(event.type);
          if (event.type === 'pickup' || event.type === 'mine-trigger') {
            const pickingUp = event.type === 'pickup';
            const who = winnerLabel(pickingUp ? event.owner : event.tank);
            const message = pickingUp ? '拾取了' + engine.POWER_UPS[event.kind].label + '。' : '压住了地雷。最后一辆坦克驶离雷盘后引爆。';
            actionNotice = {
              text: who + (who === '你' ? '' : ' ') + message,
              until: game.timeLeft - 2000,
            };
          }
        }
        if (isSettled() && !recorded) {
          recorded = true;
          if (settings.mode === 'ai') {
            if (game.winner === humanSeat) record.wins++;
            else record.losses++;
            saveStorage();
            updateSettings();
          }
        }
        updateStatus();
      }
    }
    syncLoop();
  }

  function setPaused(value, restoreFocus = true) {
    if (!canTick()) return;
    paused = value;
    resetInputs();
    updateStatus();
    if (paused && restoreFocus) ui.resumeButton.focus({ preventScroll: true });
    if (!paused) {
      ui.tankBoard.focus({ preventScroll: true });
      prepareAudio();
    }
    syncLoop();
  }

  function requestMatch(description, apply = () => {}, isSetting = false) {
    if (!started || isSettled()) {
      apply();
      startMatch(!isSetting);
      if (!isSetting) prepareAudio();
      return;
    }
    pending = apply;
    setText(ui.confirmDescription, description + '会结束当前进度并开始新局。本机战绩会保留。');
    ui.confirmDialog.returnValue = '';
    ui.confirmDialog.showModal();
    resetInputs();
    syncLoop();
  }

  function prepareAudio() {
    if (!settings.sound) return;
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Audio) return;
    try {
      if (!audio) audio = new Audio();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
    } catch {}
  }

  function playAudio(type) {
    if (!settings.sound || audio?.state !== 'running') return;
    const now = audio.currentTime;
    const sound = SOUNDS[type];
    if (!sound || now - (lastSound.get(type) ?? -Infinity) < (type === 'bounce' ? .10 : .045)) return;
    lastSound.set(type, now);
    const [shape, start, end, level, seconds] = sound;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = shape;
    oscillator.frequency.setValueAtTime(start, now);
    oscillator.frequency.exponentialRampToValueAtTime(end, now + seconds);
    gain.gain.setValueAtTime(level, now);
    gain.gain.exponentialRampToValueAtTime(.0001, now + seconds);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start(now);
    oscillator.stop(now + seconds + .02);
  }

  function dialogChanged() {
    resetInputs();
    updateStatus();
    syncLoop();
  }

  function restoreBoardFocus() {
    if (!isSuspended() && (!started || canTick())) ui.tankBoard.focus({ preventScroll: true });
  }

  function pageAway() {
    if (canTick() && !menuOpen && !dialogOpen()) setPaused(true, false);
    else dialogChanged();
  }

  ui.startButton.addEventListener('click', startPlaying);
  ui.readyCover.addEventListener('click', event => {
    if (event.target === ui.readyCover && mouseSeat() >= 0 && !isSuspended() &&
        renderer.point(game, event.clientX, event.clientY)) startPlaying();
  });
  ui.nextRoundButton.addEventListener('click', nextRound);
  ui.pauseButton.addEventListener('click', () => setPaused(!paused));
  ui.resumeButton.addEventListener('click', () => setPaused(false));
  ui.newGameButton.addEventListener('click', () => requestMatch('重新开局'));
  ui.playAgainButton.addEventListener('click', () => requestMatch('重新开局'));
  ui.inspectButton.addEventListener('click', () => {
    hideResult = true;
    updateStatus();
    ui.tankBoard.focus({ preventScroll: true });
  });
  modeButtons.forEach(button => button.addEventListener('click', () => {
    if (!started) ui.tankBoard.focus({ preventScroll: true });
    const mode = button.dataset.mode;
    if (mode === settings.mode) return;
    requestMatch('切换到' + MODES[mode].label, () => {
      settings.mode = mode;
      saveStorage();
    }, true);
  }));
  controlButtons.forEach(button => button.addEventListener('click', () => {
    if (!started) ui.tankBoard.focus({ preventScroll: true });
    const value = button.dataset.control;
    const control = value === MOUSE_CONTROL ? MOUSE_CONTROL : Number(value);
    if (control === settings.control || settings.mode !== 'ai') return;
    settings.control = control;
    saveStorage();
    resetInputs();
    if (!started) {
      humanSeat = control === 1 ? 1 : 0;
      bot = botEngine.createBot(aiIndex());
      renderer.draw(game, aiIndex());
    }
    updateSettings();
    updateStatus();
    if (canTick() && !isSuspended()) ui.tankBoard.focus({ preventScroll: true });
  }));
  ui.fireKeySettingsButton.addEventListener('click', () => {
    selectFireKey(null, '选择玩家，再按下新的开火键。');
    ui.fireKeyDialog.showModal();
    dialogChanged();
  });
  fireKeyButtons.forEach(button => button.addEventListener('click', () => {
    const player = Number(button.dataset.player);
    if (waitingForFireKey === player) selectFireKey(null, '已取消改键。');
    else selectFireKey(player, '按下玩家 ' + (player + 1) + ' 的新开火键，或按 Esc 取消。');
  }));
  ui.fireKeyDialog.addEventListener('keydown', captureFireKey);
  ui.resetFireKeysButton.addEventListener('click', () => {
    settings.fireKeys = DEFAULT_FIRE_KEYS.slice();
    saveStorage();
    updateSettings();
    selectFireKey(null, '已恢复默认开火键 Q、M。');
  });
  ui.closeFireKeyButton.addEventListener('click', () => ui.fireKeyDialog.close());
  ui.fireKeyDialog.addEventListener('close', () => {
    selectFireKey(null, '');
    dialogChanged();
    restoreBoardFocus();
  });
  ui.cancelConfirmButton.addEventListener('click', () => ui.confirmDialog.close());
  ui.confirmActionButton.addEventListener('click', () => ui.confirmDialog.close('start'));
  ui.confirmDialog.addEventListener('close', () => {
    const action = pending;
    pending = null;
    if (ui.confirmDialog.returnValue === 'start' && action) {
      action();
      startMatch(true);
      prepareAudio();
    } else dialogChanged();
  });
  ui.rulesButton.addEventListener('click', () => { ui.rulesDialog.showModal(); dialogChanged(); });
  ui.closeRulesButton.addEventListener('click', () => ui.rulesDialog.close());
  ui.rulesDialog.addEventListener('close', () => {
    dialogChanged();
    restoreBoardFocus();
  });
  ui.soundToggle.addEventListener('change', () => {
    changeSound(ui.soundToggle.checked);
    restoreBoardFocus();
  });
  ui.boardSoundToggle.addEventListener('click', () => {
    changeSound(!settings.sound);
    restoreBoardFocus();
  });

  const interactive = element => element instanceof Element && element.closest('button,input,select,textarea,a,summary,[contenteditable]');
  function firingKey(code) {
    return settings.mode === 'ai' ? settings.fireKeys[settings.control]?.code === code
      : settings.fireKeys.some(key => key.code === code);
  }

  function playableKey(code) {
    if (firingKey(code)) return true;
    if (settings.mode !== 'ai') return MOVEMENT_CODES.has(code);
    const movement = MOVEMENT_KEYS[settings.control];
    return Boolean(movement && Object.values(movement).includes(code));
  }

  document.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing || menuOpen || dialogOpen()) return;
    const { code } = event;
    if ((code === 'KeyP' || code === 'Escape') && canTick()) {
      event.preventDefault();
      if (!event.repeat) setPaused(!paused);
      return;
    }
    if (interactive(event.target) || isSuspended()) return;
    const boardEnter = code === 'Enter' && event.target === ui.tankBoard;
    if (!started && (boardEnter || firingKey(code))) {
      event.preventDefault();
      if (!event.repeat) startPlaying();
      return;
    }
    if (game.phase === 'between' && boardEnter) {
      event.preventDefault();
      if (!event.repeat) nextRound();
      return;
    }
    if (!started || game.phase === 'between' || isSettled() || !playableKey(code)) return;
    event.preventDefault();
    if (event.repeat && !held.has(code)) return;
    held.add(code);
    if (!event.repeat && firingKey(code)) shotKeys.add(code);
  });
  document.addEventListener('keyup', event => { held.delete(event.code); });
  function updatePointer(event) {
    const activeRound = game.phase === 'playing' || game.phase === 'settling';
    if (mouseSeat() < 0 || !started || !activeRound || isSuspended()) return false;
    pointer = renderer.point(game, event.clientX, event.clientY);
    return pointer !== null;
  }
  ui.tankBoard.addEventListener('pointermove', updatePointer);
  ui.tankBoard.addEventListener('pointerleave', () => { pointer = null; pointerShot = false; });
  ui.tankBoard.addEventListener('pointercancel', () => { pointer = null; pointerShot = false; });
  ui.tankBoard.addEventListener('pointerdown', event => {
    if (event.button === 0 && updatePointer(event)) {
      pointerShot = true;
      ui.tankBoard.focus({ preventScroll: true });
    }
  });
  document.addEventListener('collection-menu-change', event => {
    menuOpen = Boolean(event.detail?.open);
    dialogChanged();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pageAway();
    else dialogChanged();
  });
  window.addEventListener('blur', pageAway);
  window.addEventListener('pagehide', pageAway);
  window.addEventListener('resize', () => renderer.draw(game, aiIndex()));

  startMatch(false);
})();
