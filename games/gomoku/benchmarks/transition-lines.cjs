'use strict';
// Classify a completed transition audit using only the recorded choices and the rules.
const assert = require('node:assert/strict');
const E = require('../engine.js');
const {replay} = require('./paired-policy-audit.cjs');
const {examine, audit} = require('./transition-audit.cjs');
const {solveDepth} = require('./depth-oracle.cjs');
const {proveRoot} = require('./forcing-20261102.cjs');
const {verifyImmutable} = require('./deep-forcing-20261103.cjs');
const corpus = require('./paired-policies-19-20261119.json');
const DIRS = [[1,0],[0,1],[1,1],[1,-1]];
const same = (a,b) => a.r===b.r && a.c===b.c;

function onPreviousLine(source,ply,move){
  const at=i=>[Math.floor(source.moves[i]/corpus.size),source.moves[i]%corpus.size];
  const [r,c]=at(ply-2),[y,x]=at(ply-4);
  return DIRS.some(([dr,dc])=>(r-y)*dc===(c-x)*dr && (move.r-r)*dc===(move.c-c)*dr);
}

// Select possible crossed open threes. This geometry is a proposal only.
// A successful two-attack proof still has to survive every legal defense.
function crossedThrees(game){
  const moves=[];
  for(let r=0;r<game.size;r++)for(let c=0;c<game.size;c++)if(game.grid[r][c]===0){
    let axes=0;
    for(const [dr,dc] of DIRS){
      for(let offset=-4;offset<=-1;offset++){
        const y=r+offset*dr,x=c+offset*dc;
        if(game.grid[y]?.[x]!==0 || game.grid[y+5*dr]?.[x+5*dc]!==0)continue;
        let stones=0, blocked=false;
        for(let j=1;j<=4;j++){
          const p=game.grid[y+j*dr][x+j*dc];
          if(p===game.turn)stones++;else if(p)blocked=true;
        }
        if(!blocked && stones===2){axes++;break;}
      }
    }
    if(axes>=2 && E.isLegalMove(game.grid,r,c,game.turn,game.rule))moves.push({r,c});
  }
  return moves;
}

function examineCrosses(game){
  const result={tested:0,unknown:0,refuted:0,wins:[]};
  if(game.gameOver)return result;
  for(const p of crossedThrees(game)){
    result.tested++;
    const line=proveRoot(game.grid,game.turn,p,game.rule);
    if(line.status==='proved'){
      assert(verifyImmutable(game,game.turn,line.proof,{maxNodes:1000000}));
      result.wins.push(p);
    }else result[line.status]++;
  }
  return result;
}

// Stop on the first move which escapes this model; an unresolved move can
// never support an all-moves loss claim. Each proved counter is replayed by examine.
function checkEveryDefense(game){
  const statuses={proved:0,refuted:0,unknown:0,terminal:0};
  let complete=true, escape=null;
  const roots=new Map(), unresolved=[];
  for(let r=0;r<game.size && !escape;r++)for(let c=0;c<game.size;c++){
    if(game.grid[r][c])continue;
    const counter=examine(game,{r,c});
    if(!counter)continue;
    statuses[counter.status]++;
    if(counter.status==='proved'){
      const root=counter.proof.move, key=root.r+','+root.c;
      roots.set(key,(roots.get(key)??0)+1);
    }else if(counter.status==='unknown'){
      unresolved.push({r,c,reason:counter.reason});
    }else{
      escape={r,c};
      complete=false;
      break;
    }
  }
  return {statuses,escape,allLose:complete && statuses.proved>0 && !unresolved.length,
    roots:Object.fromEntries(roots),unresolved};
}

function diagnose(row){
  const source=corpus.games.find(g=>g.seed===row.seed);
  assert(source && source.split==='development');
  const game=replay(source,row.probe.ply),attacker=3-game.turn;
  const actual=E.play(game,row.move.r,row.move.c),original=E.play(game,row.recorded.r,row.recorded.c);
  const threat=solveDepth(game.grid,attacker,{rule:game.rule,model:'vcf',maxDepth:4,maxNodes:180000,timeMs:1800});
  const out={seed:row.seed,ply:row.probe.ply,actualStraight:onPreviousLine(source,row.probe.ply,row.move),
    recordedStraight:onPreviousLine(source,row.probe.ply,row.recorded),priorStatus:threat.status,priorReason:threat.reason};
  if(threat.status==='proved'){
    assert(verifyImmutable(game,attacker,threat.proof));
    out.priorRoot=threat.proof.move;
    for(const [label,after,counter] of [['actual',actual,row.actual],['original',original,row.original]]){
      const survives=!after.gameOver && verifyImmutable(after,attacker,threat.proof);
      out[label+'Change']=survives?'original-certificate-survives':
        counter.status==='proved'?(same(counter.proof.move,out.priorRoot)?'new-continuation':'different-proved-root'):
        counter.status;
    }
  }
  if(row.probe.tag==='quiet-or-line'){
    out.actualCross=examineCrosses(actual);
    out.recordedCross=same(row.move,row.recorded)?out.actualCross:examineCrosses(original);
  }
  if(row.actual.status==='proved')out.everyDefense=checkEveryDefense(game);
  if(row.actual.status==='unknown'){
    const limits={maxDepth:6,maxNodes:4000000,timeMs:12000};
    const result=solveDepth(actual.grid,actual.turn,{...limits,rule:game.rule,model:'vcf'});
    if(result.status==='proved')assert(verifyImmutable(actual,actual.turn,result.proof));
    out.extended={limits,result};
  }
  return out;
}

async function main(){
  const [file,mode='classify']=process.argv.slice(2);
  if(!['classify','trace'].includes(mode))throw Error('Expected classify or trace');
  const report=require(file ? require('node:path').resolve(file) : '../../../docs/gomoku-transitions-15s-20261119.json');
  const visited=new Set();
  for(const row of report.rows){
    if(mode==='classify'){
      console.log(JSON.stringify(diagnose(row)));
      continue;
    }
    if(row.actual.status!=='proved')continue;
    const source=corpus.games.find(g=>g.seed===row.seed);
    assert.equal(source.split,'development');
    for(const delta of [2,4]){
      const ply=row.probe.ply-delta, key=source.seed+'-'+ply;
      if(ply<0||visited.has(key))continue;
      visited.add(key);
      const earlier=await audit(source,{ply,tag:'two-earlier-turns'},report.budgetMs);
      if(earlier.actual.status==='proved')earlier.everyDefense=checkEveryDefense(replay(source,ply));
      console.log(JSON.stringify(earlier));
    }
  }
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={diagnose,onPreviousLine,crossedThrees,examineCrosses,checkEveryDefense};
