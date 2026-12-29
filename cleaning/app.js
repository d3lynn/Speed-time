// Never run inside someone else's page.
if(self!==top){document.documentElement.textContent='';throw new Error('framed')}
{
const $=i=>document.getElementById(i),TZ='America/Denver',OPEN=660,DUE=900;
const DEMO={'#example-wait':570,'#example-clean':735,'#example-late':940,'#example-new':570,'#example-early':786},DDAY='2027-01-03';
const DATA={checked:'2027-01-03T16:00:00Z',cleans:[{unit:1,out:DDAY,arrive:true},{unit:10,out:DDAY},{unit:2,out:'2027-01-05',arrive:true},{unit:1,out:'2027-01-08'},{unit:10,out:'2027-01-10'}]};
const LS={get(k){try{return localStorage.getItem(k)}catch{return null}},set(k,v){try{localStorage.setItem(k,v)}catch{}},del(k){try{localStorage.removeItem(k)}catch{}}};
// Each person has a private link: the part after # is their key. Browsers never send it to the server.
const KEY=/^[\w-]{22}$/,hashKey=()=>{const k=location.hash.slice(1);return KEY.test(k)?k:''};
let H=location.hash,mine=hashKey(),K=null,locked=false,S={};
// The key is kept as a browser key object whose value can't be read back. Everything else on the phone is saved encrypted.
const b64=t=>Uint8Array.from(atob(t.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const imp=(k,use)=>crypto.subtle.importKey('raw',k,'AES-GCM',false,use);
const plain=(k,x)=>crypto.subtle.decrypt({name:'AES-GCM',iv:b64(x.iv)},k,b64(x.ct));
const text=b=>JSON.parse(new TextDecoder().decode(b));
const vault=(mode,f)=>new Promise((ok,no)=>{const q=indexedDB.open('cleaning',1);q.onupgradeneeded=()=>q.result.createObjectStore('k');q.onerror=()=>no(q.error);
 q.onsuccess=()=>{const t=q.result.transaction('k',mode),o=f(t.objectStore('k'));t.oncomplete=()=>{q.result.close();ok(o.result)};t.onerror=()=>no(t.error)}}).catch(()=>null);
async function open_(box){for(const w of box.keys){let k;try{k=await plain(K,w)}catch{continue}return text(await plain(await imp(k,['decrypt']),box))}return null}
async function keep(){if(!K)return;const iv=crypto.getRandomValues(new Uint8Array(12)),b=a=>btoa(String.fromCharCode(...new Uint8Array(a)));
 try{LS.set('clean-state',JSON.stringify({iv:b(iv),ct:b(await crypto.subtle.encrypt({name:'AES-GCM',iv},K,new TextEncoder().encode(JSON.stringify(S))))}))}catch{}}
async function start(){['clean-key','clean-list'].forEach(LS.del); // plain text from the first version
 try{for(const k of Object.keys(localStorage))if(/^clean-(done|seen)-/.test(k))LS.del(k)}catch{}
 K=mine?await imp(b64(mine),['encrypt','decrypt']):await vault('readonly',o=>o.get('key'));
 S={};if(K)try{S=text(await plain(K,JSON.parse(LS.get('clean-state'))));const t=now().d;for(const k in S)if(k.match(/\d{4}-\d\d-\d\d/)[0]<t)delete S[k]}catch{}
 locked=!K;await load()}
let data=null,failed=false,all=false,demoDone={},shown='';
const demo=()=>DEMO[H];
const now=()=>{if(demo())return{d:DDAY,m:demo()};
 const p={};new Intl.DateTimeFormat('en-US',{timeZone:TZ,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).formatToParts(new Date()).forEach(x=>p[x.type]=x.value);
 return{d:`${p.year}-${p.month}-${p.day}`,m:p.hour*60+ +p.minute}};
const at=d=>new Date(d+'T12:00:00Z');
const day=(d,o={weekday:'long',month:'long',day:'numeric'})=>at(d).toLocaleDateString('en-US',{timeZone:'UTC',...o});
const gap=(a,b)=>Math.round((at(b)-at(a))/864e5);
const when=(t,d)=>{const g=gap(t,d);return g===1?'Tomorrow':g<7?`In ${g} days`:''};
const clock=m=>`${(Math.floor(m/60)+11)%12+1}:${String(m%60).padStart(2,'0')} ${m<720?'AM':'PM'}`;
const span=m=>{const h=Math.floor(m/60),r=m%60,a=[];if(h)a.push(h+(h>1?' hours':' hour'));if(r)a.push(r+(r>1?' minutes':' minute'));return a.join(' ')};
const esc=s=>String(s).replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const cl=u=>'u'+(+u||0);
const door=u=>`<div class="door" aria-hidden="true"><small>Unit</small><strong>${esc(u)}</strong></div>`;
const key=(d,u)=>`clean-done-${d}-${u}`;
const isDone=(d,u)=>{if(demo())return!!demoDone[u];return!!S[key(d,u)]};
const setDone=(d,u,v)=>{if(demo()){demoDone[u]=v;return}if(v)S[key(d,u)]=1;else delete S[key(d,u)];keep()};
const who=()=>esc((!demo()&&data&&data.who)||'your host');
const fk=(k,f)=>`${k}|${f.unit}|${f.out}|${f.at}`;
const seen=k=>{if(demo())return!!demoDone[k];return!!S[k]};
function flags(t){const D=demo()?DATA:data,o=[];if(!D||(demo()&&!/new|early/.test(H)))return o;
 const E=H==='#example-early';if(E){const f={k:'early',unit:1,out:DDAY,was:'2027-01-04',at:1};return seen(fk('early',f))?o:[f]}
 (D.early||[]).forEach(c=>o.push({k:'early',...c}));
 const add=demo()?[{unit:1,out:'2027-01-08',at:1}]:D.cleans.filter(c=>c.at&&!c.early),rem=demo()?[{unit:2,out:'2027-01-07',at:1}]:D.removed||[];
 add.forEach(c=>o.push({k:'new',...c}));rem.forEach(c=>o.push({k:'gone',...c}));
 return o.filter(f=>f.out>=t.d&&!seen(fk(f.k,f))).sort((a,b)=>a.out<b.out?-1:1)}
const job=(c,h,big,more,u,tag='')=>`<section class="card job ${c} ${u?cl(u):''}"><div>${tag}<h1>${h}</h1><p class="big">${big}</p></div>${u?door(u):''}${more?`<div class="more">${more}</div>`:''}</section>`;
function card(c,t,many){const u=esc(c.unit);
 if(isDone(t.d,c.unit))return job('done',`Unit ${u} is done`,'Thank you!',`<button data-u="${u}" data-v="">Not finished yet</button>`,c.unit);
 const tag=many&&c.arrive?'<span class="first">Do this one first</span>':'',btn=`<button data-u="${u}" data-v="1">I finished Unit ${u}</button>`;
 const g=c.arrive?'New guests come today.':'';
 if(c.early)return job('now',`Clean Unit ${u} now`,`The guest left early, so it’s empty. ${c.arrive?g+' Finish by 3:00 PM.':'Please clean it as soon as you can. Someone could book it for tonight.'}`,btn,c.unit,tag);
 if(t.m<OPEN)return job('wait',`Clean Unit ${u} today`,`Wait until 11:00 AM. Guests are still inside.`,`<p class="big" style="margin:0">Finish by 3:00 PM. ${g}</p>`,c.unit,tag);
 if(t.m<DUE)return job('now',`Clean Unit ${u} now`,`Finish by 3:00 PM. ${g}`,`<div class="bar"><i style="width:${(t.m-OPEN)/(DUE-OPEN)*100}%"></i></div><div class="ends"><span>11:00</span><span>${span(DUE-t.m)} left</span><span>3:00</span></div>${btn}`,c.unit,tag);
 return c.arrive?job('now',`Unit ${u}: stop and call`,'It is past 3:00 PM. New guests may be inside. Call '+who()+' before you go in.',btn,c.unit)
  :job('now',`Unit ${u} is late`,'It is past 3:00 PM. Please clean it today.',btn,c.unit)}
function draw(){const t=now(),shut=locked&&!demo();$('lock').hidden=!shut;$('app').hidden=shut;if(shut)return;$('demo').hidden=!demo();$('date').textContent=day(t.d);$('clock').textContent=clock(t.m);
 let h;const D=demo()?DATA:data,F=flags(t),fl=(k,a,b)=>{const x=F.filter(f=>f.k===k);return x.length?`<h2>${x.length>1?b:a}</h2>`+x.map(f=>`<p class="${cl(f.unit)}"><i class="chip" style="font-style:normal">${esc(f.unit)}</i><span>Unit ${esc(f.unit)}, ${day(f.out)}</span></p>`).join(''):''};
 $('flag').hidden=!F.length;const w=F.filter(f=>f.k==='early').map(f=>`<h2>A guest left early</h2><p class="${cl(f.unit)}"><i class="chip" style="font-style:normal">${esc(f.unit)}</i><span>Clean Unit ${esc(f.unit)} ${f.out===t.d?'today':day(f.out)}, not ${day(f.was)}.</span></p>`).join('')+fl('new','New cleaning added','New cleanings added')+fl('gone','Cleaning canceled','Cleanings canceled');if($('what').dataset.h!==w){$('what').innerHTML=w;$('what').dataset.h=w}
 if(!D)h=failed?job('none','Can’t load the list','Check your internet. If it still won’t load, ask for help.','<button data-r="1">Try again</button>'):job('none','Loading…','');
 else{$('ask').textContent=D.who||'your host';$('stale').hidden=!!demo()||Date.now()-Date.parse(D.checked)<(D.staleHours||36)*36e5;
  const today=(H==='#example-early'?[{unit:1,out:DDAY,early:1}]:D.cleans).filter(c=>c.out===t.d).sort((a,b)=>isDone(t.d,a.unit)-isDone(t.d,b.unit)||!!b.arrive-!!a.arrive||a.unit-b.unit);
  const later=D.cleans.filter(c=>c.out>t.d).sort((a,b)=>a.out<b.out?-1:a.out>b.out?1:a.unit-b.unit),days=[...new Set(later.map(c=>c.out))];
  const units=d=>later.filter(c=>c.out===d).map(c=>c.unit);
  if(today.length){const many=today.filter(c=>!isDone(t.d,c.unit)).length>1;h=today.map(c=>card(c,t,many)).join('')}
  else if(days.length)h=job('none','No cleaning today','','');
  else h=job('none','No cleaning today','Nothing is on the list. Call '+who()+' to check.','');
  $('list').innerHTML=(all?days:days.slice(0,6)).map(d=>`<li><div><b>${day(d,{weekday:'long'})}${F.some(f=>f.k==='new'&&f.out===d)?'<span class="tag">New</span>':''}</b>${day(d,{month:'long',day:'numeric'})}${when(t.d,d)?' · '+when(t.d,d).toLowerCase():''}</div><div class="pl" aria-label="Units ${esc(units(d).join(', '))}">${units(d).map(u=>`<span class="chip ${cl(u)}">${esc(u)}</span>`).join('')}</div></li>`).join('');
  $('all').hidden=all||days.length<=6;
  $('chk').textContent='Last checked '+new Date(D.checked).toLocaleString('en-US',{timeZone:TZ,weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+'.'}
 if(h!==shown){$('jobs').innerHTML=h;shown=h}}
async function load(){
 if(K){try{const res=await fetch('data.json?t='+Math.floor(Date.now()/6e4),{cache:'no-store'});if(!res.ok)throw 0;const box=await res.json(),j=await open_(box);
  if(!j){data=K=null;mine='';S={};locked=true;['clean-box','clean-state'].forEach(LS.del);await vault('readwrite',o=>o.delete('key'))}
  else{data=j;locked=failed=false;LS.set('clean-box',JSON.stringify(box));if(mine)await vault('readwrite',o=>o.put(K,'key'))}}
 catch{failed=true;if(!data)try{data=await open_(JSON.parse(LS.get('clean-box')))}catch{}}}
 draw()}
$('unlock').addEventListener('submit',e=>{e.preventDefault();const m=$('code').value.trim().match(/(?:^|#)([\w-]{22})$/);
 if(!m){$('bad').hidden=false;return}$('bad').hidden=true;$('code').value='';mine=m[1];data=null;history.replaceState(null,'','#'+mine);H='';start()});
$('jobs').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.r)return load();setDone(now().d,b.dataset.u,!!b.dataset.v);draw();scrollTo(0,0)});
$('all').addEventListener('click',()=>{all=true;draw()});
$('saw').addEventListener('click',()=>{const k=flags(now()).map(f=>fk(f.k,f));
 if(demo())k.forEach(x=>demoDone[x]=1);else{k.forEach(x=>S[x]=1);keep()}draw();scrollTo(0,0)});
$('back').addEventListener('click',e=>{e.preventDefault();H='';location.hash=mine||'today';draw()});
addEventListener('hashchange',()=>{H=location.hash;demoDone={};const k=hashKey();if(k&&k!==mine){mine=k;data=null;start()}draw();scrollTo(0,0)});
document.addEventListener('visibilitychange',()=>document.hidden||load());
setInterval(draw,2e4);setInterval(load,3e5);draw();start();
}
