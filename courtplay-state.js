const canvas=document.getElementById('court'),ctx=canvas.getContext('2d');
const phaseList=document.getElementById('phaseList'),captionEl=document.getElementById('caption'),secondsEl=document.getElementById('seconds'),playNameEl=document.getElementById('playName'),statusEl=document.getElementById('status');
const inspector=document.getElementById('inspector'),inspectorEmpty=document.getElementById('inspectorEmpty'),lineTypeEl=document.getElementById('lineType'),selectionSummary=document.getElementById('selectionSummary');
const playBtn=document.getElementById('playBtn'),pngBtn=document.getElementById('pngBtn'),videoBtn=document.getElementById('videoBtn'),saveBtn=document.getElementById('saveBtn');
const prevBtn=document.getElementById('prevBtn'),nextBtn=document.getElementById('nextBtn'),addBtn=document.getElementById('addBtn'),duplicateBtn=document.getElementById('duplicateBtn'),deleteBtn=document.getElementById('deleteBtn');
const selectBtn=document.getElementById('selectBtn'),deleteObjectBtn=document.getElementById('deleteObjectBtn'),giveBallBtn=document.getElementById('giveBallBtn');
const addPointBtn=document.getElementById('addPointBtn'),removePointBtn=document.getElementById('removePointBtn'),reverseLineBtn=document.getElementById('reverseLineBtn'),deleteLineBtn=document.getElementById('deleteLineBtn');
const W=1000,H=860,PLAYER_R=29;
const COURT_VIEW_SCALE=.90;
const COURT_OUTSIDE_PLAYER=14;
const COURT_VIEW_X=(W-W*COURT_VIEW_SCALE)/2;
const COURT_VIEW_Y=(H-H*COURT_VIEW_SCALE)/2;
function beginCourtViewport(c=ctx){
  c.fillStyle='#c99a5d';
  c.fillRect(0,0,W,H);
  c.save();
  c.translate(COURT_VIEW_X,COURT_VIEW_Y);
  c.scale(COURT_VIEW_SCALE,COURT_VIEW_SCALE);
}
function endCourtViewport(c=ctx){c.restore();}
function viewportToCourtPoint(x,y){
  return{x:(x-COURT_VIEW_X)/COURT_VIEW_SCALE,y:(y-COURT_VIEW_Y)/COURT_VIEW_SCALE};
}
let tool='select',current=0,selectedLine=-1,selectedPlayer=null,selectedHandoffBranch=null,drag=null,draft=null,playing=false,pendingToken=null,assignBall=false;

function starterPhase(){return{players:[
  {key:'o1',label:'1',team:'offense',x:500,y:755},{key:'o2',label:'2',team:'offense',x:220,y:620},{key:'o3',label:'3',team:'offense',x:780,y:620},{key:'o4',label:'4',team:'offense',x:325,y:330},{key:'o5',label:'5',team:'offense',x:675,y:330}
],ball:{x:534,y:755,owner:'o1'},lines:[],caption:'',seconds:2.4}}
let data={version:2,name:'Mi primera jugada',frames:[starterPhase()]};
const frame=()=>data.frames[current],copy=v=>JSON.parse(JSON.stringify(v)),clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
function setStatus(t){statusEl.textContent=t}

