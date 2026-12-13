'use strict';
const assert = require('node:assert/strict');
const E = require('../engine.js');
const AI = require('../ai.js');
const corpus = require('./paired-policies-19-20261119.json');
const {replay} = require('./paired-policy-audit.cjs');
const {solveDepth} = require('./depth-oracle.cjs');
const {verifyImmutable} = require('./deep-forcing-20261103.cjs');

const DIRECTIONS = [[0,1],[1,0],[1,1],[1,-1]];
const LIMITS = {model:'vcf', maxDepth:4, maxNodes:180000, timeMs:1800};
const index = (p) => p.r * corpus.size + p.c;
const point = (i) => ({r:Math.floor(i/corpus.size), c:i%corpus.size});

function axis(a,b) {
  const dy=a.r-b.r, dx=a.c-b.c;
  return DIRECTIONS.findIndex(([y,x])=>dy*x===dx*y);
}

// Independent geometry used only to select examples; counts are not proofs.
function profile(game) {
  const counts=[null,[0,0,0,0],[0,0,0,0]], threeAxes=[null,new Set(),new Set()];
  let hasFour=false;
  for(const [dir,[dy,dx]] of DIRECTIONS.entries()){
    for(let r=0;r<game.size;r++)for(let c=0;c<game.size;c++){
      if(game.grid[r+4*dy]?.[c+4*dx]===undefined)continue;
      let black=0,white=0;
      for(let i=0;i<5;i++){
        const p=game.grid[r+i*dy][c+i*dx];
        black+=Number(p===1);white+=Number(p===2);
      }
      if(black&&white)continue;
      const n=black+white,p=black?1:2;
      if(n===4)hasFour=true;
      if(n===3)threeAxes[p].add(dir);
      if(n===2||n===3)counts[p][n]++;
    }
  }
  return {hasFour, own:counts[game.turn], enemy:counts[3-game.turn], enemyAxes:threeAxes[3-game.turn].size};
}

function selectProbes(source){
  assert.equal(source.split,'development');
  const rows=[];
  let game=E.createGame(corpus.size,source.rule);
  for(let ply=0;ply<source.moves.length;ply++){
    const next=point(source.moves[ply]);
    if(ply>=8 && ply<source.moves.length-2 && ply!==source.probePly){
      const f=profile(game);
      if(!f.hasFour){
        const a=point(source.moves[ply-2]),b=point(source.moves[ply-4]);
        const straight=axis(next,a)>=0 && axis(next,a)===axis(a,b);
        rows.push({ply,straight,enemyAxes:f.enemyAxes,enemyThrees:f.enemy[3],ownThrees:f.own[3],
          // Prefer different approach directions, then positions with few counterattacks.
          defense:5*f.enemyAxes+Math.min(f.enemy[3],8)-Math.min(f.own[3],4),
          quiet:12*Number(straight)-3*(f.enemy[3]+f.own[3])+Math.min(f.own[2],12)});
      }
    }
    game=E.play(game,next.r,next.c);assert(game);
  }
  const used=[];
  function pick(tag,score){
    const ordered=rows.filter(row=>used.every(other=>Math.abs(row.ply-other.ply)>=2))
      .sort((a,b)=>score(b)-score(a)||a.ply-b.ply);
    if(ordered.length)used.push({...ordered[0],tag});
  }
  pick('multiple-directions',r=>r.defense);
  pick('quiet-or-line',r=>r.quiet);
  pick('contested',r=>2*Math.min(r.enemyThrees,r.ownThrees)+r.enemyAxes);
  return used;
}

function examine(game,move){
  const next=E.play(game,move.r,move.c);
  if(!next)return null;
  if(next.gameOver)return {status:'terminal',winner:next.winner};
  const {status,reason,proof,completedDepth,nodes}=solveDepth(next.grid,next.turn,{...LIMITS,rule:game.rule});
  if(status==='proved')assert(verifyImmutable(next,next.turn,proof),'Independent replay rejected counter');
  return {status,reason,proof,completedDepth,nodes};
}

async function audit(source,probe,budgetMs){
  const game=replay(source,probe.ply);
  const result=await AI.createEngine().search({grid:game.grid,piece:game.turn,rule:game.rule,
    difficulty:'standard',budgetMs,diagnostics:true});
  const move={r:result.move.r,c:result.move.c};
  const actual=examine(game,move);
  const recorded=point(source.moves[probe.ply]);
  const original=index(recorded)===index(move)?actual:examine(game,recorded);
  const alternatives=[];
  if(actual.status==='proved'){
    const points=[recorded, actual.proof.move,...(actual.proof.winningPoints||[]),
      ...(result.candidateMoves||[]),...result.rootRanks];
    const seen=new Set([index(move)]);
    for(const p of points){
      if(seen.has(index(p)))continue;
      seen.add(index(p));
      const counter=index(p)===index(recorded)?original:examine(game,p);
      if(!counter)continue;
      const label=counter.status;
      alternatives.push({move:point(index(p)),status:label,reason:counter.reason,
        rank:result.rootRanks.find(q=>index(q)===index(p))?.rank,
        finalCandidate:result.candidateMoves?.some(q=>index(q)===index(p))??false});
      if(label==='refuted'||label==='terminal'||alternatives.length>=16)break;
    }
  }
  return {seed:source.seed,rule:game.rule,probe,move,recorded,actual,original,alternatives,
    source:result.source,depth:result.depth,elapsed:result.elapsed,stop:result.stopReason,
    rank:result.rootRanks.find(p=>index(p)===index(move))?.rank,opponentRoots:result.opponentSearch?.excludedRoots,
    defense:result.defenseSearch};
}

async function main(){
  const budgetMs=Number(process.argv[2]??15000);
  if(!Number.isInteger(budgetMs)||budgetMs<1||budgetMs>15000)throw Error('Invalid budget');
  for(const s of corpus.games.filter(s=>s.split==='development')){
    for(const p of selectProbes(s))console.log(JSON.stringify(await audit(s,p,budgetMs)));
  }
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={selectProbes,audit,examine};
