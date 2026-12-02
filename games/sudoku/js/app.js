(function () {
  'use strict';
  const Engine = window.SudokuEngine;
  const $ = id => document.getElementById(id);
  const KEYS = { game: 'ai-collection.sudoku.game.v1', settings: 'ai-collection.sudoku.settings.v1', stats: 'ai-collection.sudoku.stats.v1' };
  const LABELS = { easy: '简单', medium: '中等', hard: '困难' };
  const isDifficulty = value => typeof value === 'string' && Object.hasOwn(LABELS, value);
  const DESCRIPTIONS = { easy: '以唯一候选和唯一位置为主，适合熟悉基础排除。', medium: '尝试锁定候选及数对；实际难度由逻辑求解检验。', hard: '尝试三数组、X-Wing 等推理；超出已有技巧会明确说明。' };
  const defaults = { related: true, same: true, conflict: true, autoNotes: false };
  const cellButtons = [], digitButtons = [];
  let state, selected = 0, noteMode = false, pendingHint = null, chosenDifficulty = 'easy', pendingNew = null, busy = false;
  let storageAvailable = true, restoreMessage = '', lastTick = performance.now(), clockRunning = false, collectionMenuOpen = false;
  let generationId = 0, pendingGeneration = null, generationSuspended = false, pageActive = true;
  let inputFeedback = null, feedbackRevision = 0, eraseFeedback = false, eraseRevision = 0;
  const generator = window.CollectionTasks.create({ workerUrl: 'js/generate-worker.js', timeoutMs: 8000, fallback: payload => Engine.generate(payload.difficulty, payload.seed) });
  let settings = { ...defaults }, stats = emptyStats();
  const serialNotes = notes => notes.map(list => list.slice());
  const freshNotes = () => Array.from({ length: 81 }, () => []);
  function emptyBuckets(){return Object.fromEntries(Object.keys(LABELS).map(d=>[d,{completed:0,bestMs:null}]));}
  const validBuckets=buckets=>buckets&&Object.keys(LABELS).every(d=>buckets[d]&&Number.isSafeInteger(buckets[d].completed)&&buckets[d].completed>=0&&(buckets[d].bestMs===null||Number.isFinite(buckets[d].bestMs)&&buckets[d].bestMs>=0));
  function emptyStats() { return { version:2,completed: 0, byDifficulty:emptyBuckets(),legacyByDifficulty:emptyBuckets(), recent: [] }; }
  function formatTime(ms) { const seconds = Math.floor(ms / 1000); const hours = Math.floor(seconds / 3600); return hours ? hours + ':' + String(Math.floor(seconds / 60) % 60).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0') : String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0'); }
  function message(text) { $('gameMessage').textContent = text; }
  function readJSON(key) {
    let raw;
    try { raw = localStorage.getItem(key); } catch (_) { storageAvailable = false; return null; }
    if (raw === null) return null;
    try { return JSON.parse(raw); } catch (_) { if (key === KEYS.game) restoreMessage = '上次进度未通过完整性检查，已为你准备新题。'; return null; }
  }
  function writeJSON(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (_) { storageAvailable = false; return false; } }
  function persistSettings() { writeJSON(KEYS.settings, { ...settings, difficulty: chosenDifficulty }); }
  function syncClock() { const now = performance.now(); if (state && clockRunning) state.elapsed += Math.max(0, now - lastTick); lastTick = now; clockRunning = Boolean(state && pageActive && !busy && !state.paused && !state.completed && !document.hidden && !collectionMenuOpen && !document.querySelector('dialog[open]')); }
  function renderClock() { $('timerText').textContent = formatTime(state ? state.elapsed : 0); }
  function validValues(values, puzzle) { return Array.isArray(values) && values.length === 81 && values.every((n, i) => Number.isInteger(n) && n >= 0 && n <= 9 && (!puzzle[i] || puzzle[i] === n)); }
  function validNotes(notes, values) { return Array.isArray(notes) && notes.length === 81 && notes.every((list, i) => Array.isArray(list) && list.length <= 9 && new Set(list).size === list.length && list.every(n => Number.isInteger(n) && n >= 1 && n <= 9) && (!values[i] || !list.length)); }
  function validFrame(frame, puzzle) { return frame && validValues(frame.values, puzzle) && validNotes(frame.notes, frame.values) && Number.isInteger(frame.selected) && frame.selected >= 0 && frame.selected < 81 && typeof frame.autoNotes === 'boolean'; }
  function restore() {
    const savedSettings = readJSON(KEYS.settings);
    if (savedSettings && typeof savedSettings === 'object') Object.keys(defaults).forEach(key => { if (typeof savedSettings[key] === 'boolean') settings[key] = savedSettings[key]; });
    if (savedSettings && typeof savedSettings === 'object' && isDifficulty(savedSettings.difficulty)) chosenDifficulty = savedSettings.difficulty;
    const savedStats = readJSON(KEYS.stats);
    if (savedStats && Number.isSafeInteger(savedStats.completed) && savedStats.completed >= 0 && validBuckets(savedStats.byDifficulty) && Array.isArray(savedStats.recent)&&(savedStats.version===undefined||savedStats.version===1||savedStats.version===2&&validBuckets(savedStats.legacyByDifficulty))) {
      if(savedStats.version===2&&validBuckets(savedStats.legacyByDifficulty)){stats.byDifficulty=savedStats.byDifficulty;stats.legacyByDifficulty=savedStats.legacyByDifficulty;}
      else stats.legacyByDifficulty=savedStats.byDifficulty;
      stats.completed=savedStats.completed;stats.recent=savedStats.recent.filter(r=>r&&typeof r.id==='string'&&isDifficulty(r.difficulty)&&Number.isFinite(r.elapsed)&&r.elapsed>=0&&Number.isSafeInteger(r.hints)&&r.hints>=0&&Number.isFinite(r.date)).slice(0,20).map(r=>({...r,gradeVersion:savedStats.version===2&&r.gradeVersion==='logic-v1'?'logic-v1':'clues-v1'}));
      writeJSON(KEYS.stats,stats);
    }
    const saved = readJSON(KEYS.game);
    if (!saved) return false;
    if (saved.version !== 1 || !saved.state || !isDifficulty(saved.state.difficulty)) { restoreMessage = '上次进度的格式已不兼容，已为你准备新题。'; return false; }
    const s = saved.state;
    try {
      if (!Engine.validatePuzzle(s.puzzle, s.solution) || !validValues(s.values, s.puzzle) || !validNotes(s.notes, s.values) || typeof s.id !== 'string' || s.id.length > 100 || !Number.isFinite(s.elapsed) || s.elapsed < 0 || s.elapsed > 31536000000 || !Number.isInteger(s.hints) || s.hints < 0 || typeof s.paused !== 'boolean' || typeof s.completed !== 'boolean' || s.completed !== Engine.isComplete(s.values) || !Array.isArray(s.history) || !Array.isArray(s.future) || s.history.length > 300 || s.future.length > 300 || !s.history.every(frame => validFrame(frame, s.puzzle)) || !s.future.every(frame => validFrame(frame, s.puzzle))) throw new Error('Invalid saved state');
      const rating=Engine.analyzeLogic(s.puzzle);if(s.gradeVersion==='logic-v1'&&s.difficulty!==rating.difficulty)throw new Error('Saved grade does not match puzzle');
      state = s;state.rating=rating;state.gradeVersion=s.gradeVersion==='logic-v1'?'logic-v1':'clues-v1';
      const types=s.hintTypes;state.hintTypes=types&&['logic','answer','legacy'].every(key=>Number.isSafeInteger(types[key])&&types[key]>=0)&&types.logic+types.answer+types.legacy===s.hints?{logic:types.logic,answer:types.answer,legacy:types.legacy}:{logic:0,answer:0,legacy:s.hints};
      selected = Number.isInteger(saved.selected) && saved.selected >= 0 && saved.selected < 81 ? saved.selected : Math.max(0, s.values.indexOf(0));
      noteMode = saved.noteMode === true;
      if (!savedSettings || !isDifficulty(savedSettings.difficulty)) chosenDifficulty = s.difficulty;
      restoreMessage = s.completed ? '已恢复你完成的题目，可以开始下一次挑战。' : s.paused ? '已恢复上次进度，点击「继续游戏」接着推理。' : '已恢复上次进度，欢迎回来继续推理。';
      if (settings.autoNotes && !state.completed) recomputeNotes();
      return true;
    } catch (_) { restoreMessage = '上次进度未通过完整性检查，已为你准备新题。'; return false; }
  }
  function persist() {
    if (!state) return;
    syncClock();
    const ok = writeJSON(KEYS.game, { version: 1, state, selected, noteMode });
    $('saveStatus').textContent = ok && storageAvailable ? '进度已存本机' : '当前无法保存';
    $('saveStatus').title = ok && storageAvailable ? '重新打开此页面可继续；仅保存在当前浏览器' : '浏览器存储不可用或空间不足，请保持当前页面打开';
  }
  function snapshot() { return { values: state.values.slice(), notes: serialNotes(state.notes), selected, autoNotes: settings.autoNotes }; }
  function invalidateHint() { pendingHint = null; $('hintPanel').hidden = true; $('hintButton').setAttribute('aria-expanded', 'false'); }
  function showInputFeedback(before) {
    const changed = state.values.findIndex((value, index) => value !== before[index]);
    if (changed < 0) return;
    const row = Math.floor(changed / 9), col = changed % 9, units = [Array.from({length:9}, (_,i) => row * 9 + i), Array.from({length:9}, (_,i) => i * 9 + col), Array.from({length:9}, (_,i) => (Math.floor(row / 3) * 3 + Math.floor(i / 3)) * 9 + Math.floor(col / 3) * 3 + i % 3)];
    const conflict = settings.conflict && Engine.conflicts(state.values).includes(changed);
    const completed = new Set(state.values[changed] && !conflict ? units.filter(unit => unit.every(index => state.values[index]) && new Set(unit.map(index => state.values[index])).size === 9).flat() : []);
    inputFeedback = {index: changed, kind: conflict ? 'conflict-feedback' : 'input-feedback', completed};
    const revision = ++feedbackRevision, owner = state.id;
    setTimeout(() => { if (revision !== feedbackRevision || !state || state.id !== owner) return; inputFeedback = null; renderBoard(); }, 320);
  }
  function recomputeNotes() { state.notes = state.values.map((value, i) => value ? [] : Engine.candidates(state.values, i)); }
  function clearPeerNotes(index, value) { const row = Math.floor(index / 9), col = index % 9; for (let i = 0; i < 81; i += 1) { const r = Math.floor(i / 9), c = i % 9; if (i !== index && state.notes[i].length && (r === row || c === col || Math.floor(r / 3) === Math.floor(row / 3) && Math.floor(c / 3) === Math.floor(col / 3))) state.notes[i] = state.notes[i].filter(n => n !== value); } }
  function commit(edit, text) {
    if (busy || !state || state.paused || state.completed) return false;
    const previous = snapshot();
    edit();
    if (settings.autoNotes) recomputeNotes();
    if (JSON.stringify(previous.values) === JSON.stringify(state.values) && JSON.stringify(previous.notes) === JSON.stringify(state.notes) && previous.autoNotes === settings.autoNotes) return false;
    state.history.push(previous); if (state.history.length > 300) state.history.shift();
    state.future = []; invalidateHint();
    if (text) message(text);
    syncClock();
    if (Engine.isComplete(state.values)) { state.completed = true; state.paused = false; syncClock(); recordCompletion(); }
    showInputFeedback(previous.values);
    persist(); render();
    if (state.completed) showCompletion();
    return true;
  }
  function selectCell(index, focus) { if (busy || !state || state.paused) return; selected = Math.max(0, Math.min(80, index)); renderBoard(); if (focus) cellButtons[selected].focus({ preventScroll: true }); }
  function disableAutoNotes() { if (!settings.autoNotes) return; settings.autoNotes = false; $('autoNotesSetting').checked = false; persistSettings(); }
  function inputNumber(value) {
    if (busy || !state || state.paused || state.completed) return;
    if (state.puzzle[selected]) { message('这是题目给定的数字，请选择一个空格。'); return; }
    if (noteMode) {
      if (state.values[selected]) { message('先擦除这个格子的答案，再记下候选数字。'); return; }
      commit(() => { disableAutoNotes(); const list = state.notes[selected]; state.notes[selected] = list.includes(value) ? list.filter(n => n !== value) : list.concat(value).sort((a, b) => a - b); }, '已更新手动笔记。');
    } else {
      commit(() => { const repeat = state.values[selected] === value; state.values[selected] = repeat ? 0 : value; state.notes[selected] = []; if (!repeat) clearPeerNotes(selected, value); }, '已填写。留意同行、同列与同宫是否重复。');
    }
  }
  function erase() {
    if (busy || !state || state.puzzle[selected] || state.paused || state.completed) return;
    const changed = commit(() => { if (!state.values[selected] && settings.autoNotes) disableAutoNotes(); state.values[selected] = 0; state.notes[selected] = []; }, '已擦除当前格。');
    if (changed) { eraseFeedback = true; const revision = ++eraseRevision; renderTools(); setTimeout(() => { if (revision !== eraseRevision) return; eraseFeedback = false; renderTools(); }, 260); }
  }
  function toggleNotes() { if (busy || !state || state.paused || state.completed) return; noteMode = !noteMode; renderTools(); persist(); message(noteMode ? '笔记模式：输入数字可添加或取消候选。' : '填数模式：输入数字作为这个格子的答案。'); }
  function undo(redo) {
    if (busy || !state || state.paused || state.completed) return;
    const from = redo ? state.future : state.history, to = redo ? state.history : state.future;
    if (!from.length) return;
    to.push(snapshot()); const frame = from.pop(); state.values = frame.values.slice(); state.notes = serialNotes(frame.notes); selected = frame.selected;
    settings.autoNotes = frame.autoNotes; $('autoNotesSetting').checked = settings.autoNotes; persistSettings();
    inputFeedback = null; feedbackRevision++; invalidateHint(); message(redo ? '已重做一步。' : '已撤销一步。'); persist(); render();
  }
  function fillCandidates() { commit(() => { recomputeNotes(); }, '已计算所有空格的候选数字。候选依据当前填写结果生成。'); }
  function showHint() {
    if (busy || !state || state.paused || state.completed) return;
    if (pendingHint) { selectCell(pendingHint.index, false); return; }
    const result = Engine.hint(state.puzzle, state.values);
    if (!result) { message('暂时没有可用提示，请检查当前填写是否存在矛盾。'); return; }
    if (!Number.isInteger(result.index) || result.index < 0 || result.index > 80 || state.puzzle[result.index] || !Number.isInteger(result.value) || result.value < 1 || result.value > 9) { message('提示暂时不可用，请继续检查候选数字。'); return; }
    pendingHint = { ...result, signature: state.values.join('') }; state.hints += 1;state.hintTypes[result.kind==='logic'?'logic':'answer']++; selected = result.index;
    $('hintTechnique').textContent = result.technique || '推理提示';
    $('hintKind').textContent=result.kind==='logic'?'逻辑推理 · 不读取答案作为推导依据':'答案辅助 · 已使用题目解答';
    $('hintExplanation').textContent = result.explanation || ('第 ' + (Math.floor(result.index / 9) + 1) + ' 行、第 ' + (result.index % 9 + 1) + ' 列可以填入 ' + result.value + '。');
    const location = index => '第' + (Math.floor(index / 9) + 1) + '行' + (index % 9 + 1) + '列';
    const evidence = [...new Set((result.focusCells || []).filter(index => index !== result.index))];
    if (!evidence.length) evidence.push(...(result.unitCells || []).filter(index => state.values[index]));
    $('hintEvidence').textContent = result.kind === 'logic' ? '1 · 依据：' + (evidence.length ? evidence.slice(0,4).map(location).join('、') + (evidence.length > 4 ? ' 等 ' + evidence.length + ' 格' : '') : '检查目标的同行、同列和同宫。') : '1 · 来源：这一步参考题目的唯一解，属于答案辅助。';
    const exclusions = result.eliminations || [];
    $('hintEliminations').textContent = result.kind === 'logic' ? '2 · 排除：' + (exclusions.length ? exclusions.slice(0,3).map(item => location(item.index) + ' 去掉 ' + item.values.join('、')).join('；') + (exclusions.length > 3 ? '，共 ' + exclusions.length + ' 项。' : '。') : '对照已有数字与候选，使用「' + result.technique + '」确认唯一位置。') : '2 · 说明：当前提示不声称已完成逻辑推导。';
    $('hintConclusion').textContent = '3 · 结论：' + location(result.index) + ' 填入 ' + result.value + '。';
    $('hintPanel').hidden = false; $('applyHintButton').textContent = '填入数字 ' + result.value;
    message(result.kind==='logic'?'金框是目标，绿色为推理依据，红色划线为可排除候选。阅读步骤后再填写。':'本次提示使用答案辅助，已单独计数。可先继续自主推理。'); persist(); render();
  }
  function applyHint() { if (!pendingHint || pendingHint.signature !== state.values.join('')) return; const h = pendingHint; selected = h.index; commit(() => { state.values[h.index] = h.value; state.notes[h.index] = []; clearPeerNotes(h.index, h.value); }, '已按提示填入数字 ' + h.value + '。'); }
  function pause(force) { if (busy || !state || state.completed) return; syncClock(); state.paused = typeof force === 'boolean' ? force : !state.paused; syncClock(); persist(); render(); message(state.paused ? '已暂停，棋盘已遮挡。' : '继续推理，祝你找到下一处突破。'); if (!state.paused) cellButtons[selected].focus({ preventScroll: true }); }
  function requestNew(kind, difficulty = chosenDifficulty) {
    if ($('newGameDialog').open || !isDifficulty(difficulty)) return;
    pendingNew = { kind, difficulty };
    $('newGameTitle').textContent = kind === 'restart' ? '重新挑战本题？' : '开始新的对局？';
    $('newGameDescription').textContent = kind === 'restart'
      ? '本题的填写、笔记和用时会清空，题目保持不变。'
      : '将生成一道' + LABELS[difficulty] + '数独。当前填写和笔记将被新题替换，本机纪录会保留。';
    openDialog('newGameDialog');
    syncGeneration();
    $('cancelNewGameButton').focus();
  }
  function finishNew(confirmed) {
    const request = pendingNew;
    pendingNew = null;
    closeDialog('newGameDialog');
    if (!confirmed || !request) { syncGeneration(); return; }
    chosenDifficulty = request.difficulty;
    renderDifficulty();
    persistSettings();
    startGame(request.kind);
  }
  function startGame(kind, previousRequest) {
    syncClock();generator.cancel();const token=++generationId;
    const request=previousRequest||{kind,difficulty:chosenDifficulty,seed:Date.now().toString(36)+'-'+Math.floor(performance.now()*1000)+'-'+token};
    busy=true;pendingGeneration=request;generationSuspended=false;syncClock();renderTools();$('newGameButton').disabled=false;$('newGameButton').textContent='重新生成新题';message('正在生成唯一解题目并检验实际推理难度…');
    if(document.hidden||collectionMenuOpen||$('newGameDialog').open){generationSuspended=true;message('生成已暂停，返回游戏后继续。');return;}
    const finish=()=>{busy=false;pendingGeneration=null;generationSuspended=false;syncClock();$('newGameButton').innerHTML='开始新游戏 <span aria-hidden="true">↗</span>';if(state)render();else renderTools();};
    const accept=(generated,source)=>{
      if(token!==generationId)return;
      if(!Engine.validatePuzzle(generated.puzzle,generated.solution))throw new Error('生成结果未通过唯一解校验');
      const rating=Engine.analyzeLogic(generated.puzzle),gradeVersion=kind==='restart'&&state?state.gradeVersion:'logic-v1',difficulty=gradeVersion==='logic-v1'?rating.difficulty:generated.difficulty,seed=kind==='restart'?generated.seed:request.seed;
      state={id:Date.now().toString(36)+'-'+seed,puzzle:generated.puzzle.slice(),solution:generated.solution.slice(),values:generated.puzzle.slice(),difficulty,seed,rating,gradeVersion,notes:freshNotes(),history:[],future:[],elapsed:0,hints:0,hintTypes:{logic:0,answer:0,legacy:0},completed:false,paused:false,counted:false};
      selected=Math.max(0,state.values.indexOf(0));noteMode=false;inputFeedback=null;feedbackRevision++;eraseFeedback=false;eraseRevision++;persistSettings();invalidateHint();if(settings.autoNotes)recomputeNotes();lastTick=performance.now();finish();
      message(kind==='restart'?'同一道题，换个思路再试一次。':(rating.difficulty!==request.difficulty?'本轮未找到所选档位，已采用实际评级为「'+LABELS[state.difficulty]+'」的唯一解题目。':'新题已准备好。')+(rating.solved?' 按已实现的逻辑技巧可推完。':' 这题超出当前逻辑技巧，后续可能需要答案辅助。')+(source==='fallback'?' 当前使用有界的本机兼容生成。':''));persist();
    };
    const failure=error=>{if(token!==generationId||error.name==='AbortError')return;finish();message('准备题目未能完成，原有进度已保留，请再试一次。');console.error('Sudoku generation failed:',error);};
    if(kind==='restart'&&state){try{accept({puzzle:state.puzzle,solution:state.solution,difficulty:state.difficulty,seed:state.seed,rating:state.rating,gradeVersion:state.gradeVersion});}catch(error){failure(error);}return;}
    generator.run(request).then(result=>{try{accept(result.value,result.source);}catch(error){failure(error);}},failure);
  }
  function syncGeneration() {
    const blocked = !pageActive || document.hidden || collectionMenuOpen || $('newGameDialog').open;
    if (blocked && busy && pendingGeneration && !generationSuspended) {
      generationId++;
      generator.cancel();
      generationSuspended = true;
      message('生成已暂停，返回游戏后继续。');
    } else if (!blocked && generationSuspended && pendingGeneration) {
      startGame(pendingGeneration.kind, pendingGeneration);
    }
  }
  function recordCompletion() {
    if (state.counted || stats.recent.some(r => r.id === state.id)) return;
    state.counted = true; stats.completed += 1;
    const record = (state.gradeVersion==='logic-v1'?stats.byDifficulty:stats.legacyByDifficulty)[state.difficulty]; record.completed += 1;
    if (!state.hints && (record.bestMs === null || state.elapsed < record.bestMs)) record.bestMs = Math.round(state.elapsed);
    stats.recent.unshift({ id: state.id, difficulty: state.difficulty, elapsed: Math.round(state.elapsed), hints: state.hints,hintTypes:{...state.hintTypes},gradeVersion:state.gradeVersion,date: Date.now() }); stats.recent = stats.recent.slice(0, 20); writeJSON(KEYS.stats, stats);
  }
  function showCompletion() { $('completeDescription').textContent = (state.gradeVersion==='logic-v1'?'逻辑评级 · ':'旧线索档位 · ')+LABELS[state.difficulty] + '数独已完成' + (state.hints ? ' · 使用提示辅助' : ' · 独立推理完成'); $('completeTime').textContent = formatTime(state.elapsed); $('completeHints').textContent = state.hints; message('恭喜完成！你的每一行、每一列、每一宫都恰好包含 1 至 9。'); openDialog('completeDialog'); }
  function renderBoard() {
    const selectedValue = state.values[selected], row = Math.floor(selected / 9), col = selected % 9;
    const conflicts = settings.conflict ? new Set(Engine.conflicts(state.values)) : new Set();
    cellButtons.forEach((button, index) => {
      const r = Math.floor(index / 9), c = index % 9, value = state.values[index];
      const evidence=Boolean(pendingHint?.kind==='logic'&&pendingHint.focusCells?.includes(index)),removed=pendingHint?.eliminations?.filter(item=>item.index===index).flatMap(item=>item.values)||[];
      button.className = 'sudoku-cell' + (state.puzzle[index] ? ' given' : '') + (settings.related && (r === row || c === col || Math.floor(r / 3) === Math.floor(row / 3) && Math.floor(c / 3) === Math.floor(col / 3)) ? ' related' : '') + (settings.same && selectedValue && value === selectedValue ? ' same-number' : '') + (index === selected ? ' selected' : '') + (conflicts.has(index) ? ' conflict' : '')+(pendingHint?.unitCells?.includes(index)?' hint-unit':'')+(evidence?' hint-evidence':'')+(removed.length?' hint-exclusion':'') + (pendingHint && pendingHint.index === index ? ' hint-target' : '');
      if (inputFeedback?.index === index) button.className += ' ' + inputFeedback.kind;
      if (inputFeedback?.completed.has(index)) button.className += ' unit-complete';
      button.tabIndex = index === selected ? 0 : -1;
      button.setAttribute('aria-selected', String(index === selected)); button.setAttribute('aria-readonly', String(Boolean(state.puzzle[index])));
      button.setAttribute('aria-label', '第 ' + (r + 1) + ' 行，第 ' + (c + 1) + ' 列，' + (value ? value + (state.puzzle[index] ? '，题目给定' : '，已填') : state.notes[index].length ? '笔记 ' + state.notes[index].join('、') : '空格') + (conflicts.has(index) ? '，存在重复冲突' : '')+(evidence?'，提示推理依据':'')+(removed.length?'，可排除候选 '+removed.join('、'):''));
      button.disabled = busy || state.paused;
      button.textContent = '';
      if (value) button.textContent = value;
      else if (state.notes[index].length||pendingHint?.candidates?.[index]) {
        const shown=pendingHint?.candidates?.[index]||state.notes[index];
        const notes = document.createElement('span'); notes.className = 'cell-notes'; notes.setAttribute('aria-hidden', 'true');
        for (let number = 1; number <= 9; number += 1) { const item = document.createElement('span'); if (shown.includes(number)) { item.textContent = number; if (settings.same && selectedValue === number) item.className = 'note-same';if(removed.includes(number))item.className='note-excluded';else if(evidence)item.className+=' note-evidence'; } notes.appendChild(item); }
        button.appendChild(notes);
      }
    });
    $('sudokuBoard').setAttribute('aria-hidden', String(state.paused)); $('sudokuBoard').inert = state.paused;
    $('pauseCover').hidden = !state.paused;
    const filled = state.values.filter(Boolean).length, given = state.puzzle.filter(Boolean).length;
    const progress = Math.round((filled - given) / (81 - given) * 100);
    $('filledCount').textContent = '已填 ' + filled + ' / 81'; $('progressText').textContent = progress + '%'; $('progressBar').style.width = progress + '%';
    $('conflictBadge').textContent = !settings.conflict ? '冲突提醒已关闭' : conflicts.size ? conflicts.size + ' 格重复' : state.completed ? '完美收官' : '从容推理';
    $('conflictBadge').classList.toggle('has-conflict', conflicts.size > 0);
    $('boardDifficulty').textContent = state.rating?state.rating.label:LABELS[state.difficulty];
    $('puzzleRating').textContent=(state.gradeVersion==='logic-v1'?'实际技巧评级':'旧题重新分析')+'：'+(state.rating?.label||LABELS[state.difficulty])+'。'+(state.rating?.solved?'该题已由逻辑技巧完整解出。':'当前技巧未完整解出，答案辅助会单独标记。');
  }
  function renderTools() {
    const disabled = busy || !state || state.paused || state.completed;
    digitButtons.forEach((button, index) => { const count = state ? state.values.filter(n => n === index + 1).length : 0; button.disabled = disabled; button.classList.toggle('digit-complete', count === 9); button.querySelector('.remaining').textContent = Math.max(0, 9 - count); button.setAttribute('aria-label', '输入数字 ' + (index + 1) + '，还可填 ' + Math.max(0, 9 - count) + ' 个'); });
    $('numberPad').classList.toggle('notes-mode', noteMode); $('inputModeLabel').textContent = noteMode ? '记下候选' : '填入数字';
    $('noteButton').setAttribute('aria-pressed', String(noteMode));
    $('hintButton').setAttribute('aria-expanded', String(Boolean(pendingHint))); $('eraseButton').classList.toggle('action-feedback', eraseFeedback);
    ['noteButton', 'eraseButton', 'hintButton', 'candidatesButton', 'applyHintButton'].forEach(id => { $(id).disabled = disabled; });
    $('undoButton').disabled = disabled || !state.history.length; $('redoButton').disabled = disabled || !state.future.length;
    $('pauseButton').disabled = busy || !state || state.completed; $('restartButton').disabled = busy || !state;
    $('pauseButton').setAttribute('aria-label', state && state.paused ? '继续游戏' : '暂停游戏'); $('pauseButton').setAttribute('aria-pressed', String(Boolean(state && state.paused))); $('pauseIcon').textContent = state && state.paused ? '▷' : 'Ⅱ';
    $('hintCount').textContent = state ? state.hints : 0;
    $('hintTypeCounts').textContent=state?'逻辑 '+state.hintTypes.logic+' · 答案辅助 '+state.hintTypes.answer+(state.hintTypes.legacy?' · 旧版未分类 '+state.hintTypes.legacy:''):'';
  }
  function renderDifficulty() { document.querySelectorAll('[data-difficulty]').forEach(button => { button.setAttribute('aria-pressed', String(button.dataset.difficulty === chosenDifficulty)); }); $('difficultyDescription').textContent = DESCRIPTIONS[chosenDifficulty]; }
  function renderStats() { $('completedTotal').textContent = stats.completed; const legacy=state.gradeVersion!=='logic-v1',best=(legacy?stats.legacyByDifficulty:stats.byDifficulty)[state.difficulty].bestMs; $('bestTime').textContent = best === null ? '—' : formatTime(best); $('bestTimeLabel').textContent = (legacy?'旧线索 · ':'逻辑 · ')+LABELS[state.difficulty] + '最佳'; }
  function render() { if(state){renderBoard();renderStats();}renderTools(); renderClock(); renderDifficulty(); }
  function openDialog(id) { const dialog = $(id); syncClock(); if (!dialog.open) dialog.showModal(); syncClock(); }
  function closeDialog(id) { $(id).close(); syncClock(); }
  function showRecords() {
    $('recordsSummary').textContent = '';
    for(const [source,buckets] of [['逻辑评级',stats.byDifficulty],['旧线索档位',stats.legacyByDifficulty]])Object.keys(LABELS).forEach(d => { const box = document.createElement('div'); box.className = 'record-summary'; const label = document.createElement('span'); label.textContent = source+' · '+LABELS[d]; const time = document.createElement('b'); time.textContent = buckets[d].bestMs === null ? '—' : formatTime(buckets[d].bestMs); const count = document.createElement('small'); count.textContent = '已完成 ' + buckets[d].completed + ' 题'; box.append(label, time, count); $('recordsSummary').appendChild(box); });
    $('recordsList').textContent = '';
    if (!stats.recent.length) { const empty = document.createElement('div'); empty.className = 'empty-record'; empty.textContent = '完成第一道题，留下你的专注记录。'; $('recordsList').appendChild(empty); }
    stats.recent.forEach(record => { const item = document.createElement('div'); item.className = 'record-item'; const diff = document.createElement('strong'); diff.textContent = (record.gradeVersion==='logic-v1'?'逻辑 · ':'旧线索 · ')+LABELS[record.difficulty]; const time = document.createElement('span'); time.textContent = formatTime(record.elapsed); const assist = document.createElement('span'); assist.className = 'assisted'; assist.textContent = record.hints ? '提示 ' + record.hints + ' 次' : '独立完成'; const date = document.createElement('time'); date.textContent = new Date(record.date).toLocaleDateString('zh-CN'); item.append(diff, time, assist, date); $('recordsList').appendChild(item); });
    openDialog('recordsDialog');
  }
  function buildBoard() {
    for (let r = 0; r < 9; r += 1) {
      const row = document.createElement('div'); row.className = 'sudoku-row'; row.setAttribute('role', 'row'); row.setAttribute('aria-rowindex', r + 1);
      for (let c = 0; c < 9; c += 1) { const index = r * 9 + c, cell = document.createElement('button'); cell.type = 'button'; cell.className = 'sudoku-cell'; cell.dataset.index = index; cell.setAttribute('role', 'gridcell'); cell.setAttribute('aria-colindex', c + 1); cell.addEventListener('click', () => selectCell(index, false)); row.appendChild(cell); cellButtons.push(cell); }
      $('sudokuBoard').appendChild(row);
    }
    for (let value = 1; value <= 9; value += 1) { const button = document.createElement('button'); button.type = 'button'; button.className = 'number-button'; button.dataset.number = value; const number = document.createElement('span'); number.textContent = value; const remaining = document.createElement('span'); remaining.className = 'remaining'; remaining.setAttribute('aria-hidden', 'true'); button.append(number, remaining); button.addEventListener('click', () => inputNumber(value)); $('numberPad').appendChild(button); digitButtons.push(button); }
  }
  function bindEvents() {
    $('noteButton').addEventListener('click', toggleNotes); $('eraseButton').addEventListener('click', erase); $('undoButton').addEventListener('click', () => undo(false)); $('redoButton').addEventListener('click', () => undo(true)); $('candidatesButton').addEventListener('click', fillCandidates); $('hintButton').addEventListener('click', showHint); $('applyHintButton').addEventListener('click', applyHint);
    $('pauseButton').addEventListener('click', () => pause()); $('resumeButton').addEventListener('click', () => pause(false)); $('newGameButton').addEventListener('click', () => requestNew('new')); $('restartButton').addEventListener('click', () => requestNew('restart')); $('confirmNewGameButton').addEventListener('click', () => { if ($('newGameDialog').open) finishNew(true); }); $('nextGameButton').addEventListener('click', () => { closeDialog('completeDialog'); startGame('new'); }); $('rulesButton').addEventListener('click', () => openDialog('rulesDialog')); $('recordsButton').addEventListener('click', showRecords);
    document.querySelectorAll('[data-close-dialog]').forEach(button => button.addEventListener('click', () => { const id = button.dataset.closeDialog; if (id === 'newGameDialog') finishNew(false); else closeDialog(id); }));
    document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('close', () => {
      if (dialog.open) return;
      if (dialog.id === 'newGameDialog' && pendingNew) { pendingNew = null; syncGeneration(); }
      syncClock();
    }));
    $('newGameDialog').addEventListener('cancel', event => { event.preventDefault(); finishNew(false); });
    document.querySelectorAll('[data-difficulty]').forEach(button => button.addEventListener('click', () => {
      const difficulty = button.dataset.difficulty;
      if (difficulty !== chosenDifficulty) requestNew('new', difficulty);
    }));
    const switches = { relatedSetting: 'related', sameSetting: 'same', conflictSetting: 'conflict', autoNotesSetting: 'autoNotes' };
    Object.entries(switches).forEach(([id, key]) => { $(id).checked = settings[key]; $(id).addEventListener('change', () => {
      const value = $(id).checked;
      if (key === 'autoNotes' && value && (busy || !state || state.paused || state.completed)) { $(id).checked = settings.autoNotes; message('请先继续游戏或开始新题，再启用自动候选。'); return; }
      if (key === 'autoNotes' && value) commit(() => { settings.autoNotes = true; recomputeNotes(); });
      else settings[key] = value;
      persistSettings();
      persist(); render(); if (key === 'autoNotes') message(value ? '自动候选已开启，填写时会更新全部笔记。手动记笔记会关闭此功能。' : '自动候选已关闭，已有笔记会保留。');
    }); });
    document.addEventListener('keydown', event => {
      const target = event.target;
      if (!state || busy || document.querySelector('dialog[open]') || target && /INPUT|SELECT|TEXTAREA/.test(target.tagName) || target && target.isContentEditable) return;
      const inBoard = target && target.closest && target.closest('#sudokuBoard');
      const isOtherControl = !inBoard && target && target.closest && target.closest('button, a, summary, input, select, textarea, [role="button"], [role="link"], [role="checkbox"], [role="switch"]');
      if (event.altKey) return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) { if (key === 'z') { event.preventDefault(); undo(event.shiftKey); } else if (key === 'y') { event.preventDefault(); undo(true); } return; }
      if (state.paused || state.completed) return;
      if (/^[1-9]$/.test(key)) { event.preventDefault(); inputNumber(Number(key)); return; }
      if (['0', 'delete', 'backspace'].includes(key)) { event.preventDefault(); erase(); return; }
      if ((key === 'n' || key === ' ') && !isOtherControl) { event.preventDefault(); toggleNotes(); return; }
      let next = selected, row = Math.floor(selected / 9), col = selected % 9;
      if (key === 'arrowleft') next = row * 9 + Math.max(0, col - 1);
      else if (key === 'arrowright') next = row * 9 + Math.min(8, col + 1);
      else if (key === 'arrowup') next = Math.max(0, selected - 9);
      else if (key === 'arrowdown') next = Math.min(80, selected + 9);
      else if (key === 'home') next = row * 9;
      else if (key === 'end') next = row * 9 + 8;
      else return;
      if (!isOtherControl) { event.preventDefault(); selectCell(next, true); }
    });
    document.addEventListener('collection-menu-change', event => { syncClock(); collectionMenuOpen = Boolean(event.detail && event.detail.open);syncGeneration(); syncClock(); persist(); renderClock(); });
    document.addEventListener('visibilitychange', () => { syncGeneration();syncClock(); persist(); renderClock(); }); window.addEventListener('pagehide',()=>{syncClock();pageActive=false;generationId++;if(busy&&pendingGeneration)generationSuspended=true;generator.cancel();persist();});window.addEventListener('pageshow',()=>{pageActive=true;syncGeneration();syncClock();});
  }
  if (!Engine) { message('数独规则文件未能加载，请重新打开此页面。'); return; }
  buildBoard();
  const restored = restore(); bindEvents();
  if (restored) { lastTick = performance.now(); clockRunning = !state.paused && !state.completed && !document.hidden; render(); message(restoreMessage); }
  else {startGame('new');if(restoreMessage)message(restoreMessage);}
  if (!storageAvailable) message('当前浏览器无法使用本机存储，进度暂时只能保留在这个页面。');
  setInterval(() => { if (!state) return; syncClock(); renderClock(); }, 250);
  setInterval(persist, 5000);
})();