function migrate(raw){
  if(!raw||!Array.isArray(raw.frames))return null;
  raw.version=2;
  raw.frames.forEach(f=>{
    f.players=(f.players||[]).map((p,i)=>({key:p.key||`o${p.id||i+1}`,label:String(p.label||p.id||i+1),team:p.team||'offense',x:p.x,y:p.y}));
    f.lines=(f.lines||[]).map(l=>{
      if(Array.isArray(l.points)){if(typeof l.manualCurve!=='boolean')l.manualCurve=true;if(typeof l.targetKey==='undefined')l.targetKey=null;if(typeof l.sourceDetached!=='boolean')l.sourceDetached=false;return l;}
      const cx=Number.isFinite(l.cx)?l.cx:(l.x1+l.x2)/2,cy=Number.isFinite(l.cy)?l.cy:(l.y1+l.y2)/2;
      return{type:l.type==='move'?'move':l.type||'move',sourceKey:l.sourceKey||null,targetKey:l.targetKey||null,sourceDetached:false,manualCurve:true,points:[{x:l.x1,y:l.y1},{x:cx,y:cy},{x:l.x2,y:l.y2}]};
    });
    if(!f.ball)f.ball={x:535,y:755,owner:null};
  });
  return raw;
}
try{
  const saved=localStorage.getItem('courtplay_v2')||localStorage.getItem('courtplay_v1');
  if(saved){const parsed=migrate(JSON.parse(saved));if(parsed)data=parsed;}
}catch(e){}
playNameEl.value=data.name||'Mi primera jugada';

const GT_SIGNATURE_KEY='courtplay_signature_visible_v1';
let gtSignatureVisible=true;
try{gtSignatureVisible=localStorage.getItem(GT_SIGNATURE_KEY)!=='false';}catch(e){}
const gtSignatureToggle=document.getElementById('gtSignatureToggle');
function updateGtSignatureToggle(){
  if(!gtSignatureToggle)return;
  gtSignatureToggle.textContent=gtSignatureVisible?'Ocultar firma GT':'Mostrar firma GT';
  gtSignatureToggle.setAttribute('aria-pressed',String(gtSignatureVisible));
}
if(gtSignatureToggle){
  updateGtSignatureToggle();
  gtSignatureToggle.addEventListener('click',()=>{
    gtSignatureVisible=!gtSignatureVisible;
    try{localStorage.setItem(GT_SIGNATURE_KEY,String(gtSignatureVisible));}catch(e){}
    updateGtSignatureToggle();
    render();
  });
}
function drawGtSignature(c){
  if(!gtSignatureVisible)return;
  c.save();
  c.globalAlpha=.72;
  c.textAlign='right';c.textBaseline='alphabetic';
  c.fillStyle='#102b4b';c.font='900 36px system-ui, sans-serif';
  c.fillText('GT',938,760);
  c.strokeStyle='#dc711e';c.lineWidth=3;
  c.beginPath();c.moveTo(885,768);c.lineTo(938,768);c.stroke();
  c.font='600 11px system-ui, sans-serif';
  c.fillText('by Gerardo “Bampi” Torres',938,784);
  c.restore();
}

