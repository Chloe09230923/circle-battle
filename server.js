'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');
const QRCode = require('qrcode');
const game = require('./game');
const rooms=new Map();
const PUBLIC=path.join(__dirname,'public');
const MIME={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml'};
const routeFiles={'/':'index.html','/host':'host.html','/play':'play.html','/styles.css':'styles.css','/shared.js':'shared.js','/host.js':'host.js','/play.js':'play.js','/favicon.svg':'favicon.svg'};
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','same-origin');
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);return res.end();}
  if(url.pathname==='/health'){res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:true}));}
  if(url.pathname==='/qr'){
    const code=(url.searchParams.get('room')||'').toUpperCase();
    if(!rooms.has(code)){res.writeHead(404);return res.end('Room not found');}
    // Use the browser's current origin via public request host and Render HTTPS proxy.
    const host=req.headers.host;
    if(!host||!/^([a-zA-Z0-9.-]+|\[[0-9a-fA-F:]+\])(:\d+)?$/.test(host)){res.writeHead(400);return res.end();}
    const protocol=req.headers['x-forwarded-proto']==='https'||process.env.RENDER==='true'?'https':'http';
    try{
      const svg=await QRCode.toString(protocol+'://'+host+'/play?room='+code,{type:'svg',margin:2,errorCorrectionLevel:'M',color:{dark:'#102331',light:'#ffffff'}});
      res.writeHead(200,{'Content-Type':'image/svg+xml','Cache-Control':'no-store'});return res.end(svg);
    }catch{res.writeHead(500);return res.end();}
  }
  const file=routeFiles[url.pathname];
  if(!file){res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});return res.end('找不到頁面');}
  fs.readFile(path.join(PUBLIC,file),(err,data)=>{
    if(err){res.writeHead(500);return res.end('Server error');}
    res.writeHead(200,{'Content-Type':MIME[path.extname(file)],'Cache-Control':'no-cache'});
    res.end(req.method==='HEAD'?undefined:data);
  });
});
const wss=new WebSocketServer({server,path:'/ws',maxPayload:2048,perMessageDeflate:false});
const send=(ws,data)=>{if(ws&&ws.readyState===WebSocket.OPEN&&ws.bufferedAmount<512*1024) ws.send(JSON.stringify(data));};
const err=(ws,message)=>send(ws,{t:'error',message});
const cleanName=(name)=>Array.from(String(name||'').trim().replace(/[\x00-\x1F\x7F\u202A-\u202E\u2066-\u2069]/g,'')).slice(0,12).join('');
function newCode(){let c;do{c=crypto.randomInt(100000,1000000).toString();}while(rooms.has(c));return c;}
function replaceSocket(old,ws){if(old&&old!==ws&&old.readyState===WebSocket.OPEN)old.close(4001,'Replaced');}
wss.on('connection',ws=>{
  ws.isAlive=true;ws.on('pong',()=>ws.isAlive=true);
  ws.on('error',()=>{});
  let room=null, role=null, player=null, windowStart=Date.now(), messages=0;
  const authTimeout=setTimeout(()=>{if(!role)ws.close(4000,'Authentication required');},15000);
  ws.on('message',raw=>{
    const now=Date.now();
    if(now-windowStart>=1000){windowStart=now;messages=0;}
    if(++messages>85){ws.close(1008,'Too many messages');return;}
    let m;try{m=JSON.parse(raw.toString());}catch{return;}
    if(!m||typeof m.t!=='string')return;
    try{
      if(!role){
        if(m.t==='create'){
          if(rooms.size>=20)throw Error('目前房間數已達上限，請稍後再試。');
          room=game.createRoom(newCode(),now); rooms.set(room.code,room);role='host';room.host=ws;
          send(ws,{t:'hostReady',code:room.code,token:room.hostToken});
        }else if(m.t==='hostResume'){
          const found=rooms.get(String(m.code||''));
          if(!found||found.hostToken!==m.token){send(ws,{t:'expired'});return;}
          room=found;role='host';replaceSocket(room.host,ws);room.host=ws;
          send(ws,{t:'hostReady',code:room.code,token:room.hostToken});
        }else if(m.t==='join'){
          const found=rooms.get(String(m.code||''));
          if(!found)throw Error('找不到房間，請確認六位數房號。');
          let p=null;
          if(typeof m.token==='string'&&m.token)p=[...found.players.values()].find(x=>x.token===m.token);
          if(!p){
            if(m.token){send(ws,{t:'resumeFailed',message:'原玩家紀錄已失效，請重新加入。'});return;}
            const name=cleanName(m.name);if(!name)throw Error('請輸入玩家暱稱。');
            if([...found.players.values()].some(x=>x.name.toLowerCase()===name.toLowerCase()))throw Error('暱稱已有人使用。');
            p=game.addPlayer(found,name,now);
          }
          room=found;player=p;role='player';replaceSocket(p.socket,ws);game.attachPlayer(p,ws,now);
          send(ws,{t:'playerReady',code:room.code,id:p.id,token:p.token,name:p.name});
        }else return;
        clearTimeout(authTimeout);room.updatedAt=now;send(ws,game.snapshot(room,now));return;
      }
      if((role==='host'&&room.host!==ws)||(role==='player'&&player.socket!==ws))return;
      room.updatedAt=now;
      if(role==='host'){
        if(m.t==='start')game.startRound(room,now,m.practice===true);
        else if(m.t==='reset')game.resetRoom(room,now);
        else if(m.t==='kick'&&room.phase==='lobby'){
          const p=room.players.get(Number(m.id));if(p){room.players.delete(p.id);send(p.socket,{t:'kicked'});p.socket?.close(4002,'Removed');}
        }
      }else{
        if(m.t==='input')game.input(room,player,m.x,m.y,now);
        else if(m.t==='dash')game.dash(room,player,now);
      }
    }catch(e){err(ws,e.message||'操作失敗');}
  });
  ws.on('close',()=>{
    clearTimeout(authTimeout);
    if(!room)return;
    if(role==='host'&&room.host===ws)room.host=null;
    if(role==='player')game.disconnectPlayer(player,ws,Date.now());
    room.updatedAt=Date.now();
  });
});
let prev=Date.now(),lastSnapshot=0;
setInterval(()=>{
  const now=Date.now(),dt=Math.min(.075,(now-prev)/1000);prev=now;
  const broadcast=now-lastSnapshot>=65;if(broadcast)lastSnapshot=now;
  for(const [code,room] of rooms){
    game.tick(room,now,dt);
    const online=!!room.host||[...room.players.values()].some(p=>p.connected);
    if(!online&&now-room.updatedAt>30*60*1000){rooms.delete(code);continue;}
    if(broadcast){
      const data=JSON.stringify(game.snapshot(room,now));
      const recipients=[room.host,...[...room.players.values()].map(p=>p.socket)];
      for(const ws of recipients)if(ws?.readyState===WebSocket.OPEN&&ws.bufferedAmount<512*1024)ws.send(data);
    }
  }
},1000/30);
setInterval(()=>{for(const ws of wss.clients){if(!ws.isAlive){ws.terminate();continue;}ws.isAlive=false;ws.ping();}},25000).unref();
const port=Number(process.env.PORT||3000);
server.listen(port,'0.0.0.0',()=>console.log('Circle Battle listening on '+port));
