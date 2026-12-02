(function () {
  'use strict';
  const E = window.BlackjackEngine, C = window.BlackjackCoach, M = window.BlackjackLearning, $ = id => document.getElementById(id);
  const KEY = 'ai-collection.blackjack.game.v1', STATS_KEY = 'ai-collection.blackjack.stats.v1', LEARN_KEY = 'ai-collection.blackjack.learning.v1';
  const LABELS = C.ACTION_LABELS;
  const PIP_LAYOUTS = {
    2:[[50,18],[50,82]],3:[[50,18],[50,50],[50,82]],
    4:[[27,18],[73,18],[27,82],[73,82]],5:[[27,18],[73,18],[50,50],[27,82],[73,82]],
    6:[[27,18],[73,18],[27,50],[73,50],[27,82],[73,82]],
    7:[[27,18],[73,18],[50,34],[27,50],[73,50],[27,82],[73,82]],
    8:[[27,18],[73,18],[50,34],[27,50],[73,50],[50,66],[27,82],[73,82]],
    9:[[27,13],[73,13],[27,37],[73,37],[50,50],[27,63],[73,63],[27,87],[73,87]],
    10:[[27,13],[73,13],[50,25],[27,37],[73,37],[27,63],[73,63],[50,75],[27,87],[73,87]]
  };
  const resultLabels = {blackjack:'天然二十一点',win:'获胜',push:'和局',loss:'失利',surrender:'已投降'};
  const safeCount = n => Number.isSafeInteger(n) && n >= 0 && n <= 1e9;
  const safeUnits = n => Number.isSafeInteger(n) && Math.abs(n) <= 1e12;
  const object = value => !!value && typeof value==='object' && !Array.isArray(value);
  const chips = units => (units / 2).toLocaleString('zh-CN',{maximumFractionDigits:1});
  const localDate = () => {const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
  const validDate = value => typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && (()=>{const [y,m,d]=value.split('-').map(Number),v=new Date(y,m-1,d);return v.getFullYear()===y&&v.getMonth()===m-1&&v.getDate()===d;})();
  const makeId = () => Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
  const emptyStats = () => ({version:1,rounds:0,wins:0,losses:0,pushes:0,blackjacks:0,netUnits:0,records:[]});
  const emptyLearning = () => M.create();
  let game=E.createGame(),meta={id:makeId(),recordedRound:0,hintRound:0},bet=10;
  let stats=emptyStats(),learning=emptyLearning(),hint=null,practice=null,menuOpen=false,pendingNew=false,storageAvailable=true;
  let notice='选好筹码，开始这一手。',systemNotice='';
  const dialogOwners=new Map();
  const publicState = () => E.getPublicState(game);
  const hasDialog = () => !!document.querySelector('dialog[open]');
  const available = () => !hasDialog() && !menuOpen && !document.hidden;
  const betweenRounds = p => p.phase==='betting'||p.phase==='settled';
  function save() {
    try {
      localStorage.setItem(KEY,JSON.stringify({version:1,game,meta,bet}));
      localStorage.setItem(STATS_KEY,JSON.stringify(stats));
      localStorage.setItem(LEARN_KEY,JSON.stringify(learning));
      storageAvailable=true;
    } catch (_) { storageAvailable=false; }
    $('saveStatus').textContent=storageAvailable?'进度和记录只保存在当前浏览器。':'浏览器未允许保存，本局仍可继续。';
  }
  function read(key,max) {const raw=localStorage.getItem(key);if(!raw)return null;if(raw.length>max)throw Error('large');return JSON.parse(raw);}
  function restore() {
    try {
      const s=read(STATS_KEY,200000);
      if(s) {
        if(s.version!==1||!['rounds','wins','losses','pushes','blackjacks'].every(k=>safeCount(s[k]))||s.rounds!==s.wins+s.losses+s.pushes||!safeUnits(s.netUnits)||!Array.isArray(s.records)||s.records.length>20)throw Error('stats');
        const keys=new Set();
        for(const r of s.records) {
          if(!r||typeof r.key!=='string'||r.key.length>150||keys.has(r.key)||!safeCount(r.round)||!safeUnits(r.netUnits)||!safeCount(r.blackjacks)||typeof r.assisted!=='boolean'||!Array.isArray(r.results)||!r.results.length||r.results.length>4||!r.results.every(x=>Object.hasOwn(resultLabels,x)))throw Error('record');
          keys.add(r.key);
        }
        stats=s;
      }
    } catch (_) {stats=emptyStats();systemNotice+='本机牌局记录无法读取，已重置。';}
    try {
      const l=read(LEARN_KEY,200000);
      if(l) learning=M.restore(l);
    } catch (_) {learning=emptyLearning();systemNotice+='学习记录无法读取，已重置；牌桌仍可继续。';}
    try {
      const s=read(KEY,1000000);if(!s)return;
      if(s.version!==1||!E.validateState(s.game)||!s.meta||typeof s.meta.id!=='string'||!s.meta.id||s.meta.id.length>100||!safeCount(s.meta.recordedRound)||s.meta.recordedRound>s.game.round||!safeCount(s.meta.hintRound)||s.meta.hintRound>s.game.round||!Number.isInteger(s.bet)||s.bet<1||s.bet>E.MAX_BET_CHIPS)throw Error('game');
      game=s.game;meta=s.meta;bet=s.bet;notice='已恢复上次牌局。';
    } catch (_) {game=E.createGame();meta={id:makeId(),recordedRound:0,hintRound:0};bet=10;notice='存档不兼容或完整性检查未通过，已开启新牌桌。';}
  }
  function recordRound(p) {
    if(p.phase!=='settled'||meta.recordedRound>=p.round)return;
    const net=p.roundNetUnits,blackjacks=p.hands.filter(h=>h.blackjack).length;
    stats.rounds++;stats[net>0?'wins':net<0?'losses':'pushes']++;stats.blackjacks+=blackjacks;stats.netUnits+=net;
    stats.records.unshift({key:meta.id+'-'+p.round,round:p.round,netUnits:net,blackjacks,assisted:meta.hintRound===p.round,results:p.hands.map(h=>h.result)});stats.records=stats.records.slice(0,20);
    meta.recordedRound=p.round;
  }
  function card(id) {
    const el=document.createElement('div');el.className='playing-card';el.setAttribute('role','img');
    if(id===null){el.className+=' card-back';el.setAttribute('aria-label','未公开的庄家底牌');return el;}
    const info=E.cardInfo(id),rank=info.rank===1?'A':info.rank===11?'J':info.rank===12?'Q':info.rank===13?'K':String(info.rank);
    if(info.suit==='hearts'||info.suit==='diamonds')el.className+=' red';
    el.setAttribute('aria-label',info.label);
    for(const position of ['top','bottom']){const corner=document.createElement('span');corner.className='card-corner '+position;corner.setAttribute('aria-hidden','true');const number=document.createElement('span');number.textContent=rank;const suit=document.createElement('small');suit.textContent=info.symbol;corner.append(number,suit);el.appendChild(corner);}
    const center=document.createElement('span');center.className='card-center'+(info.rank>10?' face':'');center.setAttribute('aria-hidden','true');
    if(PIP_LAYOUTS[info.rank]) {
      center.className+=' pip-grid';
      for(const [x,y]of PIP_LAYOUTS[info.rank]) {const pip=document.createElement('span');pip.className='card-pip'+(y>50?' turned':'');pip.setAttribute('style','left:'+x+'%;top:'+y+'%');pip.textContent=info.symbol;center.appendChild(pip);}
    } else center.textContent=info.rank>10?'♛':info.symbol;
    el.appendChild(center);return el;
  }
  function renderCards(host,ids) {
    host.textContent='';if(!ids.length){const empty=document.createElement('div');empty.className='empty-card';empty.setAttribute('aria-hidden','true');host.appendChild(empty);return;}
    for(const id of ids)host.appendChild(card(id));
  }
  function roundMessage(p) {
    if(p.phase==='betting')return notice;
    if(p.phase==='insurance')return '庄家明牌为 A。是否为这手牌购买保险？';
    if(p.phase==='player')return '轮到第 '+(p.activeHand+1)+' 手，选择要牌或停牌。';
    return p.roundNetUnits>0?'你赢了':p.roundNetUnits<0?'庄家获胜':'这一局打平';
  }
  function renderRecords() {
    $('winsCount').textContent=stats.wins;$('lossesCount').textContent=stats.losses;$('pushesCount').textContent=stats.pushes;
    $('statsDetail').textContent='已完成 '+stats.rounds+' 局 · 净变化 '+(stats.netUnits>0?'+':'')+chips(stats.netUnits)+' · 天然 '+stats.blackjacks+' 次（胜负按每局净变化统计）';
    const host=$('recordsList');host.textContent='';
    for(const r of stats.records){const row=document.createElement('div');row.className='record-entry';const label=document.createElement('span');label.textContent='第 '+r.round+' 局';const net=document.createElement('b');net.textContent=(r.netUnits>0?'+':'')+chips(r.netUnits);const detail=document.createElement('small');detail.textContent=r.results.map(x=>resultLabels[x]).join(' / ')+(r.assisted?' · 使用提示':'');row.append(label,net,detail);host.appendChild(row);}
    if(!stats.records.length){const empty=document.createElement('p');empty.className='settings-note';empty.textContent='完成一局后，记录会留在这里。';host.appendChild(empty);}
    const weakest=C.CATEGORIES.filter(c=>(learning.counts[c.id]?.total||0)>=2).sort((a,b)=>learning.counts[a.id].correct/learning.counts[a.id].total-learning.counts[b.id].correct/learning.counts[b.id].total)[0];
    const overview=M.summary(learning,Date.now());$('wrongCount').textContent=overview.due+' 道到期 · '+overview.wrong+' 道待巩固'+(weakest?' · 多练'+weakest.label:'');
    $('firstAnswerStats').textContent=overview.first.total?'首答正确 '+overview.first.correct+' / '+overview.first.total+'（'+Math.round(overview.first.correct/overview.first.total*100)+'%）':'尚无首答记录';
    const firstCategories=C.CATEGORIES.filter(c=>overview.categories[c.id]).map(c=>{const s=overview.categories[c.id];return c.label+' '+s.correct+'/'+s.total;});$('firstAnswerDetail').textContent=(firstCategories.length?firstCategories.join(' · ')+'。':'')+'首答指升级后每道题第一次作答，重复练习不会抬高首答正确率；旧版总答题计数保留。';
    const date=localDate(),day=learning.daily[date],answers=day?Object.keys(day.answers).length:0;
    $('dailyDate').textContent=date;$('dailyProgress').textContent=answers+' / 5';
  }
  function render() {
    const p=publicState(),blocked=!available(),between=betweenRounds(p);
    $('balanceValue').textContent=chips(p.bankrollUnits);$('roundLabel').textContent='第 '+p.round+' 局';
    renderCards($('dealerCards'),p.dealer.cards);
    $('dealerTotal').textContent=p.dealer.cards.length?(p.dealer.hidden?'庄家明牌 '+p.dealer.total+' 点':'庄家 '+p.dealer.total+' 点'+(p.dealer.soft?'（软牌）':'')):'庄家等待发牌';
    const host=$('playerHands');host.textContent='';host.className='player-hands'+(p.hands.length>1?' multi':'');
    if(!p.hands.length){const waiting=document.createElement('div');waiting.className='player-hand';renderCards(waiting,[]);host.appendChild(waiting);}
    p.hands.forEach((hand,index)=>{const group=document.createElement('section');group.className='player-hand'+(p.phase==='player'&&index===p.activeHand?' active':'');group.setAttribute('aria-label','你的第 '+(index+1)+' 手');const handCards=document.createElement('div');handCards.className='cards';renderCards(handCards,hand.cards);const total=document.createElement('p');total.className='hand-caption';total.textContent=(p.hands.length>1?'第 '+(index+1)+' 手 · ':'')+hand.total+' 点'+(hand.soft?'（软牌）':'')+(hand.bust?' · 爆牌':'');const wager=document.createElement('span');wager.className='hand-chip';wager.textContent=chips(hand.wagerUnits);group.append(handCards,total,wager);if(hand.result){const result=document.createElement('p');result.className='hand-result';result.textContent=resultLabels[hand.result];group.appendChild(result);}host.appendChild(group);});
    $('tableMessage').textContent=roundMessage(p);$('netResult').textContent=p.phase==='settled'?(p.roundNetUnits>0?'+':'')+chips(p.roundNetUnits)+' 免费筹码':'';
    $('systemNotice').hidden=!systemNotice;$('systemNotice').textContent=systemNotice;
    $('bettingActions').hidden=!between;$('playActions').hidden=p.phase!=='player';$('insuranceActions').hidden=p.phase!=='insurance';$('insuranceCost').textContent='保险需要 '+chips(p.baseBetUnits/2)+' 筹码；庄家天然时保险支付 2:1。';
    $('dealButton').textContent='发牌 '+bet;$('dealButton').disabled=!between||blocked||bet*2>p.bankrollUnits;
    $('chooseBetButton').disabled=!between||blocked;$('refillButton').disabled=blocked||!p.legalActions.includes('refill');
    for(const b of document.querySelectorAll('[data-action]'))b.disabled=blocked||!p.legalActions.includes(b.dataset.action);
    for(const b of document.querySelectorAll('[data-bet]')){b.disabled=!between||blocked;b.setAttribute('aria-pressed',String(Number(b.dataset.bet)===bet));}
    $('betInput').disabled=!between||blocked;$('betInput').setAttribute('max',E.MAX_BET_CHIPS);$('selectedBet').textContent=bet;
    $('hintButton').disabled=blocked||!['insurance','player'].includes(p.phase);
    $('hintPanel').hidden=!hint;if(hint){$('hintTitle').textContent='建议：'+hint.label;$('hintReason').textContent=hint.reason;}
    renderRecords();
  }
  function renderAndSave() {recordRound(publicState());render();save();}
  function openDialog(id) {dialogOwners.set(id,meta.id);$(id).showModal();render();}
  function closeDialog(id) {if(id==='confirmDialog')pendingNew=false;$(id).close();render();}
  function changeBet(value,fromDialog=false) {
    const n=Number(value),p=publicState(),error=$(fromDialog?'dialogBetError':'betError');
    if(!Number.isInteger(n)||n<1||n>E.MAX_BET_CHIPS){error.textContent='请输入 1–'+E.MAX_BET_CHIPS+' 的整数筹码。';error.hidden=false;return false;}
    if(!betweenRounds(p))return false;
    bet=n;error.hidden=true;$('betError').hidden=true;$('betInput').value=String(bet);$('dialogBetInput').value=String(bet);render();save();return true;
  }
  function deal() {
    if(!available()||!betweenRounds(publicState()))return;
    if(!changeBet($('betInput').value))return;
    const p=publicState();if(bet*2>p.bankrollUnits){$('betError').textContent='筹码不足，请降低数量或在局间免费补充。';$('betError').hidden=false;return;}
    const next=E.deal(game,bet);if(next===game)return;game=next;hint=null;notice='';renderAndSave();$('cardTable').focus();
  }
  function act(action) {if(!available())return;const next=E.act(game,action);if(next===game)return;game=next;hint=null;renderAndSave();$('cardTable').focus();}
  function resetTable() {
    dialogOwners.clear();pendingNew=false;for(const d of document.querySelectorAll('dialog'))if(d.open)d.close();
    game=E.createGame();meta={id:makeId(),recordedRound:0,hintRound:0};hint=null;practice=null;notice='新牌桌已准备好，免费筹码恢复为 1000。';$('betInput').value=String(bet);renderAndSave();$('cardTable').focus();
  }
  function requestNewTable() {if(!available())return;pendingNew=true;openDialog('confirmDialog');}
  function showHint() {if(!available())return;const advice=C.advise(publicState());if(!advice)return;hint=advice;meta.hintRound=game.round;render();save();}
  function dailyBucket(date) {if(!learning.daily[date])learning.daily[date]={answers:{}};const dates=Object.keys(learning.daily).filter(key=>key!==date).sort();while(Object.keys(learning.daily).length>31)delete learning.daily[dates.shift()];return learning.daily[date];}
  function startPractice(kind,category='all') {
    if(!available())return;
    let questions,date=null;
    if(kind==='daily'){date=localDate();questions=C.dailyQuestions(date);dailyBucket(date);}
    else if(kind==='review')questions=M.reviewQueue(learning,Date.now());
    else questions=M.practiceQueue(learning,{category,seed:makeId(),count:6,now:Date.now()});
    const answered=kind==='daily'?dailyBucket(date).answers:{};
    const first=questions.findIndex(q=>!Object.hasOwn(answered,q.id));
    practice={kind,category,date,ids:questions.map(q=>q.id),index:first<0?questions.length:first,answer:null};
    openDialog('practiceDialog');renderPractice();save();
  }
  function renderPractice() {
    if(!practice)return;
    const categories=$('practiceCategories');categories.textContent='';categories.hidden=practice.kind!=='practice';
    if(practice.kind==='practice')for(const item of [{id:'all',label:'自适应综合'},...C.CATEGORIES]){const b=document.createElement('button');b.type='button';b.textContent=item.label;b.setAttribute('aria-pressed',String(item.id===practice.category));b.addEventListener('click',()=>{practice.category=item.id;practice.ids=M.practiceQueue(learning,{category:item.id,seed:makeId(),count:6,now:Date.now()}).map(q=>q.id);practice.index=0;practice.answer=null;renderPractice();});categories.appendChild(b);}
    $('practiceTitle').textContent=practice.kind==='daily'?'每日五题 · '+practice.date:practice.kind==='review'?'到期与错题复习':'自适应专项练习';
    const q=C.resolveQuestion(practice.ids[practice.index]),answers=$('answerButtons');answers.textContent='';
    $('practiceQuestion').hidden=!q;$('practiceFeedback').hidden=!practice.answer;$('nextQuestionButton').hidden=!q;$('nextQuestionButton').disabled=!practice.answer;
    $('practiceProgress').textContent=q?'第 '+(practice.index+1)+' / '+practice.ids.length+' 题':'本轮练习已结束。';
    if(!q){$('practiceFeedback').hidden=false;$('feedbackTitle').textContent=practice.ids.length?'本轮完成':'暂时没有到期或待巩固的题目';const day=practice.kind==='daily'?dailyBucket(practice.date):null,correct=day?Object.entries(day.answers).filter(([id,action])=>C.checkAnswer(id,action)?.correct).length:0;$('feedbackReason').textContent=day?'本日首次作答 '+Object.keys(day.answers).length+' / 5，答对 '+correct+' 题。':'可以返回牌桌，或选择专项练习；答对的题目会在间隔到期后再次加入复习。';return;}
    const item=learning.items[q.id],early=practice.kind==='review'&&item&&item.dueAt>Date.now();
    $('questionPrompt').textContent=q.prompt+(early?'（这道错题尚未到期，当前为提前巩固。）':'');renderCards($('questionDealer'),[q.dealerUpcard]);renderCards($('questionPlayer'),q.player);
    for(const action of q.legalActions){const b=document.createElement('button');b.type='button';b.textContent=LABELS[action]||action;b.disabled=!!practice.answer;b.setAttribute('data-answer',action);b.addEventListener('click',()=>answerQuestion(action));answers.appendChild(b);}
    if(practice.answer){const result=C.checkAnswer(q,practice.answer);$('feedbackTitle').textContent=result.correct?'判断正确':'再看看这一步';const item=learning.items[q.id],interval=item?Math.round((item.dueAt-item.lastAt)/M.DAY):0;$('feedbackReason').textContent='建议'+result.label+'。'+result.reason+(item?' 下次复习：'+(result.correct?interval+' 天后':'10 分钟后，可提前巩固')+'。':'');}
  }
  function answerQuestion(action) {
    if(!practice||practice.answer||!$('practiceDialog').open)return;const q=C.resolveQuestion(practice.ids[practice.index]),result=C.checkAnswer(q,action);if(!result)return;
    if(practice.kind==='daily'){const day=dailyBucket(practice.date);if(Object.hasOwn(day.answers,q.id))return;day.answers[q.id]=action;}
    practice.answer=action;
    learning=M.recordAnswer(learning,q.id,action,Date.now());
    renderPractice();renderRecords();save();
  }
  function nextQuestion() {if(!practice||!practice.answer)return;practice.index++;practice.answer=null;if(practice.kind==='daily'){const day=dailyBucket(practice.date);while(practice.index<practice.ids.length&&Object.hasOwn(day.answers,practice.ids[practice.index]))practice.index++;}renderPractice();}
  restore();$('betInput').value=String(bet);$('dialogBetInput').value=String(bet);renderAndSave();
  $('dealButton').addEventListener('click',deal);
  $('newTableButton').addEventListener('click',requestNewTable);
  $('confirmNewButton').addEventListener('click',()=>{if($('confirmDialog').open&&pendingNew)resetTable();});
  for(const b of document.querySelectorAll('[data-action]'))b.addEventListener('click',()=>act(b.dataset.action));
  for(const b of document.querySelectorAll('[data-bet]'))b.addEventListener('click',()=>{if(available())changeBet(b.dataset.bet);});
  $('betInput').addEventListener('change',()=>changeBet($('betInput').value));
  $('chooseBetButton').addEventListener('click',()=>{if(available()&&betweenRounds(publicState())){$('dialogBetInput').value=String(bet);$('dialogBetError').hidden=true;openDialog('betDialog');}});
  for(const b of document.querySelectorAll('[data-dialog-bet]'))b.addEventListener('click',()=>{$('dialogBetInput').value=b.dataset.dialogBet;});
  $('applyBetButton').addEventListener('click',()=>{if(changeBet($('dialogBetInput').value,true))closeDialog('betDialog');});
  $('refillButton').addEventListener('click',()=>{if(!available())return;const next=E.refill(game);if(next===game)return;game=next;notice='免费筹码已补足至 1000。';renderAndSave();});
  $('hintButton').addEventListener('click',showHint);$('dismissHintButton').addEventListener('click',()=>{hint=null;render();});
  $('practiceButton').addEventListener('click',()=>startPractice('practice'));$('reviewButton').addEventListener('click',()=>startPractice('review'));$('dailyButton').addEventListener('click',()=>startPractice('daily'));
  $('nextQuestionButton').addEventListener('click',nextQuestion);$('rulesButton').addEventListener('click',()=>{if(available())openDialog('rulesDialog');});
  for(const b of document.querySelectorAll('[data-close]'))b.addEventListener('click',()=>closeDialog(b.dataset.close));
  for(const d of document.querySelectorAll('dialog'))d.addEventListener('close',()=>{const id=d.getAttribute('id');if(d.open||dialogOwners.get(id)!==meta.id)return;dialogOwners.delete(id);if(id==='confirmDialog')pendingNew=false;if(id==='practiceDialog')practice=null;render();save();});
  document.addEventListener('collection-menu-change',event=>{menuOpen=!!(event.detail&&event.detail.open);render();});
  document.addEventListener('visibilitychange',()=>{render();save();});window.addEventListener('pagehide',save);
  document.addEventListener('keydown',event=>{if(!available()||event.ctrlKey||event.metaKey||event.altKey||event.repeat)return;const target=event.target;if(target&&target.closest&&target.closest('summary,input,textarea,select,button,a,[contenteditable="true"]'))return;const action={h:'hit',s:'stand',d:'double',p:'split'}[event.key.toLowerCase()];if(action&&publicState().legalActions.includes(action)){event.preventDefault();act(action);}});
})();
