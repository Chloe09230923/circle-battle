// Original closed-course geometry, shared by the Node server and the browser.
(function(root,factory){const track=factory();if(typeof module==='object'&&module.exports)module.exports=track;else root.RaceTrack=track;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const W=3500,H=2500,HALF=170,CAR_SCALE=.64,LANE_LIMIT=HALF-15;
  // Rounded periodic cubic B-spline: no tangent snaps at control points. The
  // revised control points keep the widened inner and outer lanes separated.
  const points=[[483,1589],[298,979],[571,474],[1048,411],[1360,535],[1702,445],[2133,437],[2420,680],[3016,452],[3260,827],[3168,1132],[2759,1231],[2435,1207],[2242,1483],[2496,1898],[2198,2214],[1627,2038],[1267,2076],[677,2006]].map(([x,y])=>[W/2+(x-W/2)*1.025,H/2+(y-H/2)*1.025]);
  const spline=(a,b,c,d,t)=>((1-t)**3*a+(3*t**3-6*t*t+4)*b+(-3*t**3+3*t*t+3*t+1)*c+t**3*d)/6;
  const derivative=(a,b,c,d,t)=>(-3*(1-t)**2*a+(9*t*t-12*t)*b+(-9*t*t+6*t+3)*c+3*t*t*d)/6;
  const nodes=[];let len=0;
  for(let i=0;i<points.length;i++)for(let j=0;j<48;j++){
    const p0=points[(i+points.length-1)%points.length],p1=points[i],p2=points[(i+1)%points.length],p3=points[(i+2)%points.length],t=j/48;
    const x=spline(p0[0],p1[0],p2[0],p3[0],t),y=spline(p0[1],p1[1],p2[1],p3[1],t);
    const dx=derivative(p0[0],p1[0],p2[0],p3[0],t),dy=derivative(p0[1],p1[1],p2[1],p3[1],t);
    if(nodes.length)len+=Math.hypot(x-nodes.at(-1).x,y-nodes.at(-1).y);
    nodes.push({x,y,s:len,angle:Math.atan2(dy,dx)});
  }
  len+=Math.hypot(nodes[0].x-nodes.at(-1).x,nodes[0].y-nodes.at(-1).y);
  const wrap=s=>((s%len)+len)%len,clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
  const angleDiff=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
  function at(s,lane=0){
    s=wrap(s);let lo=0,hi=nodes.length-1;while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(nodes[mid].s<=s)lo=mid;else hi=mid-1;}
    const a=nodes[lo],b=nodes[(lo+1)%nodes.length],bs=lo===nodes.length-1?len:b.s;
    const t=clamp((s-a.s)/(bs-a.s||1),0,1),angle=a.angle+angleDiff(b.angle,a.angle)*t;
    return {x:a.x+(b.x-a.x)*t-Math.sin(angle)*lane,y:a.y+(b.y-a.y)*t+Math.cos(angle)*lane,angle,s};
  }
  function elevation(s){const f=wrap(s)/len;
    if(f<.23)return 0;if(f<.29)return 48*smooth((f-.23)/.06);
    if(f<.36)return 48;if(f<.45)return 48-126*smooth((f-.36)/.09);
    if(f<.63)return -78;if(f<.72)return -78+78*smooth((f-.63)/.09);return 0;
  }
  function zone(s){const f=wrap(s)/len;
    return f<.23||f>=.72?'land':f<.36?'bridge':f<.45?'descent':f<.63?'ocean':'ascent';
  }
  const zoneNames={land:'星夜山道',bridge:'極光跨海橋',descent:'霓虹下潛入口',ocean:'深海霓虹隧道',ascent:'海底出口'};
  const boxes=[];
  for(let i=0;i<10;i++){const s=len*(.055+i*.092);for(let j=0;j<7;j++)boxes.push({id:i*7+j,s,lane:[-135,-90,-45,0,45,90,135][j]});}
  // Ten independent, mutually exclusive choices; the server reserves each choice on selection.
  function grid(i,total=10){const row=Math.floor(i/4),count=Math.min(4,total-row*4),lane=(i%4-(count-1)/2)*82;return {progress:-(row*52+35),lane};}
  function visualTarget(d,age,live=true,local=null){
    const dt=live&&d.status==='racing'?clamp(Number(age)||0,0,.12):0;
    const speed=Math.max(0,Number(d.speed)||0),velocity=Number(d.latVel)||0;
    const gas=local?.gas??d.gas,steer=local?.steer;
    const c=cars.find(v=>v.id===d.car)||cars[0];
    const accel=gas?c.accel*(d.boost?1.15:1):-270;
    const predictedSpeed=clamp(speed+accel*dt,0,c.speed*(d.boost?1.36:1)+25);
    let lateral=velocity;
    if(Number.isFinite(steer)){
      const aim=steer*c.handling*(.30+.70*Math.min(1,speed/300))-clamp(curvature(d.p)*speed*speed*.10,-110,110);
      lateral=velocity+(aim-velocity)*(1-Math.exp(-12*dt));
    }
    return {p:Math.min(len*3,d.p+dt*(speed+predictedSpeed)*.5),lane:clamp(d.lane+dt*(velocity+lateral)*.5,-LANE_LIMIT,LANE_LIMIT)};
  }
  const renderScale=(w,h,dpr,quality=1)=>Math.max(.55,Math.min(dpr||1,1.25,Math.sqrt(1000000/Math.max(1,w*h)))*clamp(quality,.55,1));
  const curvature=s=>angleDiff(at(s+65).angle,at(s-65).angle)/130;
  const cars=[
    {id:'bolt',name:'疾風 GT',trait:'極速型',speed:535,accel:340,handling:223,color:'#e99732',accent:'#fff0b7',shape:'gt'},
    {id:'reef',name:'深藍巡航',trait:'平衡型',speed:505,accel:395,handling:252,color:'#20a7bd',accent:'#c0f2ff',shape:'roadster'},
    {id:'comet',name:'流星 K1',trait:'加速型',speed:495,accel:460,handling:230,color:'#ad81eb',accent:'#f4dcff',shape:'formula'},
    {id:'manta',name:'飛魟 RS',trait:'操控型',speed:485,accel:415,handling:285,color:'#88b93c',accent:'#e7ffab',shape:'prototype'},
    {id:'ember',name:'赤焰 V8',trait:'極速型',speed:532,accel:355,handling:224,color:'#df4145',accent:'#ffdbbc',shape:'muscle'},
    {id:'glacier',name:'冰川 X',trait:'穩定型',speed:502,accel:385,handling:266,color:'#e4eef5',accent:'#5ab3ed',shape:'rally'},
    {id:'phantom',name:'暗影 Z',trait:'加速型',speed:498,accel:450,handling:235,color:'#44536d',accent:'#8ce9e0',shape:'wedge'},
    {id:'pulse',name:'電光 EV',trait:'平衡型',speed:510,accel:402,handling:245,color:'#e857a6',accent:'#fbcee8',shape:'electric'},
    {id:'dune',name:'沙暴 R',trait:'操控型',speed:488,accel:410,handling:280,color:'#c5a16b',accent:'#473c36',shape:'buggy'},
    {id:'cobalt',name:'鈷藍 R9',trait:'競速型',speed:522,accel:370,handling:240,color:'#3678d9',accent:'#d8f2ff',shape:'hyper'}
  ];
  const pilots=[
    {id:'nova',name:'星火',symbol:'✦',color:'#f19f45',suit:'#f5d6a0',skin:'#dca477',helmet:'classic'},
    {id:'kai',name:'海灣',symbol:'◆',color:'#25b0ca',suit:'#b5eaff',skin:'#b77b58',helmet:'diver'},
    {id:'luna',name:'月影',symbol:'☾',color:'#bda1f2',suit:'#d8cbf9',skin:'#e9bda3',helmet:'cat'},
    {id:'moss',name:'青葉',symbol:'✿',color:'#82b75b',suit:'#c6eaba',skin:'#c58b63',helmet:'leaf'},
    {id:'rio',name:'光翼',symbol:'▲',color:'#efd45e',suit:'#fff2b5',skin:'#e8b887',helmet:'wing'},
    {id:'zen',name:'極光',symbol:'◎',color:'#df79aa',suit:'#f4c8e6',skin:'#b9775c',helmet:'visor'},
    {id:'atlas',name:'巨岩',symbol:'⬢',color:'#9c8167',suit:'#ded1bb',skin:'#966443',helmet:'rugged'},
    {id:'echo',name:'幻音',symbol:'♫',color:'#729bea',suit:'#c9d9ff',skin:'#edc3a1',helmet:'headset'},
    {id:'ruby',name:'紅晶',symbol:'♦',color:'#dd4f65',suit:'#ffd1d8',skin:'#d5966e',helmet:'crest'},
    {id:'ion',name:'銀河',symbol:'✧',color:'#c9dce4',suit:'#e5faff',skin:'#c9dce4',helmet:'robot'}
  ];
  const items={
    turbo:{name:'氮氣加速',symbol:'⚡',color:'#ffe477',desc:'短時間提高速度'},
    shield:{name:'能量護盾',symbol:'◈',color:'#7ceedf',desc:'抵擋一次干擾'},
    wave:{name:'震盪波',symbol:'✺',color:'#d7a5ff',desc:'減速前方最近對手'},
    oil:{name:'滑油陷阱',symbol:'✹',color:'#ffa17a',desc:'在身後留下減速陷阱'}
  };
  return {W,H,HALF,CAR_SCALE,LANE_LIMIT,grid,len,nodes,at,wrap,clamp,angleDiff,elevation,zone,zoneNames,boxes,cars,pilots,items,visualTarget,renderScale,curvature};
});
