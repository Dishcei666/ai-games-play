(function(){
  'use strict';
  const E=window.SnakeEngine,V=window.SnakeRenderer,$=id=>document.getElementById(id),KEY='ai-collection.snake.game.v1',STATS_KEY='ai-collection.snake.stats.v1';
  const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value),integer=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
  const freshStats=()=>({version:2,best:Object.fromEntries(E.SIZES.flatMap(size=>E.SPEEDS.map(speed=>[size+'-'+speed,0]))),legacyBest:{},games:0,wins:0,longest:3,counted:[]});
  const seed=()=>window.crypto?.getRandomValues?window.crypto.getRandomValues(new Uint32Array(1))[0]:(Date.now()^Math.floor(Math.random()*0xffffffff))>>>0;
  const newId=()=>Date.now().toString(36)+'-'+seed().toString(36),clock=()=>performance.now(),scope=()=>game.size+'-'+game.speed;
  const time=value=>{const seconds=Math.floor(value/1000);return Math.floor(seconds/60).toString().padStart(2,'0')+':'+(seconds%60).toString().padStart(2,'0');};
  const media=window.matchMedia?.('(prefers-reduced-motion: reduce)');let reducedMotion=!!media?.matches;
  let game=E.createGame({seed:seed()}),meta={id:newId(),elapsed:0},stats=freshStats(),settings={grid:true,animation:true};
  let manualPaused=false,menuOpen=false,pageAway=false,pending=null,message='点击开始，或在棋盘上按空格/方向键开始。',storageWarning='',saveFailed=false;
  let frame=null,lastFrame=null,accumulator=0,lastSavedAt=0,previousSnake=null,previousFood=null,inspectResult=false;
  const canvas=$('snakeBoard'),ctx=canvas.getContext('2d');
  function dialogOpen(){return !!document.querySelector('dialog[open]');}
  function running(){return game.status==='playing'&&!manualPaused&&!menuOpen&&!pageAway&&!document.hidden&&!dialogOpen();}
  function available(){return !manualPaused&&!menuOpen&&!pageAway&&!document.hidden&&!dialogOpen();}
  // Pauses preserve the fractional movement, but never accumulate time away.
  function resetFrame(clearMotion=false){lastFrame=null;if(clearMotion){accumulator=0;previousSnake=null;previousFood=null;}}
  function settleClock(){if(lastFrame!==null&&running()){const now=clock();meta.elapsed+=Math.max(0,now-lastFrame);lastFrame=now;}}
  function restore(){
    try{const text=localStorage.getItem(STATS_KEY);if(text){if(text.length>30000)throw Error('large');const s=JSON.parse(text);
      if(!object(s)||![1,2].includes(s.version)||!object(s.best)||!integer(s.games,0,1e9)||!integer(s.wins,0,s.games)||!integer(s.longest,3,576)||!Array.isArray(s.counted)||s.counted.length>64||new Set(s.counted).size!==s.counted.length||!s.counted.every(id=>typeof id==='string'&&/^[a-z0-9-]{1,70}$/.test(id))||s.counted.length>s.games)throw Error('stats');
      const best={...freshStats().best},legacyBest={};
      const checkedScore=(key,value,pattern)=>{const match=pattern.exec(key);if(!match||!integer(value,0,(Number(match[1])**2-3)*10)||value%10)throw Error('best');return match;};
      for(const [key,value]of Object.entries(s.best)){const match=checkedScore(key,value,s.version===1?/^(16|20|24)-([1-5])$/:/^(16|20|24)-([1-3])$/),oldSpeed=Number(match[2]);
        if(s.version===1&&[2,4].includes(oldSpeed))legacyBest[key]=value;else best[match[1]+'-'+(s.version===1?({1:1,3:2,5:3}[oldSpeed]):oldSpeed)]=value;
      }
      if(s.version===2){if(!object(s.legacyBest))throw Error('legacy-best');for(const[key,value]of Object.entries(s.legacyBest)){checkedScore(key,value,/^(16|20|24)-([24])$/);legacyBest[key]=value;}}
      stats={version:2,best,legacyBest,games:s.games,wins:s.wins,longest:s.longest,counted:s.counted.slice()};
    }}catch(_){storageWarning='本机成绩无法读取，已重新建立成绩表。';}
    try{const text=localStorage.getItem(KEY);if(!text)return;if(text.length>100000)throw Error('large');const saved=JSON.parse(text);
      if(!object(saved)||![1,2].includes(saved.version)||!object(saved.meta)||typeof saved.meta.id!=='string'||!/^[a-z0-9-]{1,70}$/.test(saved.meta.id)||!Number.isFinite(saved.meta.elapsed)||saved.meta.elapsed<0||saved.meta.elapsed>31536000000||typeof saved.paused!=='boolean'||!object(saved.settings)||typeof saved.settings.grid!=='boolean'||typeof saved.settings.animation!=='boolean')throw Error('save');
      const restored=E.deserializeState(saved.game);if(restored.status==='ready'&&saved.meta.elapsed!==0)throw Error('ready-clock');
      game=restored;meta={id:saved.meta.id,elapsed:saved.meta.elapsed};settings={grid:saved.settings.grid,animation:saved.settings.animation};manualPaused=game.status==='playing';
      message=manualPaused?'已恢复进度，点击继续后再出发。':game.status==='ready'?'已恢复准备中的棋盘。':'已恢复上一局结束的棋盘。';
      if(game.legacySpeed)message+=' 旧局保留原速度；重开后使用新的三档速度。';
    }catch(_){message='棋局存档损坏或不兼容，已安全开启新局；正常成绩会保留。';}
  }
  function updateBest(){const table=game.legacySpeed?stats.legacyBest:stats.best,key=game.legacySpeed?game.size+'-'+game.legacySpeed:scope();table[key]=Math.max(table[key]||0,game.score);stats.longest=Math.max(stats.longest,game.snake.length);}
  function recordEnd(){if(!['lost','won'].includes(game.status)||stats.counted.includes(meta.id))return;stats.games=Math.min(1e9,stats.games+1);if(game.status==='won')stats.wins=Math.min(stats.games,stats.wins+1);stats.counted.push(meta.id);stats.counted=stats.counted.slice(-64);}
  function save(){try{localStorage.setItem(KEY,JSON.stringify({version:2,game:E.serializeState(game),meta:{...meta},paused:manualPaused,settings:{...settings}}));localStorage.setItem(STATS_KEY,JSON.stringify(stats));saveFailed=false;}catch(_){saveFailed=true;}renderStorage();}
  function renderStorage(){$('saveStatus').textContent=[storageWarning,saveFailed?'浏览器暂未允许保存，本局仍可继续。':'进度与成绩仅保存在当前浏览器。'].filter(Boolean).join(' ');}
  function draw(){
    const rect=canvas.getBoundingClientRect(),dimension=Math.max(1,Math.round(rect.width||600)),ratio=Math.min(2,window.devicePixelRatio||1);
    if(canvas.width!==Math.round(dimension*ratio)||canvas.height!==Math.round(dimension*ratio)){canvas.width=Math.round(dimension*ratio);canvas.height=Math.round(dimension*ratio);}
    ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,dimension,dimension);ctx.fillStyle='#dfe6d4';ctx.fillRect(0,0,dimension,dimension);
    const unit=dimension/game.size;
    if(settings.grid){ctx.strokeStyle='#c4ceb8';ctx.lineWidth=1;ctx.beginPath();for(let n=1;n<game.size;n++){const p=n*unit;ctx.moveTo(p,0);ctx.lineTo(p,dimension);ctx.moveTo(0,p);ctx.lineTo(dimension,p);}ctx.stroke();}
    const progress=previousSnake&&!reducedMotion&&settings.animation?Math.min(1,accumulator/E.moveInterval(game)):1;
    // Keep the eaten fruit visible until the moving head actually reaches it.
    const food=previousSnake&&previousFood!==game.food&&progress<.92?previousFood:game.food;
    if(food!==null){const x=(food%game.size+.5)*unit,y=(Math.floor(food/game.size)+.5)*unit,r=unit*.31;ctx.fillStyle='#b64f43';ctx.beginPath();ctx.arc(x,y+unit*.03,r,0,Math.PI*2);ctx.fill();ctx.fillStyle='#61804d';ctx.beginPath();ctx.ellipse(x+r*.35,y-r*.9,r*.55,r*.25,-.6,0,Math.PI*2);ctx.fill();ctx.fillStyle='#f4c4a1';ctx.beginPath();ctx.arc(x-r*.3,y-r*.3,r*.18,0,Math.PI*2);ctx.fill();}
    V.drawSnake(ctx,{snake:game.snake,previousSnake,size:game.size,progress,unit,direction:game.direction,lost:game.status==='lost'});
  }
  function renderTime(){const value=time(meta.elapsed);if($('elapsedValue').textContent!==value)$('elapsedValue').textContent=value;}
  function render(){
    const speedNames=['','慢速','标准','快速'],recordKey=game.legacySpeed?game.size+'-'+game.legacySpeed:scope(),recordTable=game.legacySpeed?stats.legacyBest:stats.best;
    $('scoreValue').textContent=String(game.score);$('bestValue').textContent=String(recordTable[recordKey]||0);$('recordScope').textContent=game.size+' × '+game.size+' · '+(game.legacySpeed?'旧版 '+E.moveInterval(game)+'ms':speedNames[game.speed]);
    $('boardSpec').textContent=game.size+' × '+game.size+' · 经典围墙';$('lengthValue').textContent='蛇身 '+game.snake.length+' 格';$('foodCount').textContent='已吃 '+(game.snake.length-3)+' 颗';$('movesValue').textContent=game.moves+' 步';renderTime();
    $('gameMessage').textContent=message;$('pauseButton').disabled=game.status!=='playing';$('pauseButton').textContent=manualPaused?'▷ 继续':'Ⅱ 暂停';$('pauseButton').setAttribute('aria-pressed',String(manualPaused));
    $('readyCover').hidden=game.status!=='ready';$('pauseCover').hidden=game.status!=='playing'||!manualPaused;$('resultCover').hidden=!['lost','won'].includes(game.status)||inspectResult;
    $('resultTitle').textContent=game.status==='won'?'每一格，都有你的足迹。':'拐弯，是下一局的事。';$('resultDescription').textContent=game.status==='won'?'填满整张棋盘，恭喜完成经典挑战。':game.reason==='wall'?'这一次碰到了围墙，最高分已经保存。':'这一次碰到了自己的身体，最高分已经保存。';$('resultMark').textContent=game.status==='won'?'✓':'↻';$('resultScore').textContent=String(game.score);$('resultLength').textContent=String(game.snake.length);
    $('speedDescription').textContent=game.legacySpeed?'旧局每格 '+E.moveInterval(game)+' 毫秒；新局使用'+speedNames[game.speed]+' '+E.interval(game.speed)+' 毫秒。':speedNames[game.speed]+' · 每格 '+E.interval(game.speed)+' 毫秒';
    for(const b of document.querySelectorAll('[data-speed]'))b.setAttribute('aria-pressed',String(Number(b.dataset.speed)===game.speed));for(const b of document.querySelectorAll('[data-size]'))b.setAttribute('aria-pressed',String(Number(b.dataset.size)===game.size));
    $('gridSetting').checked=settings.grid;$('animationSetting').checked=settings.animation;$('gamesCount').textContent=String(stats.games);$('winsCount').textContent=String(stats.wins);$('bestLength').textContent=String(stats.longest);
    const oldRecords=Object.entries(stats.legacyBest).filter(([,value])=>value>0).map(([key,value])=>{const[size,speed]=key.split('-');return size+' × '+size+' · 旧版每格 '+(speed==='2'?170:100)+' 毫秒：'+value+' 分';});
    $('legacyRecords').hidden=!oldRecords.length;$('legacyRecords').textContent=oldRecords.length?'旧版其他速度纪录（独立保留）：'+oldRecords.join('；')+'。':'';
    canvas.setAttribute('aria-label',game.size+'行'+game.size+'列贪吃蛇棋盘，'+game.score+'分，蛇长'+game.snake.length+'格，'+(game.status==='ready'?'准备开始':manualPaused?'已暂停':game.status==='playing'?'游戏中':'本局结束'));canvas.dataset.status=game.status;canvas.dataset.head=String(game.snake[0]);renderStorage();draw();
  }
  function begin(){if(game.status!=='ready'||!available())return;game=E.start(game);manualPaused=false;message='看好前路，给下一次转弯留出空间。';resetFrame(true);render();save();canvas.focus();}
  function turn(direction){if(!available()||!['ready','playing'].includes(game.status))return;game=E.queueTurn(game,direction);if(game.status==='ready')begin();else save();canvas.focus();}
  function advance(){if(!running())return;const before=game;game=E.step(game);previousSnake=before.snake.slice();previousFood=before.food;updateBest();
    if(['lost','won'].includes(game.status)){resetFrame(true);recordEnd();message=game.status==='won'?'填满棋盘，你赢下了这一局！':game.reason==='wall'?'碰到围墙，本局结束。':'碰到自己，本局结束。';}
    render();save();
  }
  function tick(timestamp){frame=null;if(pageAway)return;if(running()){if(lastFrame===null)lastFrame=timestamp;const delta=Math.max(0,timestamp-lastFrame);lastFrame=timestamp;meta.elapsed+=delta;const duration=E.moveInterval(game);accumulator+=Math.min(delta,duration);if(accumulator>=duration){accumulator-=duration;advance();}else if(previousSnake&&!reducedMotion&&settings.animation)draw();renderTime();if(timestamp-lastSavedAt>=1000){lastSavedAt=timestamp;save();}}else resetFrame();frame=window.requestAnimationFrame(tick);}
  function schedule(){if(frame===null&&!pageAway)frame=window.requestAnimationFrame(tick);}
  function setPaused(value){if(game.status!=='playing')return;settleClock();manualPaused=value;resetFrame();message=value?'已暂停，蛇身与用时都会停住。':'继续前进，慢慢找准节奏。';render();save();if(value)$('resumeButton').focus();else canvas.focus();}
  function openDialog(id){settleClock();resetFrame();$(id).showModal();render();}
  function closeDialog(id){$(id).close();resetFrame();if(id==='confirmDialog')pending=null;render();}
  function startNew(options={size:game.size,speed:game.speed}){game=E.createGame({...options,seed:seed()});meta={id:newId(),elapsed:0};manualPaused=false;inspectResult=false;pending=null;resetFrame(true);message='新棋盘已准备好，选择方向再出发。';render();save();canvas.focus();}
  function requestNew(options={size:game.size,speed:game.speed},force=false){if(dialogOpen())return;if(!force&&!game.legacySpeed&&options.size===game.size&&options.speed===game.speed)return;pending={...options};openDialog('confirmDialog');}
  restore();updateBest();recordEnd();render();save();schedule();
  $('startButton').addEventListener('click',begin);$('resumeButton').addEventListener('click',()=>setPaused(false));$('pauseButton').addEventListener('click',()=>setPaused(!manualPaused));$('newGameButton').addEventListener('click',()=>requestNew(undefined,true));$('resultNewButton').addEventListener('click',()=>{startNew();begin();});$('inspectButton').addEventListener('click',()=>{inspectResult=true;render();canvas.focus();});
  for(const b of document.querySelectorAll('[data-direction]'))b.addEventListener('click',()=>turn(b.dataset.direction));for(const b of document.querySelectorAll('[data-speed]'))b.addEventListener('click',()=>requestNew({size:game.size,speed:Number(b.dataset.speed)}));for(const b of document.querySelectorAll('[data-size]'))b.addEventListener('click',()=>requestNew({size:Number(b.dataset.size),speed:game.speed}));
  $('gridSetting').addEventListener('change',()=>{settings.grid=$('gridSetting').checked;draw();save();});$('animationSetting').addEventListener('change',()=>{settings.animation=$('animationSetting').checked;previousSnake=null;draw();save();});
  $('rulesButton').addEventListener('click',()=>openDialog('rulesDialog'));for(const b of document.querySelectorAll('[data-close]'))b.addEventListener('click',()=>closeDialog(b.dataset.close));$('confirmActionButton').addEventListener('click',()=>{if(!$('confirmDialog').open||!pending)return;const options=pending;$('confirmDialog').close();startNew(options);});
  for(const dialog of document.querySelectorAll('dialog'))dialog.addEventListener('close',()=>{if(dialog.open)return;if(dialog.id==='confirmDialog')pending=null;resetFrame();render();});
  const keys={arrowup:'up',w:'up',arrowdown:'down',s:'down',arrowleft:'left',a:'left',arrowright:'right',d:'right'};
  document.addEventListener('keydown',event=>{if(event.ctrlKey||event.metaKey||event.altKey||menuOpen||pageAway||document.hidden||dialogOpen())return;const target=event.target;if(target?.closest?.('input,select,textarea,summary,a,button,[contenteditable="true"]'))return;const key=event.key.toLowerCase();if(keys[key]){event.preventDefault();if(!event.repeat)turn(keys[key]);}else if((key==='p'||key==='escape')&&!event.repeat){event.preventDefault();setPaused(!manualPaused);}else if((key===' '||key==='enter')&&!event.repeat){event.preventDefault();if(game.status==='ready')begin();else if(game.status==='playing')setPaused(!manualPaused);}else if(key==='r'&&!event.repeat){event.preventDefault();requestNew(undefined,true);}});
  document.addEventListener('collection-menu-change',event=>{settleClock();menuOpen=!!event.detail?.open;resetFrame();render();save();});document.addEventListener('visibilitychange',()=>{if(document.hidden)settleClock();resetFrame();render();save();});
  window.addEventListener('blur',()=>{if(game.status==='playing'&&!menuOpen&&!dialogOpen())setPaused(true);});window.addEventListener('resize',()=>{previousSnake=null;draw();});
  window.addEventListener('pagehide',()=>{settleClock();pageAway=true;if(frame!==null)window.cancelAnimationFrame(frame);frame=null;resetFrame();save();});window.addEventListener('pageshow',()=>{pageAway=false;resetFrame();render();schedule();});
  media?.addEventListener?.('change',event=>{reducedMotion=event.matches;previousSnake=null;draw();});
})();
