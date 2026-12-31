'use strict';
// Round 3: authoritative puzzle generation, submission lock, manual reveals and sudden death.
const crypto=require('node:crypto');
const SIZE=4,ROUNDS=3,LIMIT=30000,MAX=5;
const phases=new Set(['quiz_ready','quiz_question','quiz_locked','quiz_reveal','quiz_buzzer','quiz_buzzer_review','quiz_finished']);
const isQuiz=room=>phases.has(room.phase);
function findGroups(grid,target){
 const groups=[];
 for(const [dr,dc,axis] of [[0,1,'H'],[1,0,'V']]){
  for(let r=0;r<SIZE;r++)for(let c=0;c<SIZE;c++){
   let sum=grid[r*SIZE+c],cells=[r*SIZE+c];
   for(let step=1;r+dr*step<SIZE&&c+dc*step<SIZE;step++){
    const i=(r+dr*step)*SIZE+c+dc*step;sum+=grid[i];cells.push(i);
    if(sum===target)groups.push({axis,cells:[...cells]});
    if(sum>=target)break; // all cells contain positive integers
   }
  }
 }
 return groups;
}
function generate(used=new Set()){
 // Medium difficulty: positive 1–5, both axes, at least one non-pair match.
 // Reject ambiguous/easy or overly crowded boards. No repeated board in this session.
 for(let i=0;i<12000;i++){
  const grid=Array.from({length:SIZE*SIZE},()=>crypto.randomInt(1,6)),target=crypto.randomInt(4,11);
  const key=grid.join(',')+':'+target;if(used.has(key))continue;
  const groups=findGroups(grid,target);
  if(groups.length<3||groups.length>10||!groups.some(g=>g.axis==='H')||!groups.some(g=>g.axis==='V')||!groups.some(g=>g.cells.length>=3))continue;
  used.add(key);return {id:crypto.randomBytes(10).toString('hex'),grid,target,groups,answer:groups.length};
 }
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
 if(room.phase==='quiz_question'&&(now>=q.deadline||eligible(q).every(id=>q.attempts.has(id))))room.phase='quiz_locked';
 if(room.phase==='quiz_buzzer'&&(now>=q.deadline||eligible(q).every(id=>q.attempts.has(id)))){
  q.revealed=true;room.phase='quiz_buzzer_review';
 }
}
function submit(room,player,m,now){
 const q=room.quiz;tick(room,now);
 if(!q||!q.question||m.questionId!==q.question.id)throw Error('題目已更新，請重新作答。');
 if(room.phase!=='quiz_question'&&room.phase!=='quiz_buzzer')throw Error('本題已停止作答。');
 if(!player.connected||!eligible(q).includes(player.id))throw Error('你沒有本題作答資格。');
 if(q.attempts.has(player.id))throw Error('本題已確認，不能再修改。');
 if(typeof m.answer!=='number'||!Number.isInteger(m.answer)||m.answer<0||m.answer>48)throw Error('請輸入 0～48 的整數。');
 const attempt={answer:m.answer,correct:m.answer===q.question.answer,at:now};q.attempts.set(player.id,attempt);
 if(room.phase==='quiz_buzzer'&&attempt.correct)finish(room,player.id,now);
 else tick(room,now);
 return true;
}
function reveal(room,now){
 const q=room.quiz;tick(room,now);
 if(!q||room.phase!=='quiz_locked'||q.question?.kind!=='normal'||q.revealed)throw Error('請等待所有玩家作答或 30 秒時間結束。');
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
