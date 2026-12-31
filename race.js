'use strict';
const crypto=require('node:crypto');
const T=require('./race-track');
const MAX=10,LAPS=3,TOP=5,MAX_TIME=7*60*1000;
const phases=new Set(['race_select','race_countdown','race_playing','race_finished']);
const isRace=room=>phases.has(room.phase);
function log(r,message){r.events.unshift({id:++r.seq,message});r.events.length=Math.min(r.events.length,7);}
function create(room,now,practice=false){
 if(practice){if(room.phase!=='lobby')throw Error('賽車測試需在大廳開啟。');}
 else if(room.phase!=='finished')throw Error('請先完成第一回合。');
 const ids=practice?[...room.players.values()].filter(p=>p.connected).slice(0,MAX).map(p=>p.id):room.result.map(p=>p.id).filter(id=>room.players.has(id)).slice(0,MAX);
 if(!ids.length)throw Error('至少需要一位玩家才能測試。');
 if(!practice&&!room.practice&&ids.length!==10)throw Error('正式第二回合必須由第一回合的 10 位晉級玩家參加。');
 const test=practice||room.practice===true;
 const r={practice:test,target:Math.min(TOP,ids.length),drivers:new Map(),boxes:T.boxes.map(()=>0),traps:[],nextTrap:0,
  countdownEnd:0,startAt:0,endAt:0,finished:[],result:[],events:[],seq:0};
 // Randomize starting grid independently of device connection order.
 for(let i=ids.length-1;i>0;i--){const j=crypto.randomInt(i+1);[ids[i],ids[j]]=[ids[j],ids[i]];}
 ids.forEach((id,i)=>r.drivers.set(id,{
  id,car:T.cars[i%T.cars.length].id,pilot:T.pilots[i%T.pilots.length].id,ready:false,
  progress:-(Math.floor(i/2)*39+15),lane:i%2?43:-43,speed:0,latVel:0,steer:0,gas:false,lastInput:0,
  item:null,boostUntil:0,shieldUntil:0,slowUntil:0,finishMs:0,status:'racing',rank:i+1,
  picked:0,used:0
 }));
 room.race=r;room.phase='race_select';log(r,'第二回合｜選擇車輛及車手');
}
function choose(room,p,m){
 const r=room.race,d=r?.drivers.get(p.id);if(!d||room.phase!=='race_select'||!p.connected)return;
 if(T.cars.some(c=>c.id===m.car))d.car=m.car;
 if(T.pilots.some(c=>c.id===m.pilot))d.pilot=m.pilot;
 d.ready=m.ready===true;
}
function start(room,now){
 const r=room.race;if(!r||room.phase!=='race_select')throw Error('尚未進入賽車選車階段。');
 const online=[...r.drivers.keys()].filter(id=>room.players.get(id)?.connected).length;
 const minimum=r.practice?1:Math.min(r.target,r.drivers.size);
 if(online<minimum)throw Error('目前至少需要 '+minimum+' 位已連線參賽者。');
 room.phase='race_countdown';r.countdownEnd=now+3000;log(r,'準備起跑！');
}
function input(room,p,m,now){
 const d=room.race?.drivers.get(p.id);
 if(!d||!p.connected||d.status!=='racing'||(room.phase!=='race_playing'&&room.phase!=='race_countdown'))return;
 if(typeof m.steer!=='number'||!Number.isFinite(m.steer))return;
 d.steer=T.clamp(m.steer,-1,1);d.gas=m.gas===true;d.lastInput=now;
}
function hit(r,d,now,name){
 if(d.shieldUntil>now){d.shieldUntil=0;log(r,name+'｜護盾抵擋攻擊');return;}
 d.slowUntil=Math.max(d.slowUntil,now+1650);d.speed*=.64;log(r,name+'｜受到道具干擾');
}
function useItem(room,p,now){
 const r=room.race,d=r?.drivers.get(p.id);
 if(room.phase!=='race_playing'||!d||!p.connected||d.status!=='racing'||!d.item)return;
 const item=d.item;d.item=null;d.used++;
 if(item==='turbo')d.boostUntil=now+2400;
 else if(item==='shield')d.shieldUntil=now+6500;
 else if(item==='oil'){
  r.traps.push({id:++r.nextTrap,s:T.wrap(d.progress-54),lane:d.lane,owner:d.id,until:now+10000});
 }else if(item==='wave'){
  const targets=[...r.drivers.values()].filter(o=>o.id!==d.id&&o.status==='racing'&&o.progress>d.progress&&o.progress-d.progress<=500)
   .sort((a,b)=>a.progress-b.progress);
  if(targets[0])hit(r,targets[0],now,room.players.get(targets[0].id)?.name||'玩家');
  else log(r,p.name+'｜震盪波未命中');
 }
 log(r,p.name+'｜使用'+T.items[item].name);
}
const wrapDist=(a,b)=>Math.min(T.wrap(a-b),T.wrap(b-a));
function ranking(r){const ordered=[...r.drivers.values()].sort((a,b)=>{
 const af=a.status==='finished',bf=b.status==='finished';if(af||bf)return af&&bf?a.finishMs-b.finishMs||a.rank-b.rank:af?-1:1;
 const ad=a.status==='dnf',bd=b.status==='dnf';if(ad!==bd)return ad?1:-1;return b.progress-a.progress||a.id-b.id;
 });ordered.forEach((d,i)=>d.rank=i+1);return ordered;}
