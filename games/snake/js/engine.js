(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.SnakeEngine=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const VERSION=2,RULE_VERSION='classic-walls-v1';
  const SIZES=Object.freeze([16,20,24]),SPEEDS=Object.freeze([1,2,3]),DIRECTIONS=Object.freeze(['up','right','down','left']);
  const DELTAS=Object.freeze({up:Object.freeze([0,-1]),right:Object.freeze([1,0]),down:Object.freeze([0,1]),left:Object.freeze([-1,0])});
  const INTERVALS=Object.freeze([220,130,75]),LEGACY_INTERVALS=Object.freeze({2:170,4:100}),MAX_MOVES=1000000000;
  const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const own=(v,key)=>Object.prototype.hasOwnProperty.call(v,key);
  const uint=v=>Number.isSafeInteger(v)&&v>=0&&v<=0xffffffff;
  const int=(v,lo,hi)=>Number.isSafeInteger(v)&&v>=lo&&v<=hi;
  const nextRandom=rng=>(Math.imul(rng,1664525)+1013904223)>>>0;
  const opposite=(a,b)=>DIRECTIONS.includes(a)&&DIRECTIONS[(DIRECTIONS.indexOf(a)+2)%4]===b;
  function interval(speed){if(!SPEEDS.includes(speed))throw Error('速度档位不合法');return INTERVALS[speed-1];}
  function validLegacySpeed(game){return !own(game,'legacySpeed')||game.speed===2&&game.legacySpeed===2||game.speed===3&&game.legacySpeed===4;}
  function moveInterval(game){
    if(!object(game)||game.version!==VERSION||!SPEEDS.includes(game.speed)||!validLegacySpeed(game))throw Error('贪吃蛇速度设置不合法');
    return own(game,'legacySpeed')?LEGACY_INTERVALS[game.legacySpeed]:interval(game.speed);
  }
  function initialSnake(size){const middle=Math.floor(size/2),head=middle*size+middle;return[head,head-1,head-2];}
  function pointAfter(game,direction=game.direction){
    const index=game.snake[0],[dx,dy]=DELTAS[direction],x=index%game.size+dx,y=Math.floor(index/game.size)+dy;
    return x<0||x>=game.size||y<0||y>=game.size?null:y*game.size+x;
  }
  function foodFor(game){
    const occupied=new Set(game.snake),empty=[];
    for(let i=0;i<game.size*game.size;i++)if(!occupied.has(i))empty.push(i);
    if(!empty.length)return{...game,food:null,queue:[],status:'won',reason:'filled'};
    const rngState=nextRandom(game.rngState);
    return{...game,rngState,food:empty[Math.floor(rngState/0x100000000*empty.length)]};
  }
  function createGame(options={}){
    if(!object(options))throw Error('贪吃蛇设置不合法');
    const size=options.size===undefined?20:options.size,speed=options.speed===undefined?2:options.speed,seed=options.seed===undefined?1:options.seed;
    if(!SIZES.includes(size)||!SPEEDS.includes(speed)||!uint(seed))throw Error('贪吃蛇设置不合法');
    return foodFor({version:VERSION,size,speed,seed,rngState:seed,snake:initialSnake(size),direction:'right',queue:[],food:null,score:0,moves:0,status:'ready',reason:null});
  }
  function start(game){return game.status==='ready'?{...game,snake:game.snake.slice(),queue:game.queue.slice(),status:'playing'}:game;}
  function queueTurn(game,direction){
    if(!['ready','playing'].includes(game.status)||!DIRECTIONS.includes(direction)||game.queue.length>=2)return game;
    const previous=game.queue.at(-1)||game.direction;
    if(previous===direction||opposite(previous,direction))return game;
    return{...game,queue:[...game.queue,direction]};
  }
  function step(game){
    if(game.status!=='playing')return game;
    const direction=game.queue[0]||game.direction,queue=game.queue.slice(1),head=pointAfter(game,direction);
    const eating=head!==null&&head===game.food,occupied=eating?game.snake:game.snake.slice(0,-1);
    if(head===null||occupied.includes(head))return{...game,snake:game.snake.slice(),direction,queue:[],status:'lost',reason:head===null?'wall':'self'};
    if(game.moves>=MAX_MOVES)return{...game,queue:[],status:'lost',reason:'move-limit'};
    const next={...game,direction,queue,snake:[head,...(eating?game.snake:game.snake.slice(0,-1))],score:game.score+(eating?10:0),moves:game.moves+1};
    return eating?foodFor(next):next;
  }
  function adjacent(a,b,size){return Math.abs(a%size-b%size)+Math.abs(Math.floor(a/size)-Math.floor(b/size))===1;}
  function movementDirection(head,neck,size){
    const dx=head%size-neck%size,dy=Math.floor(head/size)-Math.floor(neck/size);
    return DIRECTIONS.find(name=>DELTAS[name][0]===dx&&DELTAS[name][1]===dy);
  }
  function validateGame(game){
    if(!object(game)||game.version!==VERSION||!SIZES.includes(game.size)||!SPEEDS.includes(game.speed)||!validLegacySpeed(game)||!uint(game.seed)||!uint(game.rngState)||!DIRECTIONS.includes(game.direction)||!['ready','playing','lost','won'].includes(game.status))return false;
    const count=game.size*game.size;
    if(!Array.isArray(game.snake)||game.snake.length<3||game.snake.length>count||Object.keys(game.snake).length!==game.snake.length||!game.snake.every(v=>int(v,0,count-1))||new Set(game.snake).size!==game.snake.length)return false;
    if(!game.snake.every((v,i)=>i===0||adjacent(v,game.snake[i-1],game.size))||!int(game.moves,0,MAX_MOVES)||game.moves<game.snake.length-3||game.score!==(game.snake.length-3)*10)return false;
    if(!Array.isArray(game.queue)||game.queue.length>2||Object.keys(game.queue).length!==game.queue.length)return false;
    let previous=game.direction;
    for(const direction of game.queue){if(!DIRECTIONS.includes(direction)||previous===direction||opposite(previous,direction))return false;previous=direction;}
    if(game.status==='won'){
      if(game.snake.length!==count||game.food!==null||game.reason!=='filled')return false;
    }else if(!int(game.food,0,count-1)||game.snake.includes(game.food)||game.snake.length===count)return false;
    if(['ready','playing'].includes(game.status)&&game.reason!==null)return false;
    if(game.status==='lost'){
      if(game.queue.length||!['wall','self','move-limit'].includes(game.reason))return false;
      const head=pointAfter(game);
      if(game.reason==='wall'&&head!==null||game.reason==='self'&&(head===null||!game.snake.slice(0,-1).includes(head))||game.reason==='move-limit'&&game.moves!==MAX_MOVES)return false;
      if(game.direction===movementDirection(game.snake[1],game.snake[0],game.size))return false;
    }else if(game.direction!==movementDirection(game.snake[0],game.snake[1],game.size))return false;
    let expectedRng=game.seed;
    const draws=game.snake.length-2-(game.status==='won'?1:0);
    for(let i=0;i<draws;i++)expectedRng=nextRandom(expectedRng);
    if(game.rngState!==expectedRng)return false;
    if(game.status==='ready'||game.moves===0){
      const initial=createGame({size:game.size,speed:game.speed,seed:game.seed});
      if(game.score!==0||game.moves!==0||game.direction!=='right'||game.food!==initial.food||game.snake.some((v,i)=>v!==initial.snake[i]))return false;
    }
    return true;
  }
  function serializeState(game){if(!validateGame(game))throw Error('贪吃蛇存档不合法');return JSON.stringify(game);}
  function migrateState(game){
    if(!object(game))throw Error('贪吃蛇存档不合法');
    let migrated=game;
    if(game.version===1){
      if(!int(game.speed,1,5)||own(game,'legacySpeed'))throw Error('贪吃蛇旧版存档不合法');
      const speed=game.speed===1?1:game.speed<=3?2:3;
      migrated={...game,version:VERSION,speed};
      // The removed speeds keep their actual cadence and separate record identity until a new game.
      if(game.speed===2||game.speed===4)migrated.legacySpeed=game.speed;
    }
    if(!validateGame(migrated))throw Error('贪吃蛇存档不合法');
    return{...migrated,snake:migrated.snake.slice(),queue:migrated.queue.slice()};
  }
  function deserializeState(text){if(typeof text!=='string'||text.length>20000)throw Error('贪吃蛇存档过大或格式不合法');return migrateState(JSON.parse(text));}
  return Object.freeze({VERSION,RULE_VERSION,SIZES,SPEEDS,DIRECTIONS,DELTAS,MAX_MOVES,interval,moveInterval,initialSnake,pointAfter,createGame,start,queueTurn,step,validateGame,serializeState,migrateState,deserializeState});
});
