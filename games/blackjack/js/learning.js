(function(root,factory){
  'use strict';
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./coach.js'));
  else root.BlackjackLearning=factory(root.BlackjackCoach);
})(typeof globalThis!=='undefined'?globalThis:this,function(C){
  'use strict';
  const DAY=86400000,RELEARN=10*60000,INTERVALS=[1,3,7,14,30,60],LIMIT=1e9;
  const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
  const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=LIMIT;
  const time=n=>Number.isSafeInteger(n)&&n>=0&&n<=8.64e15;
  const categoryIds=C.CATEGORIES.map(c=>c.id);
  const create=()=>({version:2,wrongIds:[],daily:{},counts:{},items:{}});
  const emptyItem=legacyWrong=>({attempts:0,errors:0,streak:0,lastAt:0,dueAt:0,firstAction:null,firstCorrect:null,lastAction:null,lastCorrect:null,legacyWrong});
  function restore(raw){
    if(!object(raw)||![1,2].includes(raw.version)||!Array.isArray(raw.wrongIds)||raw.wrongIds.length>36||new Set(raw.wrongIds).size!==raw.wrongIds.length||!Array.from(raw.wrongIds).every(id=>C.resolveQuestion(id))||!object(raw.daily)||Object.keys(raw.daily).length>31||!object(raw.counts))throw Error('学习存档格式无效。');
    const state=create();state.wrongIds=raw.wrongIds.slice();
    for(const [date,day]of Object.entries(raw.daily)){
      const questions=C.dailyQuestions(date),ids=new Set(questions.map(q=>q.id));
      if(questions.length!==5||!object(day)||!object(day.answers))throw Error('每日题记录无效。');
      const answers={};
      for(const [id,action]of Object.entries(day.answers)){const q=C.resolveQuestion(id);if(!ids.has(id)||!q||!q.legalActions.includes(action))throw Error('每日题答案无效。');answers[id]=action;}
      state.daily[date]={answers};
    }
    for(const [category,item]of Object.entries(raw.counts)){
      if(!categoryIds.includes(category)||!object(item)||!count(item.total)||!count(item.correct)||item.correct>item.total)throw Error('分类答题计数无效。');
      state.counts[category]={total:item.total,correct:item.correct};
    }
    if(raw.version===1){for(const id of state.wrongIds)state.items[id]=emptyItem(true);return state;}
    if(!object(raw.items)||Object.keys(raw.items).length>36)throw Error('间隔复习记录无效。');
    const seenWrong=new Set(),attemptsByCategory={};
    for(const [id,item]of Object.entries(raw.items)){
      const q=C.resolveQuestion(id);
      if(!q||!object(item)||!['attempts','errors','streak'].every(k=>count(item[k]))||item.errors>item.attempts||item.streak>item.attempts-item.errors||!time(item.lastAt)||!time(item.dueAt)||typeof item.legacyWrong!=='boolean')throw Error('题目学习记录无效。');
      if(!item.attempts){
        if(!item.legacyWrong||item.errors||item.streak||item.lastAt||item.dueAt||item.firstAction!==null||item.firstCorrect!==null||item.lastAction!==null||item.lastCorrect!==null)throw Error('旧错题迁移记录无效。');
      }else{
        const first=C.checkAnswer(q,item.firstAction),last=C.checkAnswer(q,item.lastAction);
        if(item.legacyWrong||!first||!last||first.correct!==item.firstCorrect||last.correct!==item.lastCorrect||item.dueAt<item.lastAt||item.dueAt>item.lastAt+60*DAY||item.lastCorrect!==!!item.streak||item.errors===0&&!item.firstCorrect||item.errors===0&&!item.lastCorrect||item.errors===item.attempts&&item.firstCorrect)throw Error('题目答案或复习时间无效。');
        const totals=attemptsByCategory[q.category]||{total:0,correct:0};totals.total+=item.attempts;totals.correct+=item.attempts-item.errors;attemptsByCategory[q.category]=totals;
      }
      state.items[id]={...emptyItem(false),attempts:item.attempts,errors:item.errors,streak:item.streak,lastAt:item.lastAt,dueAt:item.dueAt,firstAction:item.firstAction,firstCorrect:item.firstCorrect,lastAction:item.lastAction,lastCorrect:item.lastCorrect,legacyWrong:item.legacyWrong};
      if(item.legacyWrong||item.lastCorrect===false)seenWrong.add(id);
    }
    if(seenWrong.size!==state.wrongIds.length||state.wrongIds.some(id=>!seenWrong.has(id)))throw Error('错题索引不一致。');
    for(const [category,totals]of Object.entries(attemptsByCategory)){const stored=state.counts[category];if(!stored||totals.total>stored.total||totals.correct>stored.correct)throw Error('总计与题目记录不一致。');}
    return state;
  }
  function recordAnswer(state,id,action,now=Date.now()){
    if(!object(state)||state.version!==2||!object(state.items)||!object(state.counts)||!Array.isArray(state.wrongIds))return state;
    const q=C.resolveQuestion(id),answer=C.checkAnswer(q,action);
    if(!q||!answer||!time(now))return state;
    const old=state.items[id]||emptyItem(false),counts=state.counts[q.category]||{total:0,correct:0};
    if(old.attempts>=LIMIT||old.errors>=LIMIT||counts.total>=LIMIT||old.attempts&&now<old.lastAt)return state;
    // 已答对而尚未到期时只是巩固，不把立即重复当作经历了多个记忆间隔。
    const early=answer.correct&&old.lastCorrect===true&&now<old.dueAt;
    const streak=answer.correct?old.streak+(early?0:1):0,delay=answer.correct?INTERVALS[Math.min(streak-1,INTERVALS.length-1)]*DAY:RELEARN;
    const dueAt=early?old.dueAt:now+delay;
    if(!time(dueAt))return state;
    const item={attempts:old.attempts+1,errors:old.errors+(answer.correct?0:1),streak,lastAt:now,dueAt,firstAction:old.attempts?old.firstAction:action,firstCorrect:old.attempts?old.firstCorrect:answer.correct,lastAction:action,lastCorrect:answer.correct,legacyWrong:false};
    const wrongIds=state.wrongIds.filter(value=>value!==id);if(!answer.correct)wrongIds.push(id);
    return {...state,version:2,wrongIds,counts:{...state.counts,[q.category]:{total:counts.total+1,correct:counts.correct+(answer.correct?1:0)}},items:{...state.items,[id]:item}};
  }
  function reviewQueue(state,now=Date.now()){
    if(!object(state)||!object(state.items)||!Array.isArray(state.wrongIds)||!time(now))return [];
    return Object.entries(state.items).filter(([id,item])=>item.legacyWrong||item.attempts&&item.dueAt<=now||state.wrongIds.includes(id)).sort(([idA,a],[idB,b])=>{
      const dueA=a.dueAt<=now,dueB=b.dueAt<=now;
      return Number(dueB)-Number(dueA)||Number(b.legacyWrong)-Number(a.legacyWrong)||b.errors-a.errors||a.lastAt-b.lastAt||a.dueAt-b.dueAt||idA.localeCompare(idB);
    }).map(([id])=>C.resolveQuestion(id));
  }
  function practiceQueue(state,options={}){
    if(!object(options))return [];
    const {category='all',seed,count:limit=6,now=Date.now()}=options;
    if(!object(state)||!object(state.items)||!object(state.counts)||!time(now)||!Number.isInteger(limit)||limit<1||limit>36)return [];
    const candidates=C.scenarios({category,seed,count:36});
    const priority=q=>{
      const item=state.items[q.id],totals=state.counts[q.category],weakness=totals&&totals.total?1-totals.correct/totals.total:.5;
      if(item&&item.legacyWrong)return 6000;
      if(item&&item.attempts&&item.dueAt<=now)return 5000+Math.min(20,item.errors)*30+Math.min(30,Math.max(0,(now-item.lastAt)/DAY));
      if(!item||!item.attempts)return 2500+weakness*300;
      return (item.lastCorrect?500:1500)+item.errors/item.attempts*200+weakness*100;
    };
    return candidates.map((q,index)=>({q,index,priority:priority(q)})).sort((a,b)=>b.priority-a.priority||a.index-b.index).slice(0,limit).map(item=>item.q);
  }
  function summary(state,now=Date.now()){
    const first={total:0,correct:0},categories={},items=Object.values(state.items);
    for(const [id,item]of Object.entries(state.items))if(item.attempts){const category=C.resolveQuestion(id).category,bucket=categories[category]||{total:0,correct:0};first.total++;bucket.total++;if(item.firstCorrect){first.correct++;bucket.correct++;}categories[category]=bucket;}
    return {first,categories,due:items.filter(item=>item.legacyWrong||item.attempts&&item.dueAt<=now).length,wrong:state.wrongIds.length};
  }
  return Object.freeze({create,restore,recordAnswer,reviewQueue,practiceQueue,summary,DAY,RELEARN});
});
