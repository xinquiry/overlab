import { pics, paths, names, recipes, setup, controls, duration, goals, products } from './content.js';

const $=id=>document.getElementById(id);
const keys=new Set();

const img=(name,cls='')=>'<img draggable="false" alt="" class="'+cls+'" src="'+pics[name]+'">';
const icon=name=>'<svg aria-hidden="true" viewBox="0 0 24 24">'+paths[name]+'</svg>';
function resize(){document.documentElement.style.setProperty('--zoom',Math.min(innerWidth/1600,innerHeight/1030))}
resize();addEventListener('resize',resize);
$('logo').querySelector('h1').innerHTML=Array.from('胡闹实验室').map(t=>'<b data-t="'+t+'">'+t+'</b>').join('');
$('start').innerHTML=icon('play')+'开始实验';
$('help').innerHTML=icon('book')+'实验手册';
$('clickhint').innerHTML=icon('mouse')+'点击工位自动前往';
$('pause').innerHTML=icon('pause');
$('time').innerHTML=icon('clock')+'<span id="timer">03:00</span>';
$('points').innerHTML=img('star')+'<span id="score">0</span><div id="rank"><i></i><i></i><i></i></div>';
const spots={},equipment=['filter','mixer','stove'];
for(const [id,{hitbox:[x,y,w,h],docks,sign,tint='transparent'}] of Object.entries(setup)){
 let el=document.createElement('button');el.id=id;el.className='spot'+(sign?' tools':'');
 el.style.cssText='left:'+(x-w/2)+'px;top:'+y+'px;width:'+w+'px;height:'+h+'px;--dot:'+tint;
 el.innerHTML='<span class="pin">'+icon('pin')+'</span><span class="label">'+(sign?icon(sign):'')+names[id]+'</span>';
 el.title=names[id];el.onclick=()=>go(id);$('interactions').append(el);
 spots[id]={id,x,y,w,h,docks:docks.map(([x,y])=>({x,y})),el,label:el.lastElementChild,base:el.lastElementChild.innerHTML};
}
let muted=false,audio;
function soundToggle(){muted=!muted;setSound();if(!muted)tone('pop')}
function setSound(){$('sound').innerHTML=icon(muted?'mute':'sound');$('sound').title=muted?'开启音效':'关闭音效';$('sound').setAttribute('aria-pressed',String(!muted))}
function tone(which){
 if(muted)return;
 try{
 audio??=new (window.AudioContext||window.webkitAudioContext)();
 if(audio.state==='suspended')audio.resume();
 const song={pour:[285,388,326],boost:[659,988,1319],bell:[988,784,988,1319],stir:[554,659],stir2:[740,831],tap:[225],pop:[490,738],put:[462,349],ding:[784,1175],ok:[659,830,988,1319],bad:[240,166],dash:[300,419],tick:[883],end:[523,659,784,1047,784,1047],begin:[523,659,784],drop:[647]}[which];
 song.forEach((freq,i)=>{
 let t=audio.currentTime+i*(which==='end'?.16:.079),o=audio.createOscillator(),g=audio.createGain();
 o.type=which==='bad'?'triangle':'sine';o.frequency.setValueAtTime(freq,t);
 o.frequency.exponentialRampToValueAtTime(freq*(which==='pop'?1.28:1.005),t+.079);g.gain.setValueAtTime(.0001,t);g.gain.linearRampToValueAtTime(.096,t+.012);g.gain.exponentialRampToValueAtTime(.0001,t+.24);
 o.connect(g).connect(audio.destination);o.start(t);o.stop(t+.27);
 });
 }catch{}
}
$('sound').onclick=soundToggle;setSound();
let mode='home',modal='',orders=[],orderSeq=0,focusId=null,remaining=duration,sum=0,streak=0,bestRun=0,done=0,missed=0;
let cat,hand='',stash='',route=[],destination='',stations={},particles=[],message='',msgUntil=0,msgType='',guide='',nearest='',clock=0,elapsed=0;
let high=0;try{high=Number(localStorage.getItem('cloudcat-v1'))||0}catch{}
const goalText=goals.map((g,i)=>'一二三'[i]+'星 '+g+' 分').join(' · ');
// Optional hands-on work. Automatic processing continues while the player runs errands.
const finale={seconds:60,bonus:150,delivered:new Set(),active:false};
let holdingHeat=null,flights=[],confetti=[],boosts=0;
const anchors={mud:[451,165],purple:[800,165],lemon:[1150,165],filter:[253,359],mixer:[1344,372],stove:[800,396],tray:[1225,760],deliver:[800,742],bin:[375,746]};
function pressure(m){
 const phase=(m.time-m.left)%3.2;
 return 1-Math.abs(phase/1.6-1);
}
function inZone(id,value){return value>=controls[id].low&&value<=controls[id].high}
function available(id){return !modal&&mode==='run'&&!hand&&stations[id]?.left>0&&closeTo()===id}
function finishMachine(id,manual=false){
 const m=stations[id];m.left=0;m.ready=true;
 if(id==='stove')holdingHeat=null;
 const [x,y]=anchors[id];
 burst(x,y+32,manual?'#ffcf57':'#a9ec74',manual?22:12);
 tone(manual?'boost':'ding');
 m.flash=elapsed+.65;
 if(!manual&&!hand&&closeTo()===id) say(names[m.out]+'好了，点'+names[id]+'或按空格取走','good',1.35);
 if(manual){
  boosts++;cat.bump=.22;
  say(controls[id].verb+'成功！再点一下或按空格取走','good',1.3);
 }
}
function assist(id){
 const m=stations[id];
 if(id==='filter'){
  if(inZone(id,pressure(m)))finishMachine(id,true);
  else {say('等白色指针进入绿区再按','warn',.6);tone('tap')}
 }else if(id==='mixer'){
  m.taps++;
  if(m.taps>=controls.mixer.taps)finishMachine(id,true);
  else {tone(m.taps===1?'stir':'stir2');burst(1344,409,'#ffbff3',7)}
 }else say(controls.stove.hint,'',1.1)
}
function beginHeat(key){
 if(holdingHeat!==null||!available('stove'))return false;
 holdingHeat=key;cat.bump=.2;stations.stove.heat=0;msgUntil=0;tone('stir');return true
}
function releaseHeat(key){
 if(holdingHeat!==key)return;
 holdingHeat=null;
 const m=stations.stove;
 if(!available('stove'))return;
 if(inZone('stove',m.heat))finishMachine('stove',true);
 else {say(m.heat<controls.stove.low?'松得太早了，等进绿区再松手':'温度偏高，重新按住试试','warn',1);tone('tap')}
 m.heat=0
}
function wireControls(){
 for(const id of equipment){
  const el=spots[id].el;
  // An assisted press must not turn into a second pickup when the pointer is released.
  let caught=null;
  el.addEventListener('pointerdown',e=>{
   if(!e.isPrimary||e.button!==0)return;
   caught=null;
   if(!available(id))return;
   if(id==='stove'){
    if(!beginHeat(e.pointerId))return;
    el.setPointerCapture(e.pointerId);
   }else {cat.bump=.2;msgUntil=0;assist(id)}
   route=[];destination='';cat.dash=0;
   caught=e.pointerId;
  });
  el.addEventListener('pointerup',e=>releaseHeat(e.pointerId));
  el.addEventListener('pointercancel',e=>{
   if(holdingHeat===e.pointerId)holdingHeat=null;
   caught=null
  });
  el.onclick=e=>{
   if(caught!==null&&e.detail!==0){caught=null;return}
   caught=null;go(id)
  }
 }
}
function skillMarkup(id){
 const control=controls[id];
 if(id==='mixer')return '<b>搅拌</b><span class="taps"><i></i><i></i><i></i></span>';
 return '<b>'+control.verb+'</b><span class="dial"><i style="left:'+100*control.low+'%;width:'+100*(control.high-control.low)+'%"></i><u></u></span>';
}
function updateSkill(id,m,label){
 const t=Math.ceil(m.left)+'s';
 if(label.lastElementChild.textContent!==t)label.lastElementChild.textContent=t;
 if(id==='mixer'){
  if(label.dataset.step!==String(m.taps)){
   label.querySelectorAll('.taps i').forEach((el,i)=>el.classList.toggle('on',i<m.taps));
   label.dataset.step=String(m.taps)
  }
 }else{
  const value=id==='filter'?pressure(m):m.heat;
  label.querySelector('u').style.left=100*value+'%';
  label.classList.toggle('green',inZone(id,value));
 }
}
function startFinale(){
 finale.active=true;
 $('game').classList.add('sunset');$('challenge').hidden=false;drawChallenge();
 say('下课前各交一种样品，额外加 '+finale.bonus+' 分！','good',3);
 tone('bell')
}
function drawChallenge(){
 const n=finale.delivered.size;
 $('challenge').classList.toggle('won',n===products.length);
 $('challenge').innerHTML='<div><strong>'+(n===3?'全套完成！':'下课挑战　'+n+'/3')+'</strong><small>'+(n===3?'已奖励 ':'每种各交一单　+')+finale.bonus+' 分</small></div>'+
 products.map(p=>'<span class="'+(finale.delivered.has(p)?'checked':'')+'">'+img(p)+(finale.delivered.has(p)?icon('check'):'')+'</span>').join('')
}
function challengePoints(item){
 if(!finale.active||finale.delivered.has(item))return 0;
 finale.delivered.add(item);drawChallenge();
 if(finale.delivered.size!==products.length)return 0;
 celebrate();tone('bell');return finale.bonus
}
function celebrate(){
 for(let i=0;i<80;i++){
  const k=i%2?1:-1;
  confetti.push({x:800+705*k,y:854,vx:-k*(150+Math.random()*440),vy:-520-Math.random()*690,
    life:2.4,spin:Math.random()*12,c:['#ffbe4c','#fb8289','#81cabb','#fff1ac'][i%4]});
 }
}
function landingPoint(){
 const p=1/(1-cat.y*.0151),a=cat.face*Math.PI/4;
 const side=Math.sin(a),back=Math.cos(a)<-.2;
 const x=800+cat.x*100*p+(back&&Math.abs(side)<.1?55:57*side);
 const y=510+cat.y*81.92*p-(back?87:Math.abs(side)>.9?64:32);
 return [x,y+Math.sin(clock*(cat.walk?18:4))*2]
}
function transfer(item,id,picking=false){
 if(!item)return;
 const toHand=picking;
 const [x,y]=landingPoint();
 const [tx,ty]=anchors[id];
 const pouring=!picking&&equipment.includes(id)&&item!=='lemon';
 const flight={item,id,toHand,pouring,from:picking?[tx,ty]:[x,y],to:picking?[x,y]:[tx,ty],
   time:elapsed,duration:picking?.26:pouring?.46:.35};
 if(toHand)cat.showAt=elapsed+flight.duration;
 flights.push(flight);
 cat.reach=elapsed+.24;
 if(pouring)tone('pour');
}
function drawTransfers(dt){
 for(const f of flights){
  const t=limit((elapsed-f.time)/f.duration,0,1);
  const [sx,sy]=f.from,[ex,ey]=f.toHand?landingPoint():f.to;
  const dir=ex<sx?-1:1;
  const progress=f.pouring?Math.min(1,t/.61):t;
  let x=sx+(ex-sx)*progress,y=sy+(ey-sy)*progress-4*progress*(1-progress)*56;
  let angle=.35*dir*Math.sin(t*Math.PI),size=57;
  if(f.pouring){
   const amount=Math.min(1,t/.58);
   x-=dir*amount*32;y-=amount*52;angle=dir*amount*1.94;
   if(t>.53){
    ctx.save();ctx.lineWidth=6;ctx.lineCap='round';
    ctx.strokeStyle=({mud:'#ae6035',purple:'#a34de6',clear:'#48bdeb'})[f.item];
    ctx.beginPath();ctx.moveTo(x+dir*21,y+9);ctx.quadraticCurveTo(ex,y+11,ex,ey);ctx.stroke();ctx.restore()
   }
  }
  if(!f.toHand)size*=Math.min(1,(1-t)*5);
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.shadowBlur=6;ctx.shadowColor='#2b181959';ctx.shadowOffsetY=4;
  if(size>0)ctx.drawImage(cache[f.item],-size/2,-size/2,size,size);
  ctx.restore();
  if(t===1&&!f.toHand)burst(ex,ey,'#fbe8ac',6)
 }
 flights=flights.filter(f=>elapsed-f.time<f.duration);
 for(const p of confetti){
  p.life-=dt;p.x+=p.vx*dt;p.vy+=825*dt;p.y+=p.vy*dt;
  ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.life*p.spin);ctx.fillStyle=p.c;
  ctx.globalAlpha=Math.min(1,p.life*3);ctx.fillRect(-5,-6,10,13*Math.cos(p.life*10));ctx.restore()
 }
 confetti=confetti.filter(p=>p.life>0&&p.y<1000)
}