function drawCourt(c=ctx,width=W,height=H){
  const sx=width/W,sy=height/H;c.save();c.scale(sx,sy);
  c.fillStyle='#dfb36d';c.fillRect(0,0,W,H);
  for(let i=0;i<22;i++){c.fillStyle=i%2?'rgba(255,255,255,.04)':'rgba(92,55,20,.025)';c.fillRect(i*(W/22),0,W/22,H);}
  // Área de tiro libre extendida hacia el arco de tres; solo cambia el dibujo, no las coordenadas guardadas.
  const left=36,right=W-36,top=30,bottom=H-30,cx=500,hoopY=112,laneL=365,laneR=635,ftY=355,ftRadius=104,threeR=388,cornerL=128,cornerR=872;
  c.strokeStyle='rgba(255,255,255,.98)';c.lineWidth=5;c.lineCap='round';c.lineJoin='round';c.setLineDash([]);
  c.strokeRect(left,top,right-left,bottom-top);
  c.beginPath();c.moveTo(425,72);c.lineTo(575,72);c.stroke();
  c.beginPath();c.arc(cx,hoopY,15,0,Math.PI*2);c.stroke();
  c.strokeRect(laneL,top,laneR-laneL,ftY-top);
  c.beginPath();c.arc(cx,ftY,ftRadius,0,Math.PI);c.stroke();
  c.save();c.setLineDash([13,12]);c.beginPath();c.arc(cx,ftY,ftRadius,Math.PI,Math.PI*2);c.stroke();c.restore();
  c.beginPath();c.arc(cx,hoopY,62,0,Math.PI);c.stroke();
  const dx=cornerR-cx,dy=Math.sqrt(Math.max(0,threeR*threeR-dx*dx)),joinY=hoopY+dy;
  const aR=Math.atan2(joinY-hoopY,cornerR-cx),aL=Math.atan2(joinY-hoopY,cornerL-cx);
  c.beginPath();c.moveTo(cornerL,top);c.lineTo(cornerL,joinY);c.moveTo(cornerR,top);c.lineTo(cornerR,joinY);c.stroke();
  c.beginPath();c.arc(cx,hoopY,threeR,aR,aL);c.stroke();
  [190,245,300].forEach(y=>{c.beginPath();c.moveTo(laneL-17,y);c.lineTo(laneL,y);c.moveTo(laneR,y);c.lineTo(laneR+17,y);c.stroke();});
  drawGtSignature(c);
  c.restore();
}
function pathPoints(l){if(!Array.isArray(l.points)||l.points.length<2)l.points=[{x:300,y:300},{x:500,y:300}];return l.points}
function catmullPoint(points,t){
  const n=points.length;if(n===2)return{x:points[0].x+(points[1].x-points[0].x)*t,y:points[0].y+(points[1].y-points[0].y)*t};
  const scaled=t*(n-1),i=Math.min(n-2,Math.floor(scaled)),u=scaled-i;
  const p0=points[Math.max(0,i-1)],p1=points[i],p2=points[i+1],p3=points[Math.min(n-1,i+2)];
  const u2=u*u,u3=u2*u;
  return{x:.5*((2*p1.x)+(-p0.x+p2.x)*u+(2*p0.x-5*p1.x+4*p2.x-p3.x)*u2+(-p0.x+3*p1.x-3*p2.x+p3.x)*u3),y:.5*((2*p1.y)+(-p0.y+p2.y)*u+(2*p0.y-5*p1.y+4*p2.y-p3.y)*u2+(-p0.y+3*p1.y-3*p2.y+p3.y)*u3)};
}
function tangent(points,t){const a=catmullPoint(points,clamp(t-.01,0,1)),b=catmullPoint(points,clamp(t+.01,0,1));return{x:b.x-a.x,y:b.y-a.y}}
function cubicBezierPoint(points,t){
  if(!Array.isArray(points)||points.length!==4)return catmullPoint(points,t);
  const u=1-clamp(t,0,1),tt=clamp(t,0,1),u2=u*u,tt2=tt*tt;
  const p0=points[0],p1=points[1],p2=points[2],p3=points[3];
  return{
    x:u2*u*p0.x+3*u2*tt*p1.x+3*u*tt2*p2.x+tt2*tt*p3.x,
    y:u2*u*p0.y+3*u2*tt*p1.y+3*u*tt2*p2.y+tt2*tt*p3.y
  };
}
function cubicBezierTangent(points,t){
  if(!Array.isArray(points)||points.length!==4)return tangent(points,t);
  const tt=clamp(t,0,1),u=1-tt,p0=points[0],p1=points[1],p2=points[2],p3=points[3];
  return{
    x:3*u*u*(p1.x-p0.x)+6*u*tt*(p2.x-p1.x)+3*tt*tt*(p3.x-p2.x),
    y:3*u*u*(p1.y-p0.y)+6*u*tt*(p2.y-p1.y)+3*tt*tt*(p3.y-p2.y)
  };
}
function actionPathPoint(action,points,t){
  return action&&action.type==='dribble'&&Number(action.dribbleCurveVersion)>=2&&Array.isArray(points)&&points.length===4
    ?cubicBezierPoint(points,t)
    :catmullPoint(points,t);
}
function actionPathTangent(action,points,t){
  return action&&action.type==='dribble'&&Number(action.dribbleCurveVersion)>=2&&Array.isArray(points)&&points.length===4
    ?cubicBezierTangent(points,t)
    :tangent(points,t);
}
function actionPathLengthFor(action,points,steps=36){
  const pts=points||[],n=Math.max(8,steps);let total=0,prev=actionPathPoint(action,pts,0);
  for(let i=1;i<=n;i++){
    const cur=actionPathPoint(action,pts,i/n);
    total+=Math.hypot(cur.x-prev.x,cur.y-prev.y);
    prev=cur;
  }
  return total;
}
function drawDribbleV2(c,action,pts,progress=1){
  const tt=clamp(progress,0,1);
  if(tt<=0)return;
  const steps=Math.max(28,Math.ceil(72*tt));
  const wavelength=38,amp=7;
  let distance=0,prevCenter=actionPathPoint(action,pts,0);
  c.beginPath();
  for(let i=0;i<=steps;i++){
    const u=(i/steps)*tt;
    const center=actionPathPoint(action,pts,u);
    if(i>0)distance+=Math.hypot(center.x-prevCenter.x,center.y-prevCenter.y);
    const tan=actionPathTangent(action,pts,u),len=Math.hypot(tan.x,tan.y)||1;
    const nx=-tan.y/len,ny=tan.x/len;
    const off=Math.sin((distance/wavelength)*Math.PI*2)*amp;
    const x=center.x+nx*off,y=center.y+ny*off;
    if(i===0)c.moveTo(x,y);else c.lineTo(x,y);
    prevCenter=center;
  }
  c.stroke();
  if(tt>.08){
    const b=actionPathPoint(action,pts,tt),a=actionPathPoint(action,pts,Math.max(0,tt-.045));
    const ang=Math.atan2(b.y-a.y,b.x-a.x),size=17;
    c.beginPath();c.moveTo(b.x,b.y);
    c.lineTo(b.x-size*Math.cos(ang-.45),b.y-size*Math.sin(ang-.45));
    c.moveTo(b.x,b.y);
    c.lineTo(b.x-size*Math.cos(ang+.45),b.y-size*Math.sin(ang+.45));
    c.stroke();
  }
}
function strokeSmooth(c,pts){c.beginPath();const steps=Math.max(28,(pts.length-1)*22);for(let i=0;i<=steps;i++){const p=catmullPoint(pts,i/steps);if(i===0)c.moveTo(p.x,p.y);else c.lineTo(p.x,p.y)}c.stroke()}
function arrow(c,pts,size=18){const b=catmullPoint(pts,1),a=catmullPoint(pts,.965),ang=Math.atan2(b.y-a.y,b.x-a.x);c.beginPath();c.moveTo(b.x,b.y);c.lineTo(b.x-size*Math.cos(ang-.45),b.y-size*Math.sin(ang-.45));c.moveTo(b.x,b.y);c.lineTo(b.x-size*Math.cos(ang+.45),b.y-size*Math.sin(ang+.45));c.stroke()}
function dribbleWaveCount(pts){
  const list=Array.isArray(pts)?pts:[];
  if(list.length<2)return 7;
  const steps=Math.max(24,(list.length-1)*18);
  let length=0,prev=catmullPoint(list,0);
  for(let i=1;i<=steps;i++){
    const cur=catmullPoint(list,i/steps);
    length+=Math.hypot(cur.x-prev.x,cur.y-prev.y);
    prev=cur;
  }
  return clamp(Math.round(length/38),7,14);
}
function drawDribble(c,pts){const steps=Math.max(42,(pts.length-1)*30),amp=8,waves=dribbleWaveCount(pts);c.beginPath();for(let i=0;i<=steps;i++){const t=i/steps,p=catmullPoint(pts,t),tan=tangent(pts,t),len=Math.hypot(tan.x,tan.y)||1,nx=-tan.y/len,ny=tan.x/len,off=Math.sin(t*Math.PI*2*waves)*amp,x=p.x+nx*off,y=p.y+ny*off;if(i===0)c.moveTo(x,y);else c.lineTo(x,y)}c.stroke();arrow(c,pts,17)}