function complete(room,now){
 const r=room.race;r.endAt=now;room.phase='race_finished';
 const ordered=ranking(r);
 r.result=ordered.filter(d=>d.status==='finished').slice(0,r.target).map(d=>({id:d.id,name:room.players.get(d.id)?.name||'玩家',rank:d.rank,time:d.finishMs}));
 for(const d of ordered)if(d.status==='racing')d.status='ended';
 log(r,'第二回合結束｜'+r.result.length+' 位晉級');
}
function tick(room,now,dt){
 const r=room.race;if(!r)return;
 if(room.phase==='race_countdown'){if(now<r.countdownEnd)return;room.phase='race_playing';r.startAt=now;log(r,'比賽開始！跑完三圈');}
 if(room.phase!=='race_playing')return;
 r.traps=r.traps.filter(o=>o.until>now);
 const finishes=[];
 const all=[...r.drivers.values()];
 for(const d of all){
  if(d.status!=='racing')continue;
  const p=room.players.get(d.id),name=p?.name||'玩家';
  if(!p?.connected&&now-(p?.lostAt||now)>30000){d.status='dnf';d.speed=0;log(r,name+'｜離線未完賽');continue;}
  const c=T.cars.find(v=>v.id===d.car)||T.cars[0];
  if(now-d.lastInput>550||!p?.connected){d.steer=0;d.gas=false;}
  const was=d.progress;
  const off=Math.abs(d.lane)>T.HALF-13,boost=d.boostUntil>now,slow=d.slowUntil>now;
  const slope=(T.elevation(d.progress+40)-T.elevation(d.progress-40))/80;
  const max=c.speed*(boost?1.36:1)*(slow?.54:1)*(off?.57:1);
  const accel=d.gas?c.accel*(boost?1.4:1)-slope*70:-270;
  d.speed=T.clamp(d.speed+accel*dt,0,Math.max(0,max+25));
  if(d.speed>max)d.speed-=Math.min(d.speed-max,(off?560:260)*dt);
  const curve=T.curvature(d.progress);
  const steerVelocity=d.steer*c.handling*(.30+.70*Math.min(1,d.speed/300));
  const drift=-T.clamp(curve*d.speed*d.speed*.10,-115,115);
  const target=steerVelocity+drift;
  d.latVel+=(target-d.latVel)*Math.min(1,dt*8);
  if(d.speed<8)d.latVel*=.65;
  d.lane=T.clamp(d.lane+d.latVel*dt,-T.HALF-27,T.HALF+27);
  d.progress+=d.speed*dt;
  if(d.progress>=T.len*LAPS){
   const crossTime=now-dt*1000+dt*1000*T.clamp((T.len*LAPS-was)/Math.max(.001,d.progress-was),0,1);
   d.progress=T.len*LAPS;d.speed=0;finishes.push({d,time:Math.max(0,Math.round(crossTime-r.startAt))});continue;
  }
  if(!d.item){
   const options=T.boxes.filter((b,i)=>r.boxes[i]<=now&&wrapDist(d.progress,b.s)<29&&Math.abs(d.lane-b.lane)<34);
   if(options.length){
    const b=options[0],keys=Object.keys(T.items);d.item=keys[crypto.randomInt(keys.length)];r.boxes[b.id]=now+5200;d.picked++;
   }
  }
  for(const trap of r.traps){
   if(trap.owner===d.id||trap.until<=now)continue;
   if(wrapDist(d.progress,trap.s)<24&&Math.abs(d.lane-trap.lane)<26){trap.until=0;hit(r,d,now,name);}
  }
 }
 // Light bumper interaction. The server remains authoritative over every car.
 for(let i=0;i<all.length;i++)for(let j=i+1;j<all.length;j++){
  const a=all[i],b=all[j];if(a.status!=='racing'||b.status!=='racing')continue;
  if(wrapDist(a.progress,b.progress)<27&&Math.abs(a.lane-b.lane)<29){
   const low=a.lane<=b.lane?a:b,high=low===a?b:a;
   low.lane=T.clamp(low.lane-12*dt,-T.HALF-27,T.HALF+27);high.lane=T.clamp(high.lane+12*dt,-T.HALF-27,T.HALF+27);
   const rear=a.progress<b.progress?a:b;rear.speed*=.987;
  }
 }
 for(const f of finishes.sort((a,b)=>a.time-b.time||a.d.id-b.d.id)){
  if(r.finished.length>=r.target)break;
  f.d.status='finished';f.d.finishMs=f.time;f.d.rank=r.finished.length+1;r.finished.push(f.d.id);
  log(r,(room.players.get(f.d.id)?.name||'玩家')+'｜第 '+r.finished.length+' 名完賽');
 }
 ranking(r);
 if(r.finished.length>=r.target||!all.some(d=>d.status==='racing')||now-r.startAt>=MAX_TIME)complete(room,now);
}
function snapshot(room,now){
 const r=room.race;if(!r)return null;
 return {practice:r.practice,target:r.target,laps:LAPS,remaining:room.phase==='race_countdown'?Math.max(0,r.countdownEnd-now):0,
  elapsed:r.startAt?Math.max(0,(r.endAt||now)-r.startAt):0,result:r.result,
  boxes:r.boxes.map(t=>t<=now?1:0),
  traps:r.traps.filter(o=>o.until>now).map(o=>[o.s,o.lane]),
  drivers:[...r.drivers.values()].map(d=>({id:d.id,name:room.players.get(d.id)?.name||'玩家',car:d.car,pilot:d.pilot,ready:d.ready,
   connected:!!room.players.get(d.id)?.connected,status:d.status,rank:d.rank,p:Math.round(d.progress*10)/10,lane:Math.round(d.lane*10)/10,
   speed:Math.round(d.speed),item:d.item,boost:d.boostUntil>now,shield:d.shieldUntil>now,slow:d.slowUntil>now,finishMs:d.finishMs})),
  events:r.events};
}
module.exports={isRace,create,choose,start,input,useItem,tick,snapshot};
