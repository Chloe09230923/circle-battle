'use strict';
const crypto = require('node:crypto');
const RULES = Object.freeze({
  world: 1000, cx: 500, cy: 500, initialRadius: 450, playerRadius: 11,
  shrinkEvery: 5000, shrinkDuration: 650, shrinkRatio: 0.82,
  speed: 132, dashSpeed: 665, dashDuration: 220, dashCooldown: 2000,
  disconnectGrace: 15000, maxPlayers: 60, defaultQualifiers: 10
});
const token = () => crypto.randomBytes(24).toString('hex');
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
function createRoom(code, now = Date.now()) {
  return { code, hostToken: token(), host: null, players: new Map(), nextId: 1,
    phase: 'lobby', qualifiers: RULES.defaultQualifiers, practice: false,
    radius: RULES.initialRadius, targetRadius: RULES.initialRadius, previousRadius: RULES.initialRadius,
    roundStart: 0, finishedAt: 0, countdownEnd: 0, lastShrink: 0, nextShrink: 0,
    result: [], events: [], seq: 0, circleFx: [], circleFxSeq: 0, contacts: new Set(), updatedAt: now };
}
function addPlayer(room, name, now = Date.now()) {
  if (room.phase !== 'lobby') throw Error('本回合已開始，請等待主控台開放下一場。');
  if (room.players.size >= RULES.maxPlayers) throw Error(`房間已滿（上限 ${RULES.maxPlayers} 人）。`);
  const id = room.nextId++;
  const p = { id, name, token: token(), socket: null, connected: false, lostAt: now,
    x: RULES.cx, y: RULES.cy, dx: 0, dy: 0, faceX: 0, faceY: -1,
    kx: 0, ky: 0, lastInput: 0, dashUntil: 0, readyAt: 0, dashHits: new Set(),
    status: 'lobby', rank: 0, lastBump: -1e9 };
  room.players.set(id, p);
  return p;
}
function attachPlayer(p, socket, now) {
  p.socket = socket; p.connected = true; p.lostAt = 0; p.lastInput = now; p.dx = p.dy = 0;
}
function disconnectPlayer(p, socket, now) {
  if (p.socket !== socket) return;
  p.socket = null; p.connected = false; p.lostAt = now; p.dx = p.dy = 0;
}
function alive(room) { return [...room.players.values()].filter(p => p.status === 'alive'); }
function log(room, message) {
  room.events.unshift({ id: ++room.seq, message }); room.events.length = Math.min(room.events.length, 8);
}
// Short numbered sound events: sent in snapshots, played once by each relevant telephone.
function effect(room, now, kind, players=null, strength=1) {
  room.circleFx.push({id:++room.circleFxSeq,at:now,kind,players,strength:Math.round(strength*100)/100});
  // Bound the payload even when all 60 players collide at once.
  if(room.circleFx.length>80)room.circleFx.splice(0,room.circleFx.length-80);
}
function resetRoom(room, now = Date.now()) {
  room.phase = 'lobby'; room.radius = room.targetRadius = room.previousRadius = RULES.initialRadius;
  room.roundStart = room.finishedAt = room.countdownEnd = room.lastShrink = room.nextShrink = 0;
  room.result = []; room.events = []; room.circleFx=[];room.contacts.clear();
  for (const [id,p] of room.players) {
    if (!p.connected) { room.players.delete(id); continue; }
    Object.assign(p, { x: RULES.cx, y: RULES.cy, rank: 0, status: 'lobby', dx: 0, dy: 0,
      kx: 0, ky: 0, dashUntil: 0, readyAt: 0, faceX:0, faceY:-1, lastInput:now });
    p.dashHits.clear();
  }
  room.updatedAt = now;
}
function startRound(room, now = Date.now(), practice = false) {
  if (room.phase !== 'lobby') throw Error('遊戲已開始。');
  const players = [...room.players.values()].filter(p => p.connected);
  const qualifiers = practice ? 1 : RULES.defaultQualifiers;
  if (players.length <= qualifiers) throw Error(practice ? '測試模式至少需要 2 位玩家。' : '正式模式至少需要 11 位玩家。');
  for (const [id,p] of room.players) if (!p.connected) room.players.delete(id);
  room.practice = practice; room.qualifiers = qualifiers;
  // Uniformly distributed sunflower pattern, randomly assigned to active players.
  for (let i = players.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1); [players[i],players[j]] = [players[j],players[i]];
  }
  const offset = Math.random() * Math.PI * 2;
  players.forEach((p,i) => {
    const angle = offset + i * Math.PI * (3-Math.sqrt(5));
    const distance = 65 + 325 * Math.sqrt((i+.5)/players.length);
    Object.assign(p, { x: RULES.cx+Math.cos(angle)*distance, y: RULES.cy+Math.sin(angle)*distance,
      dx:0,dy:0,kx:0,ky:0,faceX:Math.cos(angle+Math.PI),faceY:Math.sin(angle+Math.PI),
      lastInput:now,dashUntil:0,readyAt:0,status:'alive',rank:0,lastBump:-1e9 });
    p.dashHits.clear();
  });
  room.radius = room.targetRadius = room.previousRadius = RULES.initialRadius;
  room.phase = 'countdown'; room.countdownEnd = now + 3000; room.roundStart = room.finishedAt = 0;
  room.nextShrink = 0; room.lastShrink = 0; room.result = []; room.events = []; room.circleFx=[];room.contacts.clear();
  log(room, practice ? '測試模式準備開始' : '第一回合準備開始');
}
function input(room, p, x, y, now = Date.now()) {
  if (!p.connected || p.status !== 'alive' || room.phase !== 'playing') return;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  x = clamp(x,-1,1); y = clamp(y,-1,1);
  const length = Math.hypot(x,y);
  if (length > 1) { x/=length; y/=length; }
  p.dx=x; p.dy=y; p.lastInput=now;
  if (Math.hypot(x,y) > .08 && now >= p.dashUntil) {
    const l=Math.hypot(x,y); p.faceX=x/l; p.faceY=y/l;
  }
}
function dash(room,p,now=Date.now()) {
  if (room.phase !== 'playing' || !p.connected || p.status!=='alive' || now < p.readyAt) return false;
  p.dashUntil=now+RULES.dashDuration; p.readyAt=now+RULES.dashCooldown;
  p.dashHits.clear(); effect(room,now,'circleDash',[p.id]); return true;
}
function finish(room, players, now) {
  room.phase='finished'; room.finishedAt=now; room.result = players.map(p=>({id:p.id,name:p.name}));
  for(const p of players) { p.status='qualified'; p.dx=p.dy=p.kx=p.ky=0; }
  effect(room,now,'circleWin',players.map(p=>p.id));
  log(room, room.practice ? '測試結束' : '第一回合結束｜10 位玩家晉級');
}
function tick(room, now, dt) {
  if(room.circleFx.length)room.circleFx=room.circleFx.filter(e=>now-e.at<1100);
  if (room.phase==='lobby') {
    for(const [id,p] of room.players) if(!p.connected && now-p.lostAt > 20000) room.players.delete(id);
    return;
  }
  if(room.phase==='countdown') {
    if(now < room.countdownEnd) return;
    room.phase='playing'; room.roundStart=now; room.nextShrink=now+RULES.shrinkEvery;
    log(room,'開始！保持在安全圈內');effect(room,now,'circleStart');
  }
  if(room.phase!=='playing') return;
  if(now >= room.nextShrink) {
    room.previousRadius=room.radius; room.targetRadius=Math.max(0,room.targetRadius*RULES.shrinkRatio);
    room.lastShrink=now; room.nextShrink=now+RULES.shrinkEvery; log(room,'安全圈縮小');effect(room,now,'circleShrink');
  }
  if(room.lastShrink) {
    const t=clamp((now-room.lastShrink)/RULES.shrinkDuration,0,1);
    room.radius=room.previousRadius+(room.targetRadius-room.previousRadius)*t;
  }
  const players=alive(room);
  for (const p of players) {
    if (now-p.lastInput > 500 || !p.connected) p.dx=p.dy=0;
    const isDash=now<p.dashUntil;
    const vx=isDash?p.faceX*RULES.dashSpeed:p.dx*RULES.speed;
    const vy=isDash?p.faceY*RULES.dashSpeed:p.dy*RULES.speed;
    p.x+= (vx+p.kx)*dt; p.y+=(vy+p.ky)*dt;
    p.kx*=Math.exp(-5.5*dt); p.ky*=Math.exp(-5.5*dt);
  }
  const nextContacts=new Set();
  for(let i=0;i<players.length;i++) for(let j=i+1;j<players.length;j++) {
    const a=players[i],b=players[j];
    let dx=b.x-a.x,dy=b.y-a.y,dist=Math.hypot(dx,dy);
    if(dist>=2*RULES.playerRadius) continue;
    if(dist<.001){ dx=1;dy=0;dist=1; }
    const nx=dx/dist,ny=dy/dist,overlap=2*RULES.playerRadius-dist;
    a.x-=nx*overlap*.5;a.y-=ny*overlap*.5;b.x+=nx*overlap*.5;b.y+=ny*overlap*.5;
    const key=Math.min(a.id,b.id)+':'+Math.max(a.id,b.id);nextContacts.add(key);
    const aHit=now<a.dashUntil&&!a.dashHits.has(b.id),bHit=now<b.dashUntil&&!b.dashHits.has(a.id);
    if(aHit){a.dashHits.add(b.id);b.kx+=nx*520;b.ky+=ny*520;}
    if(bHit){b.dashHits.add(a.id);a.kx-=nx*520;a.ky-=ny*520;}
    if(aHit||bHit){
      effect(room,now,'circleImpact',[a.id,b.id],1);a.lastBump=b.lastBump=now;
    }else if(!room.contacts.has(key)&&now-a.lastBump>=170&&now-b.lastBump>=170){
      const rel=Math.hypot((a.dx-b.dx)*RULES.speed+a.kx-b.kx,(a.dy-b.dy)*RULES.speed+a.ky-b.ky);
      if(rel>45){effect(room,now,'circleImpact',[a.id,b.id],clamp(rel/300,.28,.72));a.lastBump=b.lastBump=now;}
    }
  }
  room.contacts=nextContacts;
  // Resolve simultaneous boundary/disconnect events deterministically. Never drop below the target.
  const candidates = players.map(p=>({p, penetration: Math.hypot(p.x-RULES.cx,p.y-RULES.cy)+RULES.playerRadius-room.radius,
    offline: !p.connected && now-p.lostAt>=RULES.disconnectGrace}))
    .filter(c=>c.penetration>=0 || c.offline)
    .sort((a,b)=>Number(b.offline)-Number(a.offline)||b.penetration-a.penetration||a.p.id-b.p.id);
  let count=players.length;
  for(const c of candidates) {
    if(count<=room.qualifiers) break;
    const p=c.p; p.status='out';p.rank=count--;p.dx=p.dy=p.kx=p.ky=0;p.dashUntil=0;
    effect(room,now,'circleOut',[p.id]);
    log(room,p.name+(c.offline?'｜離線淘汰':'｜觸圈淘汰'));
  }
  if(count<=room.qualifiers) finish(room,alive(room),now);
}
function snapshot(room,now=Date.now()) {
  return {t:'state',code:room.code,phase:room.phase,practice:room.practice,qualifiers:room.qualifiers,maxPlayers:RULES.maxPlayers,dashCooldown:RULES.dashCooldown,
    radius:Math.round(room.radius*10)/10, targetRadius:Math.round(room.targetRadius*10)/10,
    remaining:room.phase==='countdown'?Math.max(0,room.countdownEnd-now):room.phase==='playing'?Math.max(0,room.nextShrink-now):0,
    elapsed:room.roundStart?Math.max(0,(room.finishedAt||now)-room.roundStart):0,
    players:[...room.players.values()].map(p=>[p.id,p.name,Math.round(p.x),Math.round(p.y),p.status,p.connected?1:0,now<p.dashUntil?1:0,Math.max(0,p.readyAt-now),p.rank]),
    result:room.result,events:room.events,circleFxSeq:room.circleFxSeq,circleFx:room.circleFx};
}
module.exports={RULES,createRoom,addPlayer,attachPlayer,disconnectPlayer,startRound,resetRoom,input,dash,tick,snapshot,alive};