function newTicket(product,life){
 let r=recipes[product],el=document.createElement('button'),id=++orderSeq;
 el.className='ticket';el.setAttribute('aria-pressed','false');el.style.setProperty('--tint',r.color);
 el.setAttribute('aria-label','追踪'+names[product]+'，'+r.how);
 el.title=r.how+' · 点击追踪';
 el.innerHTML='<div class="head">'+img(product)+'<span>'+names[product]+'</span><strong>+'+r.value+'</strong></div><div class="chain">'+r.chain.map(x=>pics[x]?img(x):icon(x)).join('')+'</div><div class="bar"><i></i></div>';
 el.onclick=()=>{if(modal)return;if(mode==='home')start();focusId=focusId===id?null:id;msgUntil=0;tone('pop')};
 $('tickets').append(el);
 orders.push({id,product,life,left:life,el,bar:el.querySelector('i')});
}
function replaceOrder(o){
 o.el.remove();orders.splice(orders.indexOf(o),1);
 if(o.id===focusId)focusId=null;
 const missing=products.filter(p=>!orders.some(v=>v.product===p));
 let product=missing[0];
 if(!finale.active&&remaining<130&&remaining>75&&missing.length===1&&orderSeq%3===0)product=orders[orderSeq%2].product;
 newTicket(product,(remaining<60?19:remaining<120?29:46)+(product==='salt'?10:product==='rose'?5:0))
}
function reset(){
 $('game').classList.remove('playing','sunset');
 finale.delivered.clear();finale.active=false;$('challenge').hidden=true;
 boosts=0;holdingHeat=null;flights=[];confetti=[];
 sum=streak=bestRun=done=missed=orderSeq=elapsed=msgUntil=0;remaining=duration;focusId=null;
 cat={x:-2.92,y:0.52,face:0,walk:0,dash:0,cd:0,bump:0,showAt:0,reach:0,dx:0,dy:0};
 keys.clear();hand=stash=destination=nearest=guide='';route=[];particles=[];orders=[];
 stations={filter:{needs:['mud'],out:'clear',time:4.5},stove:{needs:['clear'],out:'salt',time:6},mixer:{needs:['lemon','purple'],out:'rose',time:4}};
 for(const m of Object.values(stations)){m.input=[];m.left=0;m.ready=false;m.heat=0;m.taps=0;m.flash=0}
 $('tickets').replaceChildren();newTicket('clear',55);newTicket('rose',71);newTicket('salt',86);
 carry('');$('tip').hidden=true;$('clickhint').hidden=false;$('start').hidden=false;
 $('points').title=goalText;$('pause').disabled=true;$('pause').style.opacity='.65';showStations();hud();drawCat();
}
let nextBeat=0,beat=0;
function music(){
 if(!audio||muted||audio.state!=='running')return;
 const when=audio.currentTime;if(when<nextBeat-.065)return;
 const start=Math.max(when,nextBeat),step=remaining<60?.206:.247;
 nextBeat=start+step;
 const roots=[48,53,50,55,48,45,50,55],root=roots[Math.floor(beat/8)%8];
 const notes=[76,79,0,81,79,0,76,74,72,0,69,72,0,76,0,0,74,77,0,81,0,77,74,0,71,74,79,0,0,0,0,0,79,0,76,74,72,0,76,0,69,72,76,0,0,72,69,0,74,77,81,0,79,77,0,0,74,0,71,74,0,79,0,0];
 function note(n,volume,release,wave){
  const o=audio.createOscillator(),g=audio.createGain();
  o.type=wave;o.frequency.value=440*Math.pow(2,(n-69)/12);
  g.gain.setValueAtTime(0,start);g.gain.linearRampToValueAtTime(volume,start+.012);
  g.gain.exponentialRampToValueAtTime(.0001,start+release);
  o.connect(g).connect(audio.destination);o.start(start);o.stop(start+release+.02)
 }
 if(beat%4===0)note(root+(beat%8===4?7:0),.042,.39,'triangle');
 if(beat%4===2)note(root+19,.016,.145,'triangle');
 if(notes[beat%64])note(notes[beat%64],.023,.33,'sine');
 beat++
}
function start(){
 if(mode!=='home')return;
 last=performance.now();beat=nextBeat=0;mode='run';$('game').classList.add('playing');$('start').hidden=true;$('tip').hidden=false;$('clickhint').hidden=true;
 $('pause').disabled=false;$('pause').style.opacity=1;tone('begin');advice()
}
function carry(item){
 if(!item){flights=flights.filter(f=>!f.toHand);cat.showAt=0}
 hand=item;$('holding').hidden=!item;
 $('holding').innerHTML=item?img(item):'';
}
function say(text,type='',time=1.7){message=text;msgUntil=elapsed+time;msgType=type}
function error(text){tone('bad');say(text,'warn')}
function interact(id){
 if(!id){say('走近工位按空格，或直接点击工位','warn');return}
 if(id==='stove')face(-cat.x,-.2-cat.y);
 else cat.face=setup[id].face;
 cat.bump=.24;msgUntil=0;
 const m=stations[id];
 if(m){
  if(m.ready){
   if(hand){error('先腾出手，可以把样品放到右下角暂存');return}
   transfer(m.out,id,true);carry(m.out);m.ready=false;m.input=[];m.taps=0;m.heat=0;m.flash=0;tone('pop');
  }else if(m.left>0){if(!hand)assist(id);else say('还需 '+Math.ceil(m.left)+' 秒，可以先准备别的实验');return}
  else if(!hand){error('这里需要'+m.needs.filter(k=>!m.input.includes(k)).map(k=>names[k]).join('和'));return}
  else if(!m.needs.includes(hand)||m.input.includes(hand)){error('这里需要'+m.needs.filter(k=>!m.input.includes(k)).map(k=>names[k]).join('或'));return}
  else{
   transfer(hand,id);m.input.push(hand);carry('');tone('put');
   if(m.input.length===m.needs.length){m.left=m.time;m.taps=0;m.heat=0}
   else say('再加入'+names[m.needs.find(k=>!m.input.includes(k))],'good',1.1);
  }
 }else if(id==='bin'){
  if(!hand){say('把拿错的物品带到这里回收');return}
  transfer(hand,id);carry('');tone('put')
 }else if(id==='tray'){
  if(!stash&&!hand){say('这里可以暂存一件物品');return}
  const tmp=hand;transfer(hand,id);carry(stash);transfer(stash,id,true);stash=tmp;tone('put')
 }else if(id==='deliver'){
  const matching=orders.filter(o=>o.product===hand);
  const order=matching.find(o=>o.id===focusId) || matching.sort((a,b)=>a.left-b.left)[0];
  if(!order){error(!hand?'带上做好的实验样品再提交':hand==='clear'?'可把澄清盐水送到蒸发台':products.includes(hand)?'目前没有这项订单，可以暂存样品':'这里收成品，先按订单加工原料');return}
  streak++;bestRun=Math.max(streak,bestRun);done++;
  const extra=challengePoints(hand);
  const bonus=Math.min(5,streak-1)*10,score=recipes[hand].value+bonus+extra,old=sum;sum+=score;
  transfer(hand,id);
  const milestone=goals.findIndex(g=>old<g&&sum>=g);
  const text=names[hand]+'  +'+score+(milestone>=0?'　达成 '+(milestone+1)+' 星！':bonus?'　连单奖励 +'+bonus:'');
  say(extra?'全套完成！本单 +'+score+'（含挑战奖励 '+extra+' 分）':text,'good',extra?3:1.8);
  burst(800,746,'#ffcb26',19);floatText(907,712,'+'+score);
  carry('');replaceOrder(order);tone('ok')
 }else{
  if(hand){error('手里已有'+names[hand]+'，右下可暂存，左下可回收');return}
  transfer(id,id,true);carry(id);tone('pop')
 }
}
function nextFor(p){
 const m=stations.mixer,f=stations.filter,h=stations.stove;
 if(hand==='mud')return 'filter';
 if(hand==='lemon'||hand==='purple')return 'mixer';
 if(hand==='clear'){
  if(p==='salt'&&!h.ready&&!h.left)return 'stove';
  return orders.some(o=>o.product==='clear')?'deliver':'stove'
 }
 if(hand)return orders.some(o=>o.product===hand)?'deliver':!stash?'tray':'bin';
 if(stash===p)return 'tray';
 if(p==='rose')return m.ready||m.left?'mixer':m.input.length?(m.input.includes('purple')?'lemon':'purple'):'purple';
 if(p==='salt'&&(h.left||h.ready))return 'stove';
 if(stash==='clear')return 'tray';
 return f.ready||f.left?'filter':'mud'
}
function advice(){
 let active=orders.find(o=>o.id===focusId)||orders[0];
 if(!hand&&!focusId){
  const ready=orders.find(o=>o.product===stash||equipment.some(id=>stations[id].ready&&stations[id].out===o.product));
  if(ready)active=ready;
  else if(stations.mixer.input.length===1)active=orders.find(o=>o.product==='rose')||active
 }
 let id=nextFor(active.product),m=stations[id];
 let text;
 if(hand&&m&&(m.ready||m.left||m.input.includes(hand))){id=!stash?'tray':'bin';m=null}
 if(id==='tray')text=hand?'先把'+names[hand]+'暂存到右下角':'去暂存台取走'+names[stash];
 else if(id==='bin')text='暂存台已满，可回收手中物品';
 else if(id==='deliver')text='把'+(hand==='rose'?'粉色样品':names[hand])+'送到下方绿色传送带';
 else if(m?.ready)text='去'+names[id]+'取走'+(m.out==='rose'?'粉色样品':names[m.out]);
 else if(m?.left)text=names[id]+'还需 '+Math.ceil(m.left)+' 秒，也可先做别单';
 else if(m)text='把'+names[hand]+'送到'+names[id];
 else text=(done===0&&!elapsed?'点击或走到原料台，':'去后排')+'拿'+names[id];
 const local=closeTo();
 if(available(local)){
  const activeMachine=stations[local];
  const readyToRelease=local==='stove'&&holdingHeat!==null;
  if(readyToRelease)text=inZone(local,activeMachine.heat)?'现在松开！':activeMachine.heat>controls.stove.high?'过热了，松开再试':'继续按住，进绿区松开';
  else if(local==='mixer')text='再点混合器或按空格 '+(3-activeMachine.taps)+' 次，加速搅拌';
  else text=controls[local].hint;
  id=local;
 }
 guide=id;
 const tip=$('tip'),flag=msgUntil>elapsed;
 const tipKey=flag?message:hand+id+text;
 if(tip.dataset.info!==tipKey){tip.innerHTML=flag?message:(hand||pics[id]?img(hand||id):'')+text;tip.dataset.info=tipKey}
 tip.className=flag?msgType:'';
}
function hud(){
 const n=Math.ceil(remaining);
 const timeText=String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
 if($('timer').textContent!==timeText)$('timer').textContent=timeText;
 $('time').classList.toggle('red',n<=20);
 if($('score').textContent!==String(sum))$('score').textContent=sum;
 for(let j=0;j<3;j++)$('rank').children[j].classList.toggle('earned',sum>=goals[j]);
 $('keys').classList.toggle('burst',cat.cd>0);$('combo').hidden=streak<2;
 if(streak>=2&&$('combo').textContent!==streak+' 连单！')$('combo').textContent=streak+' 连单！';
 for(const o of orders){
  const f=Math.max(o.left/o.life,0);
  o.bar.style.transform='scaleX('+f+')';o.bar.style.background=f<.22?'#ff5744':f<.48?'#ffb425':'';
  if(o.el.classList.toggle('picked',o.id===focusId)!==(o.el.getAttribute('aria-pressed')==='true')){
   o.el.setAttribute('aria-pressed',String(o.id===focusId));
  }
  o.el.classList.toggle('late',f<.16)
 }
}
function showStations(){
 for(const a of Object.values(spots)){
  const id=a.id,m=stations[id],label=a.label;
  a.el.classList.toggle('near',mode==='run'&&nearest===id);
  a.el.classList.toggle('guide',mode==='run'&&id===guide);
  const skill=!!m?.left&&!hand&&nearest===id;
  a.el.classList.toggle('skill',skill);
  a.el.classList.toggle('flash',!!m&&m.flash>elapsed);
  a.el.classList.toggle('busy',!!m?.left);a.el.classList.toggle('partial',id==='mixer'&&m.input.length===1);
  const nearX=Math.abs(800+cat.x*100-a.x);
  a.el.classList.toggle('away',mode==='run'&&((a.y<120&&nearX<130&&cat.y<-1.1)||(id==='stove'&&nearX<146&&cat.y>1))); 
  a.el.classList.toggle('ready',!!m?.ready||id==='tray'&&!!stash);
  let flag=skill?'skill':m?.left?'busy':m?.ready?'ready':m?.input[0]||(id==='tray'?stash:'');
  if(flag!==a.last){
   a.last=flag;
   a.el.setAttribute('aria-label',names[id]+(m?.ready?'，取走'+names[m.out]:m?.left?'，进行中':id==='tray'&&stash?'，'+names[stash]:''));
   if(skill){label.innerHTML=skillMarkup(id)+'<small></small>';label.dataset.step='';a.el.setAttribute('aria-label',names[id]+'，'+controls[id].hint)}
   else if(m?.left)label.innerHTML='<span class="meter"><i></i></span><span></span>';
   else if(m?.ready)label.innerHTML=img(m.out,'mini')+'完成 · 取走';
   else if(id==='mixer'&&flag)label.innerHTML=img(flag,'mini')+'＋'+names[m.needs.find(k=>k!==flag)];
   else if(id==='tray'&&stash)label.innerHTML=img(stash,'mini')+'暂存';
   else label.innerHTML=a.base
  }
  if(!skill)label.classList.remove('green');
  if(skill)updateSkill(id,m,label);
  else if(m?.left){label.querySelector('i').style.width=(1-m.left/m.time)*100+'%';const txt=Math.ceil(m.left)+'s';if(label.lastElementChild.textContent!==txt)label.lastElementChild.textContent=txt}
 }
}
// Movement in floor coordinates. Find the shortest visible route past the central bench.
const limit=(n,l,h)=>Math.max(l,Math.min(h,n)),dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const X=1.88,Y1=-1.32,Y2=1.09;
const blocked=(x,y)=>Math.abs(x)<X&&y>Y1&&y<Y2;
function bounded(x,y){
 x=limit(x,-3.8,3.8);y=limit(y,-2.49,2.41);
 if(blocked(x,y)){
 const d=Math.min(X-Math.abs(x),y-Y1,Y2-y);
 if(d===X-Math.abs(x))x=Math.sign(x||1)*X;else y=d===y-Y1?Y1:Y2
 }return {x,y}
}
function visible(a,b){
 let lo=0,hi=1;
 for(let [p,v,min,max] of [[a.x,b.x-a.x,-X,X],[a.y,b.y-a.y,Y1,Y2]]){
  if(Math.abs(v)<1e-8){if(p<=min||p>=max)return true;continue}
  const t=(min-p)/v,u=(max-p)/v;
  lo=Math.max(lo,Math.min(t,u));hi=Math.min(hi,Math.max(t,u))
 }
 return hi-lo<.00001
}
function findPath(to){
 const points=[{x:cat.x,y:cat.y},to,...[-1,1].flatMap(s=>[Y1-.04,Y2+.04].map(y=>({x:s*(X+.04),y})))];
 const best=points.map(()=>Infinity),prev=[],used=new Set();best[0]=0;
 for(let i=0;i<points.length;i++){
  let k=-1;points.forEach((p,j)=>{if(!used.has(j)&&(k<0||best[j]<best[k]))k=j});
  if(k===1)break;used.add(k);
  points.forEach((p,j)=>{
   let len=best[k]+dist(points[k],p);
   if(len<best[j]&&visible(points[k],p)){best[j]=len;prev[j]=k}
  })
 }
 let path=[];for(let k=1;k>0;k=prev[k])path.unshift(points[k]);return path
}
function docks(id){return spots[id].docks}
function go(id){
 if(modal)return;
 if(mode==='home')start();if(mode!=='run')return;
 keys.clear();cat.dash=0;
 if(closeTo()===id){route=[];destination='';interact(id);return}
 const choices=docks(id).map(pos=>findPath(pos));
 const len=p=>p.reduce((n,v,i)=>n+dist(v,i?p[i-1]:cat),0);
 route=choices.sort((a,b)=>len(a)-len(b))[0];destination=id;
}
function point(e){
 const r=$('floor').getBoundingClientRect();return {x:(e.clientX-r.left)/r.width*1600,y:(e.clientY-r.top)/r.height*1000}
}
$('floor').addEventListener('click',e=>{
 if(modal||e.target.closest('button')||mode!=='run')return;
 const p=point(e);destination='';const y=(p.y-510)/(81.92+.0151*(p.y-510));route=findPath(bounded((p.x-800)*(1-.0151*y)/100,y));
});
function closeTo(){
 let best=1.38,id='';
 for(const a of Object.values(spots)){
  let d=Math.min(...docks(a.id).map(q=>dist(q,cat)));
  if(a.id==='stove'){
   if(Math.abs(cat.x)<1.74&&cat.y>=Y2)d=Math.abs(cat.y-Y2)+Math.abs(cat.x)*.18;
   // The rear stove dock competes with the juice counter by distance, like other stations.
  }
  if(d<best){best=d;id=a.id}
 }return id
}
function face(dx,dy){if(dx||dy)cat.face=(Math.round(Math.atan2(dx,dy)*4/Math.PI)+8)%8}
function direction(){
 const dx=+(keys.has('KeyD')||keys.has('ArrowRight'))-+(keys.has('KeyA')||keys.has('ArrowLeft')),
 dy=+(keys.has('KeyS')||keys.has('ArrowDown'))-+(keys.has('KeyW')||keys.has('ArrowUp'));
 let d=Math.hypot(dx,dy)||1;return [dx/d,dy/d]
}
function dash(){
 if(cat.cd>0)return;
 let [x,y]=direction();if(!x&&!y){x=Math.sin(cat.face*Math.PI/4);y=Math.cos(cat.face*Math.PI/4)}
 cat.dx=x;cat.dy=y;cat.dash=.155;cat.cd=1.12;route=[];tone('dash');
}
function move(dt){
 let [x,y]=direction(),speed=4.52;
 cat.bump=Math.max(0,cat.bump-dt);cat.cd=Math.max(0,cat.cd-dt);
 if(cat.dash>0){x=cat.dx;y=cat.dy;speed=11.8;cat.dash-=dt}
 const prev={x:cat.x,y:cat.y};
 if(route.length){
  let q=route[0],d=dist(cat,q);x=q.x-cat.x;y=q.y-cat.y;
  face(x,y);
  if(d<=speed*dt+.001){
   Object.assign(cat,route.shift());
   if(!route.length&&destination){
    const id=destination;destination='';

    interact(id)
   }
  }else {cat.x+=x/d*speed*dt;cat.y+=y/d*speed*dt}
 }else if(x||y){
  face(x,y);x=limit(cat.x+x*speed*dt,-3.8,3.8);y=limit(cat.y+y*speed*dt,-2.49,2.41);
  if(!blocked(x,cat.y))cat.x=x;if(!blocked(cat.x,y))cat.y=y;
 }
 cat.walk=dist(prev,cat)>.0001?(cat.walk+dt*(speed>6?23:13))%4:0;
 if(cat.dash>0&&cat.walk)burst(800+cat.x*100,510+cat.y*82,'#ffffff',1);
 nearest=closeTo()
}
function drawCat(){
 const perspective=1/(1-cat.y*.0151);
 let x=800+cat.x*100*perspective,y=510+cat.y*81.92*perspective;
 const f=cat.walk?1+Math.floor(cat.walk):0,b=cat.bump>0?Math.sin(Math.PI*cat.bump/.24)*13:0;
 const h=$('hero'),idle=cat.walk?0:Math.sin(clock*3)*.014;
 const reaching=elapsed<cat.reach;
 const pose=reaching?(cat.reach-elapsed>.11?5:6):f;
 h.classList.toggle('lifting',!!hand||reaching);
 h.style.backgroundPosition=(-184*pose)+'px '+(-184*cat.face)+'px';
 h.style.transform='translate('+(x-92)+'px,'+(y-155-b)+'px) scale('+1.12*perspective+','+1.12*perspective*(1+idle)+')';
 $('shadow').style.transform='translate('+(x-51)+'px,'+(y-22)+'px)';
 const [hx,hy]=landingPoint();
 $('holding').style.visibility=elapsed<cat.showAt?'hidden':'visible';
 $('holding').style.transform='translate('+(hx-28.5)+'px,'+(hy-28.5-b)+'px) rotate('+(cat.walk?4*Math.sin(clock*15):0)+'deg)';
 $('island').hidden=cat.y>Y1+.1;
 $('target').hidden=!route.length;
 if(route.length){let q=route.at(-1);$('target').style.transform='translate('+(769+q.x*100/(1-.0151*q.y))+'px,'+(493+q.y*81.92/(1-.0151*q.y))+'px)'}
}
const ctx=$('fx').getContext('2d');
function burst(x,y,c,n){
 for(let i=0;i<n;i++)particles.push({x,y,c,vx:Math.random()*300-150,vy:Math.random()*-215-38,life:.55+Math.random()*.31,r:Math.random()*6+3});
}
function floatText(x,y,text){particles.push({x,y,text,vx:0,vy:-115,life:1.16})}
function glint(x,y,r,c){
 ctx.fillStyle=c;ctx.beginPath();
 for(let i=0;i<8;i++){
  const a=i*Math.PI/4,d=i%2?r*.24:r;
  ctx.lineTo(x+Math.cos(a)*d*.83,y+Math.sin(a)*d)
 }ctx.closePath();ctx.fill()
}
// Each instrument has its own visual reaction. Keep glass highlights visible over the liquid.
function ellipse(x,y,rx,ry,color){
 ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,2*Math.PI);ctx.fillStyle=color;ctx.fill()
}
function processArt(){
 const f=stations.filter,m=stations.mixer,s=stations.stove;
 if(f.left||f.ready){
  const p=1-f.left/f.time;
  ellipse(250,359,40-19*p,28-15*p,'#a76535');
  for(let i=0;i<14;i++){let a=i*2.4,r=Math.sqrt(i)*4.7;
   ellipse(250+Math.cos(a)*r,359+Math.sin(a)*r*.59,3,2.5,i%3?'#764329':'#e9b370')}
  if(f.left){let a=(clock*2)%1;ellipse(256+a*8,395+a*47,5,7,'#48ceee')}
 }
 if(m.input.length||m.ready){
  const p=m.ready?1:m.left?1-m.left/m.time:0;
  const hue=m.input.length===1&&m.input[0]==='lemon'?48:266+70*Math.min(1,p*1.35);
  ctx.save();ctx.globalAlpha=.84;
  ctx.beginPath();ctx.moveTo(1297,401);ctx.quadraticCurveTo(1343,438,1389,401);ctx.lineTo(1387,426);ctx.bezierCurveTo(1381,463,1306,463,1299,428);ctx.closePath();ctx.clip();
  ctx.fillStyle='hsl('+hue+',72%,56%)';ctx.fillRect(1293,399,99,63);
  if(m.left>0&&m.taps>0){
   ctx.strokeStyle='#fff9';ctx.lineWidth=3;ctx.beginPath();
   ctx.ellipse(1344,434,41,11,0,clock*12,clock*12+4);ctx.stroke()
  }
  for(let i=0;i<13;i++){
   let v=(clock*(m.left ? .72 : .19)+i*.557)%1;
   ellipse(1344+39*Math.cos(i*7.2+v*3),459-v*43,1.8+i%3,1.4+i%3,'#fff9f6c0')
  }ctx.restore()
 }
 if(s.left||s.ready){
  let p=1-s.left/s.time;
  if(holdingHeat!==null){
   const amount=s.heat;
   ellipse(800,398,59,48,'rgba(255,108,15,'+amount*.8+')')
  }
  ellipse(800,397,47,37,'rgba(239,249,255,'+(p*.94)+')');
  if(s.left){
   ctx.save();ctx.translate(800,397);ctx.scale(1,.82);ctx.rotate(clock*3);ctx.lineWidth=3;ctx.strokeStyle='#fff9';ctx.beginPath();ctx.arc(0,0,29,0,2.4);ctx.stroke();ctx.restore()
  }
  for(let i=0;i<6;i++){
   let a=i*2.4,r=Math.sqrt(i)*14,t=limit((p-.18-.091*i)*4.2,0,1);
   let x=800+r*Math.cos(a),y=397+r*.65*Math.sin(a);
   if(t>.005){let w=(i===0?54:29)*t;ctx.drawImage(cache.salt,x-w*.5,y-w*.67,w,w)}
  }
 }
}
function fx(dt){
 ctx.clearRect(0,0,1600,1000);processArt();
 for(const id of equipment){
  const m=stations[id], [x,y]=({filter:[263,431],stove:[800,388],mixer:[1343,425]})[id];
  if(m.left>0){
   if(id!=='filter')for(let i=0;i<10;i++){
    let p=(clock*.93+i/10)%1,u=x+Math.sin(i*71+p*3)*34,v=y-103*p;
    ctx.globalAlpha=.65*(1-p);ellipse(u,v,3+p*(id==='stove'?14:7),4+p*(id==='stove'?15:7),id==='mixer'?'#ffa8c3':'#fff')
   }ctx.globalAlpha=1
  }else if(m.ready)for(let i=0;i<4;i++)glint(x+Math.cos(clock*1.8+i*1.57)*61,y+Math.sin(clock*1.8+i*1.57)*43,10+Math.sin(i+clock*4)*5,'#fff6a7')
 }
 if(stash&&!flights.some(f=>f.id==='tray'&&!f.toHand))ctx.drawImage(cache[stash],1186,702,78,78);
 if(hand && guide==='deliver'){
  ctx.strokeStyle='#abff76';ctx.lineWidth=8;ctx.lineJoin='round';
  for(let j=0;j<2;j++){
   let y=719+(clock*66+j*45)%90;ctx.globalAlpha=Math.sin((y-719)/90*Math.PI);
   ctx.beginPath();ctx.moveTo(766,y);ctx.lineTo(800,y+18);ctx.lineTo(834,y);ctx.stroke()
  }ctx.globalAlpha=1
 }
 drawTransfers(dt);
 for(let p of particles){
  p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;if(!p.text)p.vy+=dt*490;
  ctx.globalAlpha=limit(p.life*3,0,1);
  if(p.text){ctx.font='1000 60px Arial';ctx.textAlign='center';ctx.lineWidth=10;ctx.strokeStyle='#143754';ctx.fillStyle='#ffdc32';ctx.strokeText(p.text,p.x,p.y);ctx.fillText(p.text,p.x,p.y)}
  else glint(p.x,p.y,p.r,p.c)
 }
 ctx.globalAlpha=1;particles=particles.filter(p=>p.life>0)
}
const cache={};for(const [key,url] of Object.entries(pics)){cache[key]=new Image();cache[key].src=url}
function showPanel(type){
 if(type==='pause'&&mode!=='run')return;
 modal=type;keys.clear();holdingHeat=null;
 $('panel').classList.toggle('manual',type==='help');$('shade').hidden=false;
 const info='<p>'+goalText+'</p>';
 const closeButton='<button class="round close" aria-label="关闭" id="close">'+icon('close')+'</button>';
 let html='';
 if(type==='help'){
 html=closeButton+'<h2>实验手册</h2><p>3 分钟内按订单制作样品，送到下方的绿色传送带。<br>点击工位自动互动。点击订单追踪，同类样品优先交给选中的订单。</p>'+
 products.map(p=>{let r=recipes[p];return '<div class="entry" style="background:'+r.color+'">'+img(p)+'<div><h3>'+names[p]+'</h3><p>'+r.how+'</p><small>'+r.why+'</small></div><b>+'+r.value+'</b></div>'}).join('')+
 '<p class="lesson">投料后可离开备料，也可留在机器旁用鼠标或空格加速。<br>过滤架看准绿区点一下，混合器连点三下，蒸发台按住到绿区松开。<br>最后一分钟各交一种样品，额外奖励 '+finale.bonus+' 分。</p><p>右下角暂存或交换，左下角回收。订单超时会中断连单。</p>'+info+'<button class="primary" id="return">'+icon('check')+'明白了</button>'
 }else if(type==='pause'){
 html=closeButton+'<h2>实验暂停</h2><h3>午后实验课　'+sum+' 分</h3>'+info+'<p>WASD 或方向键移动　空格互动<br>Shift 冲刺　Esc 暂停或继续</p><button class="primary" id="return">'+icon('play')+'继续实验</button><button class="secondary" id="replay">'+icon('redo')+'重新开始</button>'
 }else{
 const stars=goals.filter(n=>sum>=n).length;
 html='<h2>'+['再试一次！','任务达成！','出色的研究员！','三星实验大师！'][stars]+'</h2><div class="stars">'+goals.map(n=>img(sum>=n?'star':'gray')).join('')+'</div><div id="scoreEnd">'+sum+' 分</div><p>最高纪录 '+high+' 分　·　'+(stars===3?'已集齐全部星星':'距离下一颗星还差 '+(goals[stars]-sum)+' 分')+'</p><div class="resultrow"><div>完成订单<b>'+done+'</b></div><div>最长连单<b>'+bestRun+'</b></div><div>超时订单<b>'+missed+'</b></div></div><p class="summary">手动加速 '+boosts+' 次　·　下课挑战 '+finale.delivered.size+'/3'+(finale.delivered.size===3?'　+'+finale.bonus+' 分':'')+'</p>'+info+'<button class="primary" id="replay">'+icon('redo')+'再来一局</button><button class="secondary" id="home">返回实验室</button>'
 }
 $('panel').innerHTML=html;
 if($('return'))$('return').onclick=closePanel;
 if($('close'))$('close').onclick=closePanel;
 if($('replay'))$('replay').onclick=()=>{home();start()};
 if($('home'))$('home').onclick=home;
 $('game').querySelectorAll(':scope > :not(#shade)').forEach(el=>el.inert=true);
 ($('return')||$('replay')).focus({preventScroll:true});
}
function closePanel(){
 modal='';$('shade').hidden=true;$('panel').replaceChildren();keys.clear();last=performance.now();
 $('game').querySelectorAll(':scope > :not(#shade)').forEach(el=>el.inert=false)
}
function home(){closePanel();mode='home';reset()}
function end(){
 mode='over';high=Math.max(high,sum);try{localStorage.setItem('cloudcat-v1',String(high))}catch{}
 tone('end');showPanel('end')
}
$('start').onclick=start;$('pause').onclick=()=>showPanel('pause');$('help').onclick=()=>showPanel('help');
$('shade').onclick=e=>{if(e.target===$('shade')&&modal!=='end')closePanel()};
const moves=['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];
addEventListener('keydown',e=>{
 if(e.metaKey||e.ctrlKey||e.altKey)return;
 const k=e.code;
 if(modal && k!=='Escape')return;
 if(moves.includes(k)||['Space','Escape','ShiftLeft','ShiftRight'].includes(k))e.preventDefault();
 if(e.repeat)return;
 if(k==='Escape'){if(!modal)showPanel('pause');else if(modal!=='end')closePanel();return}
 if(modal)return;
 if(k==='Enter'&&document.activeElement?.tagName==='BUTTON')return;
 if(k==='KeyH'){showPanel('help');return}
 if(mode==='home'&&(k==='Space'||k==='Enter'||moves.includes(k))){start();e.preventDefault();if(!moves.includes(k))return}
 if(mode!=='run')return;
 if(moves.includes(k)){keys.add(k);route=[];destination=''}
 if(k==='Space'){route=[];destination='';const id=closeTo();
  if(id==='stove'&&beginHeat('space'))return;

  interact(id)}
 if(k==='ShiftLeft'||k==='ShiftRight')dash();
});
addEventListener('keyup',e=>{keys.delete(e.code);if(e.code==='Space')releaseHeat('space')});
function autoPause(){keys.clear();if(mode==='run'&&!modal)showPanel('pause')}
addEventListener('blur',autoPause);document.addEventListener('visibilitychange',()=>{if(document.hidden)autoPause()});
function advance(dt){
 const before=Math.ceil(remaining);elapsed+=dt;remaining=Math.max(0,duration-elapsed);
 if(before!==Math.ceil(remaining)){
  if(before<=11&&before>1)tone('tick');
  if(before===121){say('订单提速！记得让仪器同时工作','warn',2.6);tone('begin')}
  if(!finale.active&&remaining<=finale.seconds)startFinale();
 }
 if(remaining<=0){hud();end();return}
 for(const id of equipment){
  const m=stations[id];if(!m.left)continue;
  m.left=Math.max(0,m.left-dt);
  if(id==='stove'){
   if(holdingHeat!==null&&!available('stove'))holdingHeat=null;
   const was=m.heat;m.heat=holdingHeat===null?0:Math.min(1,m.heat+dt/1.95);
   if(was<controls.stove.low&&m.heat>=controls.stove.low)tone('stir2')
  }
  if(m.left===0)finishMachine(id)
 }
 // Snapshot because replaceOrder removes the expired order while iterating.
 // oxlint-disable-next-line unicorn/no-useless-spread
 for(const o of [...orders]){
  o.left-=dt;
  if(o.left<=0){missed++;streak=0;tone('bad');say(names[o.product]+'订单超时，已换新单','warn');replaceOrder(o)}
 }
 move(dt)
}
let last=performance.now();
function frame(now){
 const elapsedFrame=Math.max(0,(now-last)/1000);
 last=now;
 const dt=Math.min(elapsedFrame,.15); // Bound visual effects only. The round uses foreground time.
 if(!modal){
  clock+=dt;
  if(mode==='run'){
   for(let left=elapsedFrame;left>0&&!modal;left-=1/60)advance(Math.min(1/60,left));
   if(!modal){advice();showStations();hud();music()}
  }
  drawCat();fx(dt)
 }
 requestAnimationFrame(frame)
}
wireControls();reset();requestAnimationFrame(frame);
