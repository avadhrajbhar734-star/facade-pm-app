/* Facade PM - client-side PIN lock (halka lock, strong security nahi). */
(function(){
const $=s=>document.querySelector(s);
const E=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const K={pin:'fpm_pin',rec:'fpm_rec',off:'fpm_pin_off',wait:'fpm_pin_wait',tries:'fpm_pin_tries'};
const PRESETS=[
  'Aapka pehla school ka naam kya tha?',
  'Aap kis shehar / gaon me paida hue?',
  'Aapki favourite dish kaun si hai?',
  'Pehli job kis company me thi?',
  'Khud ka sawaal likho'
];
const CUSTOM=PRESETS[PRESETS.length-1];
const CFG={maxTries:5,waitMs:30000,bgMs:5*60*1000};

let unlocked=false, hiddenAt=0, mode='', buf='', msg='', recAns='', offWanted=false;
let pend={pin:'',pin2:'',q:PRESETS[0],qCustom:'',ans:'',old:'',_which:'pin'};
let waitTimer=null;

function hasPin(){
  try{const d=JSON.parse(localStorage.getItem(K.pin)||'null');return !!(d&&d.salt&&d.hash)}catch(e){return false}
}
function isOff(){return localStorage.getItem(K.off)=='1'}
function recData(){try{return JSON.parse(localStorage.getItem(K.rec)||'null')}catch(e){return null}}
function pinData(){try{return JSON.parse(localStorage.getItem(K.pin)||'null')}catch(e){return null}}

function b64(u8){let s='';for(let i=0;i<u8.length;i++)s+=String.fromCharCode(u8[i]);return btoa(s)}
function unb64(s){const bin=atob(s);const u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return u}

async function digest(text, saltB64){
  if(!crypto||!crypto.subtle)throw new Error('crypto');
  const enc=new TextEncoder();
  const salt=saltB64?unb64(saltB64):crypto.getRandomValues(new Uint8Array(16));
  const t=enc.encode(String(text));
  const data=new Uint8Array(salt.length+t.length);
  data.set(salt);data.set(t,salt.length);
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  return {salt:b64(salt),hash:b64(hash)};
}
async function match(text, rec){
  if(!rec||!rec.salt||!rec.hash)return false;
  const x=await digest(text, rec.salt);
  if(x.hash.length!==rec.hash.length)return false;
  let d=0;for(let i=0;i<x.hash.length;i++)d|=x.hash.charCodeAt(i)^rec.hash.charCodeAt(i);
  return d===0;
}
function normAns(s){return String(s||'').trim().toLowerCase()}
function validPin(p){return /^\d{4,6}$/.test(p)}

function tries(){return parseInt(localStorage.getItem(K.tries)||'0',10)||0}
function setTries(n){if(n)localStorage.setItem(K.tries,String(n));else localStorage.removeItem(K.tries)}
function waitUntil(){return parseInt(localStorage.getItem(K.wait)||'0',10)||0}
function lockedFor(){return Math.max(0, waitUntil()-Date.now())}

function fail(){
  const n=tries()+1;setTries(n);
  if(n>=CFG.maxTries){
    localStorage.setItem(K.wait,String(Date.now()+CFG.waitMs));
    tickWait();
  }else{
    msg='Galat. '+(CFG.maxTries-n)+' try bachi.';
  }
}
function tickWait(){
  clearTimeout(waitTimer);
  const left=lockedFor();
  if(left<=0){
    setTries(0);localStorage.removeItem(K.wait);
    waitTimer=null;
    if(!msg||/wait karo/i.test(msg))msg='Ab dubara try karo.';
    if(mode)draw();
    return;
  }
  msg=CFG.maxTries+' galat try. '+Math.ceil(left/1000)+' second wait karo.';
  if(mode)draw();
  waitTimer=setTimeout(tickWait,250);
}

async function savePin(pin, question, answer){
  const p=await digest(pin);
  const r=await digest(normAns(answer));
  localStorage.setItem(K.pin, JSON.stringify({v:1,salt:p.salt,hash:p.hash}));
  localStorage.setItem(K.rec, JSON.stringify({v:1,q:question,salt:r.salt,hash:r.hash}));
  localStorage.removeItem(K.off);
  setTries(0);localStorage.removeItem(K.wait);
}
function clearPin(){
  localStorage.removeItem(K.pin);
  localStorage.removeItem(K.rec);
  localStorage.removeItem(K.wait);
  setTries(0);
}

function cover(){
  document.documentElement.classList.add('pin-on');
  document.documentElement.classList.remove('pin-pending');
  if(document.body)document.body.style.overflow='hidden';
}
function uncover(){
  document.documentElement.classList.remove('pin-on','pin-pending');
  if(document.body)document.body.style.overflow='';
}

function el(){
  let n=$('#pinlock');
  if(!n){
    n=document.createElement('div');
    n.id='pinlock';
    n.setAttribute('role','dialog');
    n.setAttribute('aria-modal','true');
    n.setAttribute('aria-label','PIN lock');
    (document.body||document.documentElement).appendChild(n);
  }
  return n;
}

function dots(v, which){
  const n=(v||'').length;
  let h='';
  for(let i=0;i<6;i++)h+='<i class="'+(i<n?'on':'')+'"></i>';
  const on=which&&pend._which===which?' onfield':'';
  return '<div class="pindots'+on+'" data-which="'+(which||'')+'" aria-hidden="true">'+h+'</div>';
}
function keypad(disabled){
  const keys=['1','2','3','4','5','6','7','8','9','⌫','0','OK'];
  return '<div class="pinkeys" role="group">'+keys.map(k=>{
    const cls='pk'+(k==='OK'?' ok':k==='⌫'?' bs':'');
    return '<button type="button" class="'+cls+'" data-pk="'+k+'" '+(disabled?'disabled':'')+'>'+k+'</button>';
  }).join('')+'</div>';
}
function qSelect(sel, custom){
  return '<label class="f">Recovery sawaal (PIN bhool jao to)</label>'+
    '<select id="pin-q" class="i">'+PRESETS.map(p=>'<option value="'+E(p)+'" '+(p===sel?'selected':'')+'>'+E(p)+'</option>').join('')+'</select>'+
    '<div id="pin-qcustom-wrap" style="display:'+(sel===CUSTOM?'block':'none')+'"><label class="f">Apna sawaal</label><input id="pin-qcustom" class="i" maxlength="120" value="'+E(custom||'')+'" placeholder="Sawaal likho" autocomplete="off"></div>'+
    '<label class="f">Jawab</label><input id="pin-ans" class="i" maxlength="80" autocomplete="off" value="'+E(pend.ans||'')+'">'+
    '<div class="small">Jawab yaad rakhna. Sahi jawab se PIN reset hoga, data nahi hathega.</div>';
}
function banner(){
  if(!msg)return '';
  const err=/galat|wait|nahi|match|digit|chhota|khali|same nahi|likho|bachi|hona chahiye|mila/i.test(msg);
  return '<div class="pinmsg '+(err?'err':'')+'" id="pin-msg">'+E(msg)+'</div>';
}
function shell(title, sub, inner, actions){
  return '<div class="pinbox"><div class="pinbrand">Facade PM</div><h1>'+E(title)+'</h1>'+
    (sub?'<p class="pinsub">'+sub+'</p>':'')+banner()+inner+(actions||'')+'</div>';
}

function readForm(){
  const qel=$('#pin-q'), cel=$('#pin-qcustom'), ael=$('#pin-ans'), off=$('#pin-offcb');
  if(qel)pend.q=qel.value;
  if(cel)pend.qCustom=cel.value;
  if(ael)pend.ans=ael.value;
  if(off)offWanted=off.checked;
}
function question(){return ((pend.q===CUSTOM?pend.qCustom:pend.q)||'').trim()}

function whichHint(){
  if(pend._which==='old')return 'Purana PIN type karo, phir OK dabao.';
  if(pend._which==='pin2')return 'Confirm PIN type karo, phir OK dabao.';
  return 'PIN type karo, phir OK dabao.';
}

function draw(){
  const n=el();
  const wait=lockedFor()>0;
  let html='';
  if(mode==='setup'){
    html=shell('PIN set karo','App ke data ko is phone/laptop par lock karne ke liye <b>4–6 digit PIN</b> set karo. Ye halka lock hai — koi computer ka jaankar ho to ise tod sakta hai.',
      '<label class="f" data-which="pin">PIN (4–6 digit)</label>'+dots(pend.pin,'pin')+
      '<label class="f" data-which="pin2">PIN dubara daalo</label>'+dots(pend.pin2,'pin2')+
      '<div class="small">'+E(whichHint())+'</div>'+keypad(false)+qSelect(pend.q||PRESETS[0], pend.qCustom),
      '<div class="pinacts">'+
        '<button type="button" class="btn" data-pin="doset">PIN set karo</button>'+
        '<button type="button" class="btn2" data-pin="later">Baad me</button>'+
        '<label class="pinoff"><input type="checkbox" id="pin-offcb"'+(offWanted?' checked':'')+'> PIN nahi chahiye</label>'+
      '</div>');
  }else if(mode==='lock'){
    html=shell('PIN daalo','App kholne ke liye apna PIN type karo.',
      dots(buf)+keypad(wait)+'<button type="button" class="pinlink" data-pin="forgot">PIN bhool gaye?</button>','');
  }else if(mode==='recover'){
    const r=recData();
    html=shell('PIN recover karo', r&&r.q?'Sawaal: <b>'+E(r.q)+'</b>':'Recovery sawaal set nahi hai.',
      r&&r.q?'<label class="f">Jawab</label><input id="pin-recans" class="i" maxlength="80" autocomplete="off" value="'+E(recAns)+'">':'',
      '<div class="pinacts">'+(r&&r.q?'<button type="button" class="btn" data-pin="tryrec">Check karo</button>':'')+
      '<button type="button" class="btn2" data-pin="backlock">Wapas</button></div>');
  }else if(mode==='newpin'){
    html=shell('Naya PIN set karo','Recovery sahi hai. Naya 4–6 digit PIN daalo. Aapka data jaisa tha waisa rahega.',
      '<label class="f" data-which="pin">Naya PIN</label>'+dots(pend.pin,'pin')+
      '<label class="f" data-which="pin2">PIN dubara daalo</label>'+dots(pend.pin2,'pin2')+
      '<div class="small">'+E(whichHint())+'</div>'+keypad(false),
      '<div class="pinacts"><button type="button" class="btn" data-pin="savenew">PIN save karo</button></div>');
  }else if(mode==='change'){
    html=shell('PIN badlo','Pehle purana PIN, phir naya PIN (2 baar).',
      '<label class="f" data-which="old">Purana PIN</label>'+dots(pend.old,'old')+
      '<label class="f" data-which="pin">Naya PIN</label>'+dots(pend.pin,'pin')+
      '<label class="f" data-which="pin2">Naya PIN dubara</label>'+dots(pend.pin2,'pin2')+
      '<div class="small">'+E(whichHint())+'</div>'+keypad(wait),
      '<div class="pinacts"><button type="button" class="btn" data-pin="dochange">Badal do</button><button type="button" class="btn2" data-pin="cancel">Cancel</button></div>');
  }else if(mode==='remove'){
    html=shell('PIN hatao','PIN hatane ke liye apna PIN daalo. Data nahi hathega.',
      dots(buf)+keypad(wait),
      '<div class="pinacts"><button type="button" class="btn red" data-pin="doremove">PIN hatao</button><button type="button" class="btn2" data-pin="cancel">Cancel</button></div>');
  }else if(mode==='chrec'){
    html=shell('Recovery sawaal badlo','Pehle PIN daalo, phir naya sawaal aur jawab.',
      '<label class="f" data-which="old">Abhi ka PIN</label>'+dots(pend.old,'old')+
      keypad(wait)+qSelect(pend.q||PRESETS[0], pend.qCustom),
      '<div class="pinacts"><button type="button" class="btn" data-pin="dochrec">Save karo</button><button type="button" class="btn2" data-pin="cancel">Cancel</button></div>');
  }
  n.innerHTML=html;
  n.style.display='flex';
  cover();
  if(mode==='recover'){const i=$('#pin-recans');if(i){i.focus();i.setSelectionRange&&i.setSelectionRange(i.value.length,i.value.length)}}
}

function resetPend(which){
  pend={pin:'',pin2:'',q:PRESETS[0],qCustom:'',ans:'',old:'',_which:which||'pin'};
  offWanted=false;buf='';recAns='';
}
function show(m){
  mode=m;msg='';
  resetPend(m==='change'||m==='chrec'?'old':'pin');
  draw();
  if(lockedFor()>0)tickWait();
}
function hide(){
  mode='';msg='';buf='';
  clearTimeout(waitTimer);waitTimer=null;
  const n=$('#pinlock');
  if(n)n.style.display='none';
  uncover();
}
function setUnlocked(){unlocked=true;hide()}
function lockNow(){
  if(!hasPin())return;
  unlocked=false;
  show('lock');
}

function activeField(){
  if(mode==='lock'||mode==='remove')return 'buf';
  if(mode==='setup'||mode==='newpin'||mode==='change')return pend._which||'pin';
  if(mode==='chrec')return 'old';
  return null;
}
function getActive(){
  const f=activeField();
  if(f==='buf')return buf;
  return pend[f]||'';
}
function setActive(v){
  const f=activeField();
  if(f==='buf')buf=v;
  else pend[f]=v;
}

function key(k){
  if(lockedFor()>0)return;
  if(!['setup','lock','newpin','change','remove','chrec'].includes(mode))return;
  if(!activeField())return;
  let v=getActive();
  if(k==='⌫'){setActive(v.slice(0,-1));draw();return}
  if(k==='OK'){onOk();return}
  if(/^\d$/.test(k)){
    if(v.length>=6)return;
    setActive(v+k);draw();
  }
}

async function onOk(){
  if(mode==='lock'){await tryUnlock(buf);return}
  if(mode==='remove'){await doRemove();return}
  if(mode==='setup'||mode==='newpin'){
    if(pend._which==='pin'){
      if(!validPin(pend.pin)){msg='PIN 4 se 6 digit ka hona chahiye.';draw();return}
      pend._which='pin2';msg='';draw();return;
    }
    if(mode==='newpin'){await saveNew();return}
    return;
  }
  if(mode==='change'){
    if(pend._which==='old'){if(!validPin(pend.old)){msg='Purana PIN 4–6 digit daalo.';draw();return}pend._which='pin';msg='';draw();return}
    if(pend._which==='pin'){if(!validPin(pend.pin)){msg='Naya PIN 4 se 6 digit ka hona chahiye.';draw();return}pend._which='pin2';msg='';draw();return}
    await doChange();return;
  }
}

async function tryUnlock(pin){
  if(lockedFor()>0){tickWait();return false}
  if(!validPin(pin)){msg='PIN 4 se 6 digit ka hona chahiye.';draw();return false}
  const ok=await match(pin, pinData());
  if(ok){setTries(0);localStorage.removeItem(K.wait);setUnlocked();return true}
  buf='';fail();draw();return false;
}

function toast(m){try{if(window.PM&&PM.X&&PM.X.toast)PM.X.toast(m)}catch(e){}}

async function doSet(){
  readForm();
  if(!validPin(pend.pin)){msg='PIN 4 se 6 digit ka hona chahiye.';draw();return}
  if(pend.pin!==pend.pin2){msg='Dono PIN same nahi hain.';draw();return}
  const q=question();
  if(!q){msg='Recovery sawaal likho.';draw();return}
  if(!normAns(pend.ans)){msg='Recovery jawab khali nahi ho sakta.';draw();return}
  try{
    await savePin(pend.pin,q,pend.ans);
    setUnlocked();
    renderSettings();
    toast('PIN set ho gaya');
  }catch(e){msg='PIN save nahi hua. HTTPS / naya browser use karo.';draw()}
}

async function saveNew(){
  if(!validPin(pend.pin)){msg='PIN 4 se 6 digit ka hona chahiye.';draw();return}
  if(pend.pin!==pend.pin2){msg='Dono PIN same nahi hain.';draw();return}
  if(!recData()){msg='Recovery data nahi mila.';draw();return}
  try{
    const p=await digest(pend.pin);
    localStorage.setItem(K.pin,JSON.stringify({v:1,salt:p.salt,hash:p.hash}));
    setTries(0);localStorage.removeItem(K.wait);
    setUnlocked();
    renderSettings();
    toast('Naya PIN set ho gaya');
  }catch(e){msg='PIN save nahi hua.';draw()}
}

async function tryRec(){
  if(lockedFor()>0){tickWait();return}
  const i=$('#pin-recans');recAns=i?i.value:'';
  if(!normAns(recAns)){msg='Jawab likho.';draw();return}
  const ok=await match(normAns(recAns), recData());
  if(ok){
    setTries(0);localStorage.removeItem(K.wait);
    resetPend('pin');mode='newpin';msg='';draw();return;
  }
  recAns='';fail();draw();
}

async function doChange(){
  if(lockedFor()>0){tickWait();return}
  if(!validPin(pend.old)){msg='Purana PIN 4–6 digit daalo.';draw();return}
  const ok=await match(pend.old, pinData());
  if(!ok){pend.old='';fail();draw();return}
  if(!validPin(pend.pin)){msg='Naya PIN 4 se 6 digit ka hona chahiye.';draw();return}
  if(pend.pin!==pend.pin2){msg='Dono naya PIN same nahi hain.';draw();return}
  const p=await digest(pend.pin);
  localStorage.setItem(K.pin,JSON.stringify({v:1,salt:p.salt,hash:p.hash}));
  setTries(0);localStorage.removeItem(K.wait);
  hide();
  renderSettings();
  toast('PIN badal gaya');
}

async function doRemove(){
  if(lockedFor()>0){tickWait();return}
  if(!validPin(buf)){msg='PIN 4–6 digit daalo.';draw();return}
  const ok=await match(buf, pinData());
  if(!ok){buf='';fail();draw();return}
  if(!confirm('PIN hata dein? App phir bina lock ke khulegi. Data nahi hathega.'))return;
  clearPin();
  localStorage.setItem(K.off,'1');
  setUnlocked();
  renderSettings();
  toast('PIN hat gaya');
}

async function doChRec(){
  readForm();
  if(lockedFor()>0){tickWait();return}
  if(!validPin(pend.old)){msg='PIN 4–6 digit daalo.';draw();return}
  const ok=await match(pend.old, pinData());
  if(!ok){pend.old='';fail();draw();return}
  const q=question();
  if(!q){msg='Recovery sawaal likho.';draw();return}
  if(!normAns(pend.ans)){msg='Recovery jawab khali nahi ho sakta.';draw();return}
  const r=await digest(normAns(pend.ans));
  localStorage.setItem(K.rec,JSON.stringify({v:1,q,salt:r.salt,hash:r.hash}));
  hide();
  renderSettings();
  toast('Recovery sawaal badal gaya');
}

function later(){
  readForm();
  if(offWanted){
    localStorage.setItem(K.off,'1');
    hide();
    renderSettings();
    toast('PIN lock band hai. Settings se kabhi bhi set kar sakte ho.');
    return;
  }
  hide();
}

function renderSettings(){
  const box=$('#pinset');if(!box)return;
  if(hasPin()){
    box.innerHTML='<div class="card"><h4>🔒 PIN lock</h4>'+
      '<div class="small">App khulte hi PIN maanga jaayega. 5 minute background ke baad bhi. Ye halka lock hai — koi computer ka jaankar ho to tod sakta hai. PIN backup file me nahi jaata; har device par alag PIN set karo.</div>'+
      '<button class="btn" data-pin="change" style="margin-top:6px">PIN badlo</button>'+
      '<button class="btn2" data-pin="chrec">Recovery sawaal badlo</button>'+
      '<button class="btn red" data-pin="remove">PIN hatao</button></div>';
  }else{
    box.innerHTML='<div class="card"><h4>🔒 PIN lock</h4>'+
      '<div class="small">'+(isOff()?'PIN lock abhi band hai. ':'')+'App ke data ko is device par lock karne ke liye PIN set kar sakte ho. Ye halka lock hai. PIN backup file me nahi jaata; har device par alag PIN set karo.</div>'+
      '<button class="btn" data-pin="setup" style="margin-top:6px">PIN set karo</button></div>';
  }
}

document.addEventListener('click',e=>{
  const wh=e.target.closest('#pinlock [data-which]');
  if(wh&&wh.dataset.which){
    if(['setup','newpin','change','chrec'].includes(mode)){pend._which=wh.dataset.which;draw()}
    return;
  }
  const pk=e.target.closest('#pinlock [data-pk]');
  if(pk){e.preventDefault();key(pk.dataset.pk);return}
  const b=e.target.closest('[data-pin]');
  if(!b)return;
  const a=b.dataset.pin;
  if(a==='doset')doSet();
  else if(a==='later')later();
  else if(a==='forgot'){mode='recover';recAns='';msg='';draw()}
  else if(a==='tryrec')tryRec();
  else if(a==='backlock')show('lock');
  else if(a==='savenew')saveNew();
  else if(a==='dochange')doChange();
  else if(a==='doremove')doRemove();
  else if(a==='dochrec')doChRec();
  else if(a==='cancel'){if(unlocked||!hasPin())hide();else show('lock')}
  else if(a==='change'){if(hasPin())show('change')}
  else if(a==='remove'){if(hasPin())show('remove')}
  else if(a==='chrec'){if(hasPin())show('chrec')}
  else if(a==='setup')show('setup');
});

document.addEventListener('change',e=>{
  if(e.target&&e.target.id==='pin-q'){readForm();draw()}
  if(e.target&&e.target.id==='pin-offcb')offWanted=e.target.checked;
});
document.addEventListener('input',e=>{
  if(!e.target)return;
  if(e.target.id==='pin-ans'||e.target.id==='pin-qcustom')readForm();
  if(e.target.id==='pin-recans')recAns=e.target.value;
});

document.addEventListener('keydown',e=>{
  const lock=$('#pinlock');
  if(!lock||lock.style.display==='none'||!mode)return;
  const tag=(e.target&&e.target.tagName||'').toLowerCase();
  const isText=(tag==='input'||tag==='select'||tag==='textarea')&&e.target.type!=='hidden'&&e.target.type!=='checkbox';
  if(isText){
    if(e.key==='Enter'){
      e.preventDefault();
      if(mode==='recover')tryRec();
      else if(mode==='setup')doSet();
      else if(mode==='chrec')doChRec();
    }
    return;
  }
  if(e.key>='0'&&e.key<='9'){e.preventDefault();e.stopPropagation();key(e.key)}
  else if(e.key==='Backspace'){e.preventDefault();e.stopPropagation();key('⌫')}
  else if(e.key==='Enter'){e.preventDefault();e.stopPropagation();key('OK')}
}, true);

document.addEventListener('visibilitychange',()=>{
  if(document.hidden){hiddenAt=Date.now();return}
  if(hasPin()&&unlocked&&hiddenAt&&(Date.now()-hiddenAt>CFG.bgMs))lockNow();
});

function boot(){
  if(hasPin()){lockNow();return}
  if(!isOff()){show('setup');return}
  hide();
}
if(document.body)boot();
else document.addEventListener('DOMContentLoaded',boot);

window.FPM_PIN={
  renderSettings, hasPin, isOff, isUnlocked:()=>unlocked, lockNow,
  _cfg:CFG,
  _setHiddenAt:t=>{hiddenAt=t},
  _mode:()=>mode,
  _msg:()=>msg,
  _keys:K
};
})();
