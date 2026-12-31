'use strict';
// Round 3: authoritative puzzle generation, submission lock, manual reveals and sudden death.
const crypto=require('node:crypto');
const SIZE=3,ROUNDS=3,LIMIT=30000,MAX=5;
const phases=new Set(['quiz_ready','quiz_question','quiz_locked','quiz_reveal','quiz_buzzer','quiz_buzzer_review','quiz_finished']);
const isQuiz=room=>phases.has(room.phase);
function findGroups(grid,target){
 const groups=[];
 // Enumerate every complete axis-aligned rectangle once, including single cells.
 for(let r=0;r<SIZE;r++)for(let c=0;c<SIZE;c++)
  for(let h=1;r+h<=SIZE;h++)for(let w=1;c+w<=SIZE;w++){
   let sum=0,cells=[];
   for(let y=r;y<r+h;y++)for(let x=c;x<c+w;x++){const i=y*SIZE+x;sum+=grid[i];cells.push(i);}
   if(sum===target)groups.push({axis:h*w===1?'S':h===1?'H':w===1?'V':'R',cells});
  }
 return groups;
}
function generate(used=new Set()){
 // Higher difficulty: positive 1–9, varied digits, close-but-wrong sums and
 // multiple valid shapes. Prefer a randomly chosen answer count, not always the same.
 const preferSingle=crypto.randomInt(3)===0,desired=crypto.randomInt(2,7);
 let fallback=null;
 function store(candidate){used.add(candidate.key);return {id:crypto.randomBytes(10).toString('hex'),grid:candidate.grid,target:candidate.target,groups:candidate.groups,answer:candidate.groups.length};}
 for(let i=0;i<1500;i++){
  const grid=Array.from({length:SIZE*SIZE},()=>crypto.randomInt(1,10));
  const key=grid.join(',');if(used.has(key)||new Set(grid).size<5||grid.filter(n=>n>=6).length<2)continue;
  // Each rectangle is counted once, then all possible targets are considered.
  const sums=new Map();
  for(let r=0;r<SIZE;r++)for(let c=0;c<SIZE;c++)
   for(let h=1;r+h<=SIZE;h++)for(let w=1;c+w<=SIZE;w++){
    let sum=0,cells=[];
    for(let y=r;y<r+h;y++)for(let x=c;x<c+w;x++){const j=y*SIZE+x;sum+=grid[j];cells.push(j);}
    const group={axis:h*w===1?'S':h===1?'H':w===1?'V':'R',cells};
    if(!sums.has(sum))sums.set(sum,[]);sums.get(sum).push(group);
   }
  const candidates=[];
  for(const [target,groups] of sums){
   if(target<(preferSingle?6:9)||target>(preferSingle?9:20)||groups.length<2||groups.length>7)continue;
   if(!groups.some(g=>g.axis==='H'||g.axis==='V')||!groups.some(g=>g.cells.length>=3))continue;
   if(preferSingle?!groups.some(g=>g.axis==='S'):!groups.some(g=>g.axis==='R'))continue;
   if((sums.get(target-1)?.length||0)+(sums.get(target+1)?.length||0)<3)continue;
   candidates.push({key,grid,target,groups});
  }
  // Exact desired counts get priority, otherwise keep the best legal fallback.
  const exact=candidates.filter(c=>c.groups.length===desired);
  if(exact.length)return store(exact[crypto.randomInt(exact.length)]);
  for(const c of candidates)if(!fallback||Math.abs(c.groups.length-desired)<Math.abs(fallback.groups.length-desired))fallback=c;
  if(i>=299&&fallback)return store(fallback);
 }
 if(fallback)return store(fallback);
 throw Error('題目產生失敗，請再次開始。');
}
function create(room,now,practice=false){
 if(practice){if(room.phase!=='lobby')throw Error('請在大廳開啟第三回合測試。');}
 else if(room.phase!=='race_finished'||!room.race)throw Error('請先完成第二回合。');
 const ids=practice?[...room.players.values()].filter(p=>p.connected).slice(0,MAX).map(p=>p.id):
  room.race.result.map(x=>x.id).filter(id=>room.players.has(id)).slice(0,MAX);
 if(!ids.length)throw Error('沒有可參加第三回合的玩家。');
 room.quiz={practice:practice||!!room.race?.practice,players:new Map(ids.map(id=>[id,{id,score:0,history:[]}])),
  round:0,buzzerRound:0,question:null,deadline:0,attempts:new Map(),tieIds:[],champion:null,used:new Set(),revealed:false,startAt:0};
 room.phase='quiz_ready';
}
function eligible(q){return q.question?.kind==='buzzer'?q.tieIds:[...q.players.keys()];}
function start(room,now){
 const q=room.quiz;if(!q)throw Error('尚未準備第三回合。');
 const phase=room.phase;
 const normal=phase==='quiz_ready'||(phase==='quiz_reveal'&&q.round<ROUNDS);
 const buzzer=(phase==='quiz_reveal'&&q.round===ROUNDS&&q.tieIds.length>1)||phase==='quiz_buzzer_review';
 if(!normal&&!buzzer)throw Error('現在無法開始下一題。');
 const question=generate(q.used);
 if(normal)q.round++;else q.buzzerRound++;
 question.kind=normal?'normal':'buzzer';
 q.question=question;q.deadline=now+LIMIT;q.attempts.clear();q.revealed=false;q.startAt=now;
 room.phase=normal?'quiz_question':'quiz_buzzer';
}
function finish(room,id,now){
 const q=room.quiz;q.champion={id,name:room.players.get(id)?.name||'玩家',score:q.players.get(id).score,time:now};
 q.revealed=true;room.phase='quiz_finished';
}
function tick(room,now){
 const q=room.quiz;if(!q)return;
 if(room.phase==='quiz_question'&&now>=q.deadline)room.phase='quiz_locked';
 if(room.phase==='quiz_buzzer'&&(now>=q.deadline||eligible(q).every(id=>q.attempts.has(id)))){
  q.revealed=true;room.phase='quiz_buzzer_review';
 }
}
function submit(room,player,m,now){
 const q=room.quiz;tick(room,now);
 if(!q||!q.question||m.questionId!==q.question.id)throw Error('題目已更新，請重新作答。');
 if(room.phase!=='quiz_question'&&room.phase!=='quiz_buzzer')throw Error('本題已停止作答。');
 if(!player.connected||!eligible(q).includes(player.id))throw Error('你沒有本題作答資格。');
 if(room.phase==='quiz_buzzer'&&q.attempts.has(player.id))throw Error('本題已確認，不能再修改。');
 if(typeof m.answer!=='number'||!Number.isInteger(m.answer)||m.answer<0||m.answer>36)throw Error('請輸入 0～36 的整數。');
 const attempt={answer:m.answer,correct:m.answer===q.question.answer,at:now};q.attempts.set(player.id,attempt);
 if(room.phase==='quiz_buzzer'&&attempt.correct)finish(room,player.id,now);
 else tick(room,now);
 return true;
}
function reveal(room,now){
 const q=room.quiz;tick(room,now);
 if(!q||!['quiz_question','quiz_locked'].includes(room.phase)||q.question?.kind!=='normal'||q.revealed)throw Error('目前無法揭曉本題答案。');
 for(const p of q.players.values()){
  const a=q.attempts.get(p.id),correct=a?.correct===true;
  p.history.push({round:q.round,answer:a?.answer??null,correct});if(correct)p.score++;
 }
 q.revealed=true;room.phase='quiz_reveal';
 if(q.round===ROUNDS){
  const max=Math.max(...[...q.players.values()].map(p=>p.score));
  q.tieIds=[...q.players.values()].filter(p=>p.score===max).map(p=>p.id);
  if(q.tieIds.length===1)finish(room,q.tieIds[0],now);
 }
}
function snapshot(room,now,viewer){
 const q=room.quiz;if(!q)return null;
 const question=q.question,activeIds=new Set(eligible(q)),isBuzzer=question?.kind==='buzzer';
 const rows=[...q.players.values()].map(p=>{
  const a=q.attempts.get(p.id);
  let status='waiting';
  if(question&&!activeIds.has(p.id))status='ineligible';
  else if(q.revealed)status=a?(a.correct?'correct':'wrong'):'timeout';
  else if(a)status=isBuzzer?'wrong':'submitted';
  return {id:p.id,name:room.players.get(p.id)?.name||'玩家',connected:!!room.players.get(p.id)?.connected,
   score:p.score,history:p.history,status,...(q.revealed?{answer:a?.answer??null}:{})};
 });
 return {practice:q.practice,round:q.round,totalRounds:ROUNDS,buzzerRound:q.buzzerRound,tieIds:q.tieIds,
  champion:q.champion,remaining:['quiz_question','quiz_buzzer'].includes(room.phase)?Math.max(0,q.deadline-now):0,
  duration:LIMIT,submitted:q.attempts.size,totalEligible:activeIds.size,rows,revealed:q.revealed,
  question:question?{id:question.id,kind:question.kind,grid:question.grid,target:question.target,
   ...(q.revealed?{answer:question.answer,groups:question.groups}:{})}:null,
  ...(viewer!==undefined?{myAnswer:q.attempts.get(viewer)?.answer??null}:{})};
}
module.exports={isQuiz,create,start,tick,submit,reveal,snapshot,generate,findGroups,SIZE,ROUNDS,LIMIT};
