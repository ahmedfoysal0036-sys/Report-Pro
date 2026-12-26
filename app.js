(function(){
'use strict';

/* ---------- Config ---------- */
const DB_KEY='prof_stable_v30_ot_hm';
const DRAFT_KEY='activity_draft_v1';
const DEFAULTS={assigned:'Md Azmir Hossain',name:'S.M.Faisal Ahmed',hr:'0036',desig:'Sr Supervisor'};
const DUTY_MINUTES=540;
const MAX_DUTY_MINUTES=4320;   // 72 hours
const MAX_ROWS=20;
const OFF_TYPES=['Weekly Holiday','Goverment Holiday','Shifting','Duty Shifting','Sick Leave','Plan leave','Anual leave','Casual leave','Off day'];
const ASSIGN=["MD Azmir Hossain","Md Zahidur Rahman","Md Mahbub Hossain","Ashik Ahmed Pial","Md Mahatab Uddin","Kamruzzaman Biswas","DS Nipun"];
const TEAM=["MD Azmir Hossain","Md Zahidur Rahman","Md Mahbub Hossain","Ashik Ahmed Pial","Md Mahatab Uddin","DS Nipun","Kamruzzaman Biswas","Milon Chand","Mehedi Hasan Tuhin","Ranjit","Shihab","SM Sohel","Jaman","Nuruzzaman","Solaiman","Poran da","Alomgir","Alim","Khokon","Aziz","Mukter","Sumon STL","Selim STL","SA Team Member","Rejaul Karim","Street Fighers","Red Dragons","Night Riders","Raising Stars","Road Warriors","N/A"];
const CLIENTS=["Grameen Phone Limited","Robi Axiata Limited","Banglalink Digital","Teletalk Bangladesh","SCOMM","SCOMM POP","SCOMM CO-POP","Robi Dark Fiber","Banglalink Dark Fiber","Info Phase-2","Info Phase-3","STL","CCL"];
const CATEGORIES=["BL Dark Fiber","Client Connectivity","Capacity upgrade","Co-location","Device Change","Device Power Up","Device Upgrade","DWDM Activity","IMP Excel input","GP new Site on-air","GIS Excel update","Robi new site on-air","BL new ite on-air","Implementation","Info POP PM","Interfacing","Key Related Support","Link Upgrade","Link Visit","Link modification","Link down","Meeting","NCR Activity","New POP Installation","New Site Onair","ODF Installation","PAT","PM","PM By SCOMM Prime App","POP Activity","QA Issue","ROBI Dark Fiber","Roster Support","SFP Change","SFP Dismantle","Site Down","Site Visit","Site Dismantle","STL Support","Survey","Service Interfacing","Team Mobilizing","Trouble Shooting","Vertical Activity","Others"];
const MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];

/* ---------- Helpers ---------- */
const $=id=>document.getElementById(id);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store={
  get(k){try{return localStorage.getItem(k)}catch(e){return null}},
  set(k,v){try{localStorage.setItem(k,v);return localStorage.getItem(k)===String(v)}catch(e){console.error('Local storage write failed:',e);return false}},
  del(k){try{localStorage.removeItem(k);return true}catch(e){console.error('Local storage delete failed:',e);return false}}
};
const parseJSON=(s,fb)=>{try{const v=JSON.parse(s);return v==null?fb:v}catch(e){return fb}};
const todayStr=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*60000).toISOString().split('T')[0]};
const newId=()=>Date.now().toString()+Math.floor(100+Math.random()*900);
const byDate=(a,b)=>(a.date||'').localeCompare(b.date||'')||String(a.id).localeCompare(String(b.id));
const label=s=>s==='Goverment Holiday'?'Government holiday':s;
const isOffShift=s=>s!=='DAY'&&s!=='NIGHT'&&(OFF_TYPES.includes(s)||/leave|holiday|off/i.test(s||''));
function shiftKind(s){
  s=s||'DAY';
  if(s==='DAY')return 'day';if(s==='NIGHT')return 'night';
  if(/leave/i.test(s))return 'leave';
  if(isOffShift(s))return 'off';
  return 'day';
}
const rowFilled=r=>!!(r&&(r.c||r.s||r.cat||r.w||r.ab||r.t));

/* ---- OT formatting: always returns "X hrs Y mins" or sub-values, never raw minutes ---- */
function fmtOT(m){
  if(!m||m<=0)return '0 hrs';
  const h=Math.floor(m/60),mm=m%60;
  if(h&&mm)return `${h} hrs ${mm} mins`;
  if(h)return `${h} hrs`;
  return `${mm} mins`;
}
/* ---- Compact OT for chart labels: "11h 22m" (hours + real minutes, no decimals) ---- */
function fmtOTShort(m){
  m=Math.round(m||0);
  if(m<=0)return '';
  const h=Math.floor(m/60),mm=m%60;
  if(h&&mm)return `${h}h ${String(mm).padStart(2,'0')}m`;
  if(h)return `${h}h`;
  return `${mm}m`;
}
/* ---- OT color class based on hours ---- */
function otClass(mins){
  if(!mins||mins<=0)return 'ot-none';
  if(mins<120)return 'ot-low';   // < 2 hrs
  if(mins<300)return 'ot-mid';   // 2–5 hrs
  return 'ot-high';               // > 5 hrs
}
function parseOT(str){
  if(!str)return 0;let t=0;
  const h=String(str).match(/(\d+)\s*hrs?/i),m=String(str).match(/(\d+)\s*mins?/i);
  if(h)t+=parseInt(h[1],10)*60;if(m)t+=parseInt(m[1],10);
  return t;
}
function normalize(r){
  r=r||{};
  r.rows=Array.isArray(r.rows)?r.rows:(r.rows&&typeof r.rows==='object'?Object.values(r.rows):[]);
  r.shift=r.shift||'DAY';
  if(r.governmentHolidayDuty||r.holidayDuty)r.ot='0 hrs';   // Government holiday duty: no OT, fixed allowance only
  return r;
}

/* ---------- State ---------- */
let DB=parseJSON(store.get(DB_KEY),[]); if(!Array.isArray(DB))DB=[];
DB=DB.filter(Boolean).map(normalize).sort(byDate);
let dirty=false, tab='dashboard', undoBuf=null, draftTimer=null, otReturn=false, saveOk=false;
let currentUser=null, cloudStarted=false, firstCloudSnapshot=true, appInitialized=false;
const selected=new Set();
const PENDING_KEY='activity_tracker_pending_v1';
const persistLocal=()=>{const raw=JSON.stringify(DB);return store.set(DB_KEY,raw)&&store.get(DB_KEY)===raw};
const readPending=()=>parseJSON(store.get(PENDING_KEY),{});
const writePending=q=>store.set(PENDING_KEY,JSON.stringify(q));

/* ---------- Firebase ---------- */
const firebaseConfig={
  apiKey:'AIzaSyDX6cB4VW7xy33wvkYNOqntKNx76l3iJTg',
  authDomain:'infinite-v1.firebaseapp.com',
  databaseURL:'https://infinite-v1-default-rtdb.firebaseio.com',
  projectId:'infinite-v1',
  storageBucket:'infinite-v1.firebasestorage.app',
  messagingSenderId:'651727705210',
  appId:'1:651727705210:web:b5c15ca6642af300cb97c3'
};
const firebaseConfigReady=()=>!Object.values(firebaseConfig).some(v=>String(v).includes('REPLACE_WITH'));
let dbRef=null, auth=null, firebaseReady=false;
try{
  if(firebaseConfigReady()){
    firebase.initializeApp(firebaseConfig);
    auth=firebase.auth();
    dbRef=firebase.database().ref('reports');
    firebaseReady=true;
  }
}catch(e){console.warn('Firebase unavailable',e)}

function setSync(state){
  const p=$('syncPill');if(!p)return;
  p.className='pill '+state;
  p.textContent={online:'Synced',offline:'Offline',error:'Sync error',pending:'Sync pending'}[state]||'Connecting';
}
function timeout(ms,msg){return new Promise((_,rej)=>setTimeout(()=>rej(new Error(msg||'timeout')),ms))}
function cloneNormalized(r){return normalize(JSON.parse(JSON.stringify(r)))}
function rowsObject(rows){const o={};rows.forEach(r=>{if(r&&r.id)o[String(r.id)]=r});return o}
/* ---------- One report per date: auto-merge duplicates ---------- */
const actKey=x=>[x.c,x.s,x.cat,x.w,x.t,x.ab].map(v=>String(v==null?'':v).trim().toLowerCase()).join('|');
const droppedIds=new Set();
function dedupeByDate(rows){
  const by=new Map();
  rows.forEach(r=>{if(!r)return;const k=r.date||('_'+r.id);if(!by.has(k))by.set(k,[]);by.get(k).push(r)});
  const out=[],dropped=[],changed=[];
  by.forEach(list=>{
    if(list.length===1){out.push(list[0]);return}
    // newest edit wins; activities that only exist in the older copies are added to it
    list.sort((a,b)=>(Number(b.updatedAt)||0)-(Number(a.updatedAt)||0)||String(b.id).localeCompare(String(a.id)));
    const win=cloneNormalized(list[0]);if(!Array.isArray(win.rows))win.rows=[];
    const seen=new Set(win.rows.filter(rowFilled).map(actKey));let added=false;
    list.slice(1).forEach(l=>{
      (l.rows||[]).filter(rowFilled).forEach(x=>{const k=actKey(x);if(!seen.has(k)){seen.add(k);win.rows.push(x);added=true}});
      dropped.push(l);
    });
    if(added){win.updatedAt=Date.now();changed.push(win)}
    out.push(win);
  });
  return {rows:out,dropped,changed};
}
function cleanDuplicates(rows){
  const r=dedupeByDate(rows);
  if(r.dropped.length||r.changed.length){
    const fresh=r.dropped.filter(d=>!droppedIds.has(String(d.id)));
    fresh.forEach(d=>droppedIds.add(String(d.id)));
    if(fresh.length){
      try{addToTrash(fresh)}catch(e){console.warn(e)}   // nothing is lost: copies go to the Recycle bin
      toast(`${fresh.length} duplicate report${fresh.length>1?'s':''} merged. Copies are in the Bin.`,'success');
    }
    const q=readPending();
    r.dropped.forEach(d=>{q[String(d.id)]=null});
    r.changed.forEach(w=>{q[String(w.id)]=w});
    writePending(q);
    if(dbRef&&currentUser)flushPending().then(()=>setSync('online')).catch(e=>{console.warn(e);setSync('pending')});
  }
  return r.rows;
}
function mergeInitialRows(localRows,cloudRows){
  const map=new Map();
  [...(cloudRows||[]),...(localRows||[])].filter(Boolean).forEach(r=>{
    const c=cloneNormalized(r),id=String(c.id||'');if(!id)return;
    const old=map.get(id);
    if(!old||(Number(c.updatedAt)||0)>=(Number(old.updatedAt)||0))map.set(id,c);
  });
  return cleanDuplicates([...map.values()]).sort(byDate);
}
async function flushPending(){
  if(!dbRef||!currentUser)return;
  const q=readPending();
  for(const id of Object.keys(q)){
    if(q[id]===null)await dbRef.child(id).remove();
    else await dbRef.child(id).set({...q[id],updatedAt:q[id].updatedAt||Date.now(),updatedBy:currentUser.uid,schemaVersion:2});
    delete q[id];writePending(q);
  }
}
function applyCloud(val){
  const cloudRows=val?Object.values(val).filter(Boolean).map(normalize):[];
  if(firstCloudSnapshot){
    firstCloudSnapshot=false;
    const localRows=parseJSON(store.get(DB_KEY),[]);
    if(!cloudRows.length&&localRows.length){
      const previous=DB;
      DB=cleanDuplicates(localRows.filter(Boolean).map(normalize)).sort(byDate);
      if(!persistLocal()){DB=previous;setSync('error');toast('Local report storage is full; previous data was preserved. Export a backup before retrying.','error');return;}
      // Cloud is empty, so add each local report without replacing the /reports root.
      dbRef.update(rowsObject(DB)).then(()=>setSync('online')).catch(e=>{console.warn(e);setSync('error')});
      refreshData();toast('Cloud was empty. Existing local reports are being uploaded safely.','warn');return;
    }
    const previous=DB;
    DB=mergeInitialRows(localRows,cloudRows);
    if(!persistLocal()){DB=previous;setSync('error');toast('Cloud data could not be saved locally. Existing local data was kept.','error');return}
    refreshData();
    const merged=rowsObject(DB);
    // Update only known report keys. Never replace the entire /reports branch:
    // another device may have added a record after this snapshot was read.
    if(JSON.stringify(merged)!==JSON.stringify(val||{}))dbRef.update(merged).then(()=>setSync('online')).catch(e=>{console.warn(e);setSync('error')});
    else setSync('online');
    return;
  }
  const pending=readPending();
  if(Object.keys(pending).length){
    const previous=DB;DB=mergeInitialRows(DB,cloudRows);
    if(!persistLocal()){DB=previous;setSync('error');toast('Could not store the cloud snapshot locally; existing data was kept.','error');return;}
    refreshData();setSync('pending');return;
  }
  const previous=DB;
  DB=cleanDuplicates(cloudRows).sort(byDate);
  if(!persistLocal()){DB=previous;setSync('error');toast('Cloud update could not be stored on this device. Existing local data was kept.','error');return}
  refreshData();
}
function stopCloud(){
  if(dbRef)dbRef.off('value');
  try{firebase.database().ref('.info/connected').off('value')}catch(e){}
  cloudStarted=false;
}
function startCloud(){
  if(!dbRef||!currentUser){setSync('offline');return}
  if(cloudStarted)return;cloudStarted=true;firstCloudSnapshot=true;setSync('pending');
  dbRef.on('value',s=>applyCloud(s.val()),err=>{console.warn(err);setSync('error')});
  firebase.database().ref('.info/connected').on('value',async s=>{
    if(s.val())try{await flushPending();setSync('online')}catch(e){console.warn(e);setSync('error')}
    else {firstCloudSnapshot=true;setSync('offline')}
  });
}

/* ---------- UI helpers ---------- */
function toast(msg,type,action){
  const t=document.createElement('div');t.className='toast '+(type||'info');
  const s=document.createElement('span');s.textContent=msg;t.appendChild(s);
  if(action){const b=document.createElement('button');b.textContent=action.label;b.onclick=()=>{action.fn();t.remove()};t.appendChild(b)}
  $('toasts').appendChild(t);setTimeout(()=>t.remove(),action?7000:3500);
}
const showLoader=t=>{$('loaderText').textContent=t||'Working…';$('loader').hidden=false};
const hideLoader=()=>{$('loader').hidden=true};
function setDirty(v){dirty=v;$('dirtyChip').hidden=!v}
function confirmDiscard(){return !dirty||confirm('You have unsaved changes. Discard them?')}
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});

/* ---- Sticky header shadow on scroll ---- */
window.addEventListener('scroll',()=>{
  const tb=document.querySelector('.topbar');
  if(tb)tb.classList.toggle('scrolled',window.scrollY>8);
},{passive:true});

/* ---- Liquid button ripple ---- */
document.addEventListener('mousemove',e=>{
  const btn=e.target.closest('.btn');
  if(!btn)return;
  const r=btn.getBoundingClientRect();
  btn.style.setProperty('--rx',((e.clientX-r.left)/r.width*100)+'%');
  btn.style.setProperty('--ry',((e.clientY-r.top)/r.height*100)+'%');
});

/* ---- Tab switching with page transition ---- */
function showTab(t){
  tab=t;
  ['dashboard','report','history','analytics','calendar','money'].forEach(n=>{

    const el=$('view-'+n);if(!el)return;
    const active=n===t;
    el.hidden=!active;
    if(active){el.classList.remove('view-section');void el.offsetWidth;el.classList.add('view-section')}
  });
  // Desktop tabs
  document.querySelectorAll('.tabs button').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===t)));
  // Mobile bottom nav
  document.querySelectorAll('.bnav-btn').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===t)));
  if(t==='dashboard'){initDashboardYears();if(window.renderPersonalDashboard)window.renderPersonalDashboard()}
  if(t==='history')renderHistory();
  if(t==='analytics')initYears();
  if(t==='calendar'&&window.renderPersonalCalendar)window.renderPersonalCalendar();
  if(t==='money'&&window.renderPersonalMoney)window.renderPersonalMoney();
  window.scrollTo(0,0);
}
function applyTheme(t){
  window.ReportProTheme?.apply(t);
}

/* ---------- Skeleton loaders ---------- */
function skeletonHistory(){
  return Array(4).fill(0).map(()=>`
    <div class="card" style="display:flex;gap:12px;align-items:center">
      <div class="skeleton" style="width:18px;height:18px;border-radius:4px;flex-shrink:0"></div>
      <div style="flex:1">
        <div class="skeleton skel-line w-60"></div>
        <div class="skeleton skel-line w-40" style="margin-bottom:0"></div>
      </div>
    </div>`).join('');
}

/* ---------- Report form ---------- */
const CAT_HTML='<option value="">Choose a category</option>'+CATEGORIES.map(c=>`<option>${esc(c)}</option>`).join('');

function addRow(v,focus,after){
  v=v||{};
  if(document.querySelectorAll('.entry').length>=MAX_ROWS){toast(`Maximum ${MAX_ROWS} activities per report`,'warn');return null}
  const el=document.createElement('section');el.className='card entry';
  el.style.animation='pageIn .22s ease both';
  el.innerHTML=`
    <div class="entry-head"><span class="badge b-num">Activity</span>
      <div class="entry-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-act="copy-row" title="Duplicate this activity"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>Copy</button>
        <button type="button" class="btn btn-ghost btn-sm btn-danger" data-act="remove-row">Remove</button>
      </div></div>
    <div class="grid g3">
      <div class="field"><label>Client</label><input class="client" data-dl="dl-client" autocomplete="off"></div>
      <div class="field"><label>Site code</label><input class="site" data-dl="dl-site" autocomplete="off"></div>
      <div class="field"><label>Category</label><select class="category">${CAT_HTML}</select></div>
    </div>
    <div class="field row-top work-field"><label>Activity details</label><textarea class="work" rows="2" autocomplete="off" placeholder="What was done? Earlier descriptions will be suggested as you type"></textarea></div>
    <div class="grid g2 row-top">
      <div class="field"><label>Assigned by</label><input class="assignBy" data-dl="dl-assign" autocomplete="off"></div>
      <div class="field"><label>Team / person</label><input class="team" data-dl="dl-team" autocomplete="off"></div>
    </div>`;
  const q=s=>el.querySelector(s);
  if(v.cat&&!CATEGORIES.includes(v.cat)){const o=document.createElement('option');o.textContent=v.cat;q('.category').appendChild(o)}
  q('.client').value=v.c||'';q('.site').value=v.s||'';q('.category').value=v.cat||'';
  q('.work').value=v.w||'';q('.assignBy').value=v.ab||'';q('.team').value=v.t||'';
  if(after&&after.parentNode)after.after(el);else $('entries').appendChild(el);
  renumber();
  if(focus)q('.client').focus();
  return el;
}
function renumber(){
  document.querySelectorAll('.entry').forEach((el,i)=>{el.querySelector('.badge').textContent='Activity '+(i+1)});
}
function setRows(rows,min){
  $('entries').innerHTML='';
  let last=-1;(rows||[]).forEach((r,i)=>{if(rowFilled(r))last=i});
  const n=Math.max(min||1,last+1);
  for(let i=0;i<n;i++)addRow((rows||[])[i]);
}
function readEntry(el){
  return {
    c:el.querySelector('.client').value.trim(),
    s:el.querySelector('.site').value.trim(),
    cat:el.querySelector('.category').value,
    w:el.querySelector('.work').value.trim(),
    ab:el.querySelector('.assignBy').value.trim(),
    t:el.querySelector('.team').value.trim()
  };
}
function readRows(){return [...document.querySelectorAll('.entry')].map(readEntry)}

/* ---------- Pop-up placement: always inside the visible area (works with the phone keyboard open) ---------- */
function placePop(box,anchor){
  const vv=window.visualViewport,vh=vv?vv.height:window.innerHeight,vt=vv?vv.offsetTop:0,vl=vv?vv.offsetLeft:0,vw=vv?vv.width:window.innerWidth;
  const r=anchor.getBoundingClientRect(),mob=window.matchMedia('(max-width:720px)').matches;
  const below=vt+vh-r.bottom-10,above=r.top-vt-10,up=below<170&&above>below;
  const s=box.style;
  s.position='fixed';s.zIndex='9990';s.right='auto';
  s.left=(mob?vl+8:r.left)+'px';s.width=(mob?vw-16:r.width)+'px';
  s.maxHeight=Math.max(100,Math.min(mob?260:310,up?above:below))+'px';
  if(up){s.top='auto';s.bottom=(window.innerHeight-r.top+6)+'px'}
  else{s.bottom='auto';s.top=(r.bottom+6)+'px'}
}
function repositionPops(){
  if(sugBox&&sugEntry)placePop(sugBox,sugEntry.querySelector('.work'));
  if(cmbBox&&cmbInput)placePop(cmbBox,cmbInput);
}
document.addEventListener('scroll',repositionPops,true);
window.addEventListener('resize',repositionPops);
if(window.visualViewport){window.visualViewport.addEventListener('resize',repositionPops);window.visualViewport.addEventListener('scroll',repositionPops)}

/* ---------- Client / Site / Assigned by / Team suggestions (replaces the native datalist) ---------- */
let cmbBox=null,cmbInput=null,cmbList=[],cmbMute=false;
function cmbClose(){if(cmbBox){cmbBox.remove();cmbBox=null}cmbInput=null;cmbList=[]}
function cmbItems(inp){
  const dl=document.getElementById(inp.dataset.dl);if(!dl)return [];
  const q=inp.value.trim().toLowerCase();
  let vals=[...dl.options].map(o=>o.value).filter(Boolean);
  if(q){
    vals=vals.filter(v=>{const l=v.toLowerCase();return l.includes(q)&&l!==q});
    vals.sort((a,b)=>(b.toLowerCase().startsWith(q)?1:0)-(a.toLowerCase().startsWith(q)?1:0)||a.localeCompare(b));
  }
  return vals.slice(0,40);
}
function cmbOpen(inp){
  const list=cmbItems(inp);
  if(!list.length){cmbClose();return}
  closeSuggest();
  cmbInput=inp;cmbList=list;
  if(!cmbBox){
    cmbBox=document.createElement('div');cmbBox.className='suggest-pop combo-pop';cmbBox.setAttribute('role','listbox');
    cmbBox.addEventListener('mousedown',e=>e.preventDefault());
    cmbBox.addEventListener('click',e=>{
      const it=e.target.closest('.suggest-item');if(!it||!cmbInput)return;
      const target=cmbInput;cmbMute=true;target.value=cmbList[Number(it.dataset.i)];
      target.dispatchEvent(new Event('input',{bubbles:true}));cmbMute=false;cmbClose();
    });
  }
  document.body.appendChild(cmbBox);
  cmbBox.innerHTML=list.map((v,i)=>'<div class="suggest-item" role="option" data-i="'+i+'"><span class="suggest-text">'+esc(v)+'</span></div>').join('');
  placePop(cmbBox,inp);
}

/* ---------- Activity details suggestions (from earlier reports) ---------- */
let workPool=null,sugBox=null,sugEntry=null,sugList=[],sugIdx=-1,sugMute=false;
function getWorkPool(){
  if(workPool)return workPool;
  const map=new Map();
  DB.forEach(rep=>(rep.rows||[]).forEach(r=>{
    const w=((r&&r.w)||'').trim();if(!w)return;
    const key=w.replace(/\s+/g,' ').toLowerCase();
    let e=map.get(key);
    if(!e){e={text:w,key,count:0,cats:{},clients:{},last:''};map.set(key,e)}
    e.count++;
    if(r.cat)e.cats[r.cat]=(e.cats[r.cat]||0)+1;
    if(r.c)e.clients[r.c]=(e.clients[r.c]||0)+1;
    if((rep.date||'')>=e.last){e.last=rep.date||'';e.text=w}
  }));
  workPool=[...map.values()];
  return workPool;
}
const topKey=o=>Object.keys(o).sort((a,b)=>o[b]-o[a])[0]||'';
function workSuggestions(entry){
  const q=entry.querySelector('.work').value.trim().toLowerCase().replace(/\s+/g,' ');
  const cat=entry.querySelector('.category').value,client=entry.querySelector('.client').value.trim();
  if(q&&q.length<2)return [];
  const words=q?q.split(' '):[];
  const out=[];
  getWorkPool().forEach(e=>{
    if(e.key===q)return;
    const sameCat=!!(cat&&e.cats[cat]),sameClient=!!(client&&e.clients[client]);
    let score=0;
    if(words.length){
      if(!words.every(w=>e.key.includes(w)))return;
      score+=e.key.startsWith(q)?60:e.key.includes(q)?40:20;
    }else if(!sameCat)return;   // empty box: only suggest for the chosen category
    if(sameCat)score+=30;
    if(sameClient)score+=10;
    score+=Math.min(e.count,10);
    out.push({e,score});
  });
  out.sort((a,b)=>b.score-a.score||b.e.last.localeCompare(a.e.last));
  return out.slice(0,6).map(x=>x.e);
}
function closeSuggest(){
  if(sugBox){sugBox.remove();sugBox=null}
  if(sugEntry)sugEntry.classList.remove('sug-open');
  sugEntry=null;sugList=[];sugIdx=-1;
}
function setSugActive(i){
  sugIdx=i;
  if(!sugBox)return;
  sugBox.querySelectorAll('.suggest-item').forEach((n,k)=>{n.classList.toggle('active',k===i);if(k===i)n.scrollIntoView({block:'nearest'})});
}
function openSuggest(entry){
  if(!entry)return;
  const list=workSuggestions(entry);
  if(!list.length){closeSuggest();return}
  if(sugEntry&&sugEntry!==entry)closeSuggest();
  sugList=list;sugIdx=-1;sugEntry=entry;
  entry.classList.add('sug-open');
  cmbClose();
  if(!sugBox){
    sugBox=document.createElement('div');sugBox.className='suggest-pop';sugBox.setAttribute('role','listbox');
    sugBox.addEventListener('mousedown',e=>e.preventDefault());     // keep the keyboard open while choosing
    sugBox.addEventListener('click',e=>{const it=e.target.closest('.suggest-item');if(it)applySuggestion(Number(it.dataset.i))});
  }
  document.body.appendChild(sugBox);
  placePop(sugBox,entry.querySelector('.work'));
  sugBox.innerHTML='<div class="suggest-head">From your earlier reports</div>'+list.map((e,i)=>`<div class="suggest-item" role="option" data-i="${i}"><span class="suggest-text">${esc(e.text)}</span><span class="suggest-meta">${esc(topKey(e.cats)||'No category')} · used ${e.count}×</span></div>`).join('');
}
function applySuggestion(i){
  const e=sugList[i],entry=sugEntry;if(!e||!entry)return;
  const ta=entry.querySelector('.work');
  sugMute=true;ta.value=e.text;ta.dispatchEvent(new Event('input',{bubbles:true}));sugMute=false;
  closeSuggest();ta.focus();ta.setSelectionRange(ta.value.length,ta.value.length);
}

function syncShiftUI(){
  const off=$('shiftOff').checked;
  $('offType').hidden=!off;
  const holidayBox=$('governmentHolidayDuty');
  if(holidayBox){holidayBox.disabled=off;if(off)holidayBox.checked=false}
  const dnBox=$('dayNightDuty');
  if(dnBox){dnBox.disabled=off;if(off)dnBox.checked=false}
  $('startTime').disabled=off;$('endTime').disabled=off;if($('endDate'))$('endDate').disabled=off;
  if(off){$('startTime').value='00:00';$('endTime').value='00:00';if($('endDate')){$('endDate').value=$('reportDate').value;$('endDate').dataset.manual=''}}
  else if(!$('startTime').value||$('startTime').value==='00:00'){$('startTime').value='09:00';$('endTime').value='18:00'}
  calcOT();
}
function applyShift(shift){
  shift=shift||'DAY';
  const off=isOffShift(shift);
  $('shiftOff').checked=off;$('shiftNight').checked=shift==='NIGHT';$('shiftDay').checked=!off&&shift!=='NIGHT';
  if(off){
    const sel=$('offType');
    const known=[...sel.options].some(o=>o.value===shift);
    if(!known){
      const opt=document.createElement('option');opt.value=shift;opt.textContent=label(shift);sel.appendChild(opt);
    }
    sel.value=shift||'Off day';
  }
  syncShiftUI();
}
function dayNum(s){const p=String(s).split('-').map(Number);return Date.UTC(p[0],p[1]-1,p[2])/86400000}
function numToDate(n){return new Date(n*86400000).toISOString().slice(0,10)}
function autoEndDate(){
  const d=$('reportDate').value,s=$('startTime').value,e=$('endTime').value;
  if(!d)return '';
  return(s&&e&&e<=s)?numToDate(dayNum(d)+1):d;     // end time earlier than start = next day
}
function endSuffix(r){
  if(!r||!r.endDate||!r.date||r.endDate===r.date)return '';
  const n=dayNum(r.endDate)-dayNum(r.date);return n>0?' (+'+n+'d)':'';
}
function calcOT(){
  const span=$('dutySpan'),setSpan=t=>{if(span)span.textContent=t};
  if($('shiftOff').checked){$('otHours').value='0 hrs';setSpan('');return}
  const s=$('startTime').value,e=$('endTime').value,d=$('reportDate').value,ed=$('endDate');
  if(ed&&d&&ed.dataset.manual!=='1')ed.value=autoEndDate();
  if(!s||!e||!d){$('otHours').value='0 hrs';setSpan('');return}
  const mins=v=>{const[h,m]=v.split(':').map(Number);return h*60+m};
  const endD=(ed&&ed.value)||d;
  const duration=(dayNum(endD)-dayNum(d))*1440+mins(e)-mins(s);
  if(duration<=0||duration>MAX_DUTY_MINUTES){$('otHours').value='Check shift time';setSpan('End must be after the start (max 72 hrs).');return}
  const gh=$('governmentHolidayDuty')&&$('governmentHolidayDuty').checked;
  $('otHours').value=gh?'0 hrs':fmtOT(Math.max(0,duration-DUTY_MINUTES));
  setSpan('Duty '+fmtOT(duration)+(endD!==d?' · ends '+endD:''));
}

function getFormData(){
  const off=$('shiftOff').checked;
  let shift=$('shiftNight').checked?'NIGHT':'DAY';
  if(off)shift=$('offType').value;
  calcOT();
  return {
    id:$('editingId').value||newId(),
    date:$('reportDate').value,
    startTime:off?'0:00':$('startTime').value,
    endTime:off?'0:00':$('endTime').value,
    endDate:off?$('reportDate').value:($('endDate')&&$('endDate').value||$('reportDate').value),
    ot:off?'0 hrs':$('otHours').value,
    hr:$('hrId').value.trim(),
    assigned:$('assignedBy').value.trim(),
    name:$('userName').value.trim(),
    desig:$('userDesig').value.trim(),
    shift,rows:readRows(),
    governmentHolidayDuty:!off&&$('governmentHolidayDuty')?$('governmentHolidayDuty').checked:false,
    holidayAllowance:!off&&$('governmentHolidayDuty')&&$('governmentHolidayDuty').checked?900:0,
    dayNight:!off&&$('dayNightDuty')?$('dayNightDuty').checked:false
  };
}
function resetFields(){
  {const ed=$('endDate');if(ed){ed.dataset.manual='';ed.dataset.span='';ed.value=''}}
  $('editingId').value='';
  $('assignedBy').value=DEFAULTS.assigned;$('userName').value=DEFAULTS.name;
  $('hrId').value=DEFAULTS.hr;$('userDesig').value=DEFAULTS.desig;
  $('reportDate').value=todayStr();
  $('startTime').value='09:00';$('endTime').value='18:00';
  applyShift('DAY');updateEmpSummary();
}
function loadForm(d,min){
  d=normalize(d);resetFields();
  $('editingId').value=d.id||'';
  $('reportDate').value=d.date||todayStr();
  if(d.assigned)$('assignedBy').value=d.assigned;
  if(d.name)$('userName').value=d.name;
  if(d.hr)$('hrId').value=d.hr;
  if(d.desig)$('userDesig').value=d.desig;
  applyShift(d.shift);
  if($('governmentHolidayDuty'))$('governmentHolidayDuty').checked=!$('shiftOff').checked&&!!(d.governmentHolidayDuty||d.holidayDuty);
  if($('dayNightDuty'))$('dayNightDuty').checked=!$('shiftOff').checked&&!!d.dayNight;
  if(!$('shiftOff').checked){
    if(d.startTime)$('startTime').value=d.startTime;
    if(d.endTime)$('endTime').value=d.endTime;
    const ed=$('endDate');
    if(ed){ed.dataset.manual='';ed.dataset.span='';
      if(d.endDate&&d.endDate!==autoEndDate()){ed.value=d.endDate;ed.dataset.manual='1';ed.dataset.span=String(dayNum(d.endDate)-dayNum($('reportDate').value))}}
    if(d.startTime&&d.endTime)calcOT();else if(d.ot)$('otHours').value=d.ot;
  }
  setRows(d.rows,min);setDirty(false);updateEmpSummary();
}
function openRecord(r){loadForm(r);store.del(DRAFT_KEY);showTab('report')}
function newEntry(force){
  if(!force&&!confirmDiscard())return;
  store.del(DRAFT_KEY);resetFields();setRows([],1);setDirty(false);showTab('report');
}
function newEntryOn(date){      // blank report for a chosen date (used by the OT breakdown + button)
  store.del(DRAFT_KEY);resetFields();setRows([],1);
  $('reportDate').value=date;calcOT();setDirty(false);showTab('report');
}
function scheduleDraft(){
  clearTimeout(draftTimer);
  draftTimer=setTimeout(()=>{const d=getFormData();d._editing=$('editingId').value;store.set(DRAFT_KEY,JSON.stringify(d))},600);
}

/* ---------- Save / delete ---------- */
async function saveDataCore(){
  const data=getFormData();
  if(!data.date){toast('Choose a report date first','warn');return}
  if($('otHours').value==='Check shift time'){toast('Please check the shift start/end time.','warn');return}
  const clash=DB.find(r=>r.date===data.date&&r.id!==data.id);
  if(clash){if(!confirm(`A report for ${data.date} already exists. Replace it?`))return;data.id=clash.id}
  data.updatedAt=Date.now();data.updatedBy=currentUser?currentUser.uid:'local';data.schemaVersion=2;
  showLoader('Saving…');
  data.governmentHolidayDuty=!!data.governmentHolidayDuty;
  data.holidayAllowance=data.governmentHolidayDuty?900:0;
  data.dayNight=!!data.dayNight;
  const before=DB.slice();
  const i=DB.findIndex(r=>r.id===data.id);
  if(i>=0)DB[i]=data;else DB.push(data);
  DB.sort(byDate);
  if(!persistLocal()){DB=before;hideLoader();toast('Could not save to device storage. Your previous report was kept; free storage or export a backup, then retry.','error');return}
  $('editingId').value=data.id;setDirty(false);store.del(DRAFT_KEY);saveOk=true;
  const q=readPending();q[String(data.id)]=data;
  if(!writePending(q)){
    if(dbRef&&currentUser){
      try{await Promise.race([dbRef.child(String(data.id)).set(data),timeout(10000,'Cloud write timed out')]);setSync('online');toast('Report saved and synced directly; local queue storage was full.','success');}
      catch(e){setSync('pending');toast('Report is saved locally. Cloud sync is pending; free browser storage and reconnect before switching devices.','warn');}
    } else {setSync('offline');toast('Report saved locally. Cloud queue storage is full; free device storage and sync before switching devices.','warn');}
    hideLoader();refreshData();return;
  }
  if(!dbRef||!currentUser){hideLoader();setSync('offline');toast('Saved locally. Sign in to sync.','warn');return}
  try{await Promise.race([flushPending(),timeout(10000,'Cloud write timed out')]);toast('Report saved and synced','success')}
  catch(e){setSync('pending');toast('Saved on this device. Cloud sync pending.','warn')}
  refreshData();hideLoader();
}
async function saveData(){
  saveOk=false;
  await saveDataCore();
  // opened from the OT breakdown pencil / + button: go back to the sheet after a successful save
  if(saveOk&&otReturn){
    otReturn=false;showTab('dashboard');
    setTimeout(()=>{const c=$('otSheetCard');if(c)c.scrollIntoView({block:'start'})},60);
  }
}
function deleteRecords(ids){
  const recs=DB.filter(r=>ids.includes(r.id));if(!recs.length)return;
  const before=DB.slice();
  DB=DB.filter(r=>!ids.includes(r.id));
  if(!persistLocal()){DB=before;toast('Delete cancelled: device storage could not be updated.','error');return}
  ids.forEach(id=>selected.delete(id));
  addToTrash(recs);
  if(ids.includes($('editingId').value))$('editingId').value='';
  const q=readPending();ids.forEach(id=>q[String(id)]=null);
  if(!writePending(q)){
    if(dbRef&&currentUser)ids.forEach(id=>dbRef.child(String(id)).remove().catch(e=>{console.warn(e);setSync('error')}));
    else toast('Deleted locally, but delete queue could not be saved. Sync before using another device.','warn');
  } else if(dbRef&&currentUser)flushPending().catch(e=>{console.warn(e);setSync('error')});
  undoBuf=recs;refreshData();
  toast(`${recs.length} report${recs.length>1?'s':''} deleted`,'info',{label:'Undo',fn:undoDelete});
}
function undoDelete(){
  if(!undoBuf)return;
  const before=DB.slice();
  undoBuf.forEach(r=>{if(!DB.some(x=>x.id===r.id))DB.push(r)});
  DB.sort(byDate);
  if(!persistLocal()){DB=before;toast('Undo could not be saved. The deleted state remains unchanged on this device.','error');return}
  const q=readPending();undoBuf.forEach(r=>q[String(r.id)]={...r,updatedAt:Date.now(),updatedBy:currentUser?currentUser.uid:'local',schemaVersion:2});
  if(!writePending(q)){if(dbRef&&currentUser)DB.forEach(r=>dbRef.child(String(r.id)).set(r).catch(e=>{console.warn(e);setSync('error')}));else toast('Restored locally, but cloud queue could not be saved. Sync before using another device.','warn');}
  else if(dbRef&&currentUser)flushPending().catch(e=>{console.warn(e);setSync('error')});
  undoBuf=null;refreshData();toast('Reports restored','success');
}

/* ---------- Navigation ---------- */
function navigate(dir){
  const date=$('reportDate').value,cur=$('editingId').value;
  const list=DB.filter(r=>r.id!==cur);
  const t=dir==='prev'?list.filter(r=>r.date<date).pop():list.find(r=>r.date>date);
  if(!t){toast(dir==='prev'?'No earlier report':'No later report','info');return}
  if(!confirmDiscard())return;openRecord(t);
}
/* ---------- History ---------- */
function histRange(){
  let f=$('dateFrom').value,t=$('dateTo').value;
  if(f&&t&&f>t)[f,t]=[t,f];   // tolerate From/To picked in the wrong order
  return [f,t];
}
function filtered(){
  const q=$('hSearch').value.trim().toLowerCase(),sh=$('hShift').value,[f,t]=histRange();
  return DB.filter(r=>{
    if(f&&r.date<f)return false;if(t&&r.date>t)return false;
    if(sh!=='all'&&shiftKind(r.shift)!==sh)return false;
    if(q){const hay=[r.date,r.shift,r.assigned,...(r.rows||[]).flatMap(x=>[x.c,x.s,x.cat,x.w,x.ab,x.t])].join(' ').toLowerCase();if(!hay.includes(q))return false}
    return true;
  }).sort((a,b)=>byDate(b,a));
}
function renderHistory(skeleton){
  const box=$('historyList');
  if(skeleton){box.innerHTML=skeletonHistory();return}
  const list=filtered(),[f,t]=histRange();
  $('sCount').textContent=list.length;
  $('sOt').textContent=fmtOT(list.reduce((n,r)=>n+parseOT(r.ot),0));
  $('sRange').textContent=f&&t?`${f} to ${t}`:f?`From ${f}`:t?`Until ${t}`:'All dates';
  if(!list.length){
    box.innerHTML=`<div class="card empty">
      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
      <p>No reports match. Change the filters or save a report.</p></div>`;
    updateSelUI(list);return;
  }
  box.innerHTML=list.map(r=>{
    const sites=[...new Set((r.rows||[]).map(x=>x.s).filter(Boolean))];
    const n=(r.rows||[]).filter(rowFilled).length;
    const otMins=parseOT(r.ot);
    return `<div class="rec">
      <input type="checkbox" class="chk" data-id="${esc(r.id)}" aria-label="Select report ${esc(r.date)}" ${selected.has(r.id)?'checked':''}>
      <div class="rec-body" data-act="edit" data-id="${esc(r.id)}">
        <div class="rec-title">
          <span>${esc(r.date)}</span>
          <span class="badge b-${shiftKind(r.shift)}">${esc(label(r.shift))}</span>
          <span class="muted" style="font-weight:500">${esc(r.startTime||'--')} to ${esc(r.endTime||'--')}${esc(endSuffix(r))}</span>
          <span class="${otClass(otMins)}" style="font-weight:700">OT ${esc(r.ot||'0 hrs')}</span>
        </div>
        <div class="rec-sub">${n} ${n===1?'activity':'activities'}${sites.length?' · '+esc(sites.slice(0,4).join(', ')):''} · SC head: ${esc(r.assigned)}</div>
      </div>
      <button class="btn btn-ghost btn-sm btn-danger" data-act="del" data-id="${esc(r.id)}">Delete</button>
    </div>`;
  }).join('');
  updateSelUI(list);
}
function updateSelUI(list){
  list=list||filtered();
  const valid=[...selected].filter(id=>DB.some(r=>r.id===id));
  valid.length===selected.size||(selected.clear(),valid.forEach(i=>selected.add(i)));
  const all=list.length>0&&list.every(r=>selected.has(r.id));
  $('selBtn').textContent=all?'Unselect all':'Select all';
  $('delSelBtn').disabled=selected.size===0;
  $('delSelBtn').textContent=selected.size?`Delete selected (${selected.size})`:'Delete selected';
}

/* ---------- Dashboard ---------- */
function initDashboardYears(){
  const years=new Set([String(new Date().getFullYear())]);
  DB.forEach(r=>{if(r.date)years.add(r.date.slice(0,4))});
  const list=[...years].sort().reverse(),select=$('dashYear'),old=select.value;
  select.innerHTML=list.map(y=>`<option value="${esc(y)}">${esc(y)}</option>`).join('');
  if(list.includes(old))select.value=old;
  renderDashboard();
}
function renderDashboard(){
  if(!$('dashStats'))return;
  try{renderOtSheet()}catch(e){console.warn('OT sheet',e)}
  const year=$('dashYear').value||String(new Date().getFullYear());
  const records=DB.filter(r=>r.date&&r.date.startsWith(year+'-'));
  const totalOT=records.reduce((n,r)=>n+parseOT(r.ot),0);
  const day=records.filter(r=>shiftKind(r.shift)==='day').length;
  const night=records.filter(r=>shiftKind(r.shift)==='night').length;
  const leave=records.filter(r=>shiftKind(r.shift)==='leave').length;
  const off=records.filter(r=>shiftKind(r.shift)==='off').length;
  const duty=day+night;
  const activities=records.reduce((n,r)=>n+(r.rows||[]).filter(rowFilled).length,0);
  const avgOT=duty?fmtOT(Math.round(totalOT/duty)):'0 hrs';
  const cards=[
    [records.length,'Total reports'],
    [duty,'Duty days'],
    [`${day} / ${night}`,'Day / Night shifts'],
    [activities,'Activities recorded'],
    [fmtOT(totalOT),'Total overtime','is-key'],
    [avgOT,'Avg OT / duty day'],
    [leave,'Leave days'],
    [off,'Off / holidays']
  ];
  $('dashStats').innerHTML=cards.map(([v,l,c])=>`<div class="stat${c?' '+c:''}"><span>${esc(l)}</span><b>${esc(String(v))}</b></div>`).join('');
  const tag=$('dashYearTag');if(tag)tag.textContent=year;

  /* Monthly overtime bars */
  const monthly=MONTHS.map((name,i)=>{
    const prefix=`${year}-${String(i+1).padStart(2,'0')}`;
    const rows=records.filter(r=>r.date.startsWith(prefix));
    return{name,mins:rows.reduce((n,r)=>n+parseOT(r.ot),0)};
  });
  const max=Math.max(60,...monthly.map(m=>m.mins));
  const curMonth=String(new Date().getMonth()+1).padStart(2,'0');
  const curYear=String(new Date().getFullYear());
  $('dashboardBars').innerHTML=monthly.map((m,i)=>{
    const isCur=year===curYear&&String(i+1).padStart(2,'0')===curMonth;
    return `<div class="bar-col" title="${esc(m.name)}: ${esc(fmtOT(m.mins))}">
      <div class="bar-val">${fmtOTShort(m.mins)}</div>
      <div class="bar${isCur?' bar-current':''}" style="height:${Math.round(m.mins/max*170)}px"></div>
      <div class="bar-lbl">${esc(m.name.slice(0,3))}</div>
    </div>`;
  }).join('');

  /* Recent reports */
  const recent=[...records].sort((a,b)=>byDate(b,a)).slice(0,8);
  $('dashboardRecent').innerHTML=recent.length
    ?recent.map(r=>`<tr>
        <td>${esc(r.date)}</td>
        <td><span class="badge b-${shiftKind(r.shift)}">${esc(label(r.shift||'DAY'))}</span></td>
        <td class="muted">${isOffShift(r.shift)?'—':esc(r.startTime||'--')+' – '+esc(r.endTime||'--')+esc(endSuffix(r))}</td>
        <td><span class="activity-count-chip">${(r.rows||[]).filter(rowFilled).length}</span></td>
        <td class="${otClass(parseOT(r.ot))}" style="font-weight:700">${esc(r.ot||'0 hrs')}</td>
      </tr>`).join('')
    :'<tr><td colspan="5" class="dash-empty">No reports found for '+esc(year)+'</td></tr>';
}

/* ---------- Analytics ---------- */
function initYears(){
  const ys=new Set([String(new Date().getFullYear())]);
  DB.forEach(r=>{if(r.date)ys.add(r.date.slice(0,4))});
  const years=[...ys].sort().reverse(),cur=$('yearSel').value;
  $('yearSel').innerHTML=years.map(y=>`<option>${y}</option>`).join('');
  if(years.includes(cur))$('yearSel').value=cur;
  renderAnalytics();
}
function renderAnalytics(){
  const y=$('yearSel').value||String(new Date().getFullYear());
  const data=MONTHS.map((name,i)=>{
    const p=`${y}-${String(i+1).padStart(2,'0')}`;
    const recs=DB.filter(r=>r.date&&r.date.startsWith(p));
    const o={name,day:0,night:0,leave:0,off:0,mins:0};
    recs.forEach(r=>{o.mins+=parseOT(r.ot);o[shiftKind(r.shift)]++});
    return o;
  });
  const tot=data.reduce((a,m)=>({mins:a.mins+m.mins,duty:a.duty+m.day+m.night,leave:a.leave+m.leave,off:a.off+m.off}),{mins:0,duty:0,leave:0,off:0});
  $('yearStats').innerHTML=[
    [fmtOT(tot.mins),'Total overtime'],
    [tot.duty,'Duty days'],
    [tot.leave,'Leave days'],
    [tot.off,'Off and holidays'],
    [tot.duty?fmtOT(Math.round(tot.mins/tot.duty)):'0 hrs','Average per duty day']
  ].map(([v,l])=>`<div class="stat"><b class="${typeof v==='string'&&v.includes('hrs')?otClass(parseOT(v)):''}">${esc(String(v))}</b><span>${l}</span></div>`).join('');

  const max=Math.max(...data.map(m=>m.mins),60);
  const curMonth=String(new Date().getMonth()+1).padStart(2,'0');
  const curYear=String(new Date().getFullYear());
  $('bars').innerHTML=data.map((m,i)=>{
    const isCur=y===curYear&&String(i+1).padStart(2,'0')===curMonth;
    return `<div class="bar-col" title="${m.name}: ${esc(fmtOT(m.mins))}">
      <div class="bar-val">${fmtOTShort(m.mins)}</div>
      <div class="bar${isCur?' bar-current':''}" style="height:${Math.round(m.mins/max*170)}px"></div>
      <div class="bar-lbl">${m.name.slice(0,3)}</div>
    </div>`;
  }).join('');

  $('monthRows').innerHTML=data.map(m=>`<tr>
    <td>${m.name}</td><td>${m.day}</td><td>${m.night}</td><td>${m.leave}</td><td>${m.off}</td>
    <td><b class="${otClass(m.mins)}">${esc(fmtOT(m.mins))}</b></td>
  </tr>`).join('');
}

function refreshData(){
  workPool=null;
  const sites=new Set();DB.forEach(r=>(r.rows||[]).forEach(x=>{if(x.s)sites.add(x.s)}));
  $('dl-site').innerHTML=[...sites].sort().map(s=>`<option value="${esc(s)}">`).join('');
  if(tab==='dashboard')renderDashboard();
  if(tab==='history')renderHistory();
  if(tab==='analytics')renderAnalytics();
  window.dispatchEvent(new CustomEvent('activity-data-updated'));
}

/* ---------- Report paper (print + PDF) ---------- */
function reportHTML(d){
  d=normalize(d);
  const rows=d.rows.filter(rowFilled);
  const body=(rows.length?rows:[{}]).map((r,i)=>`<tr><td>${rows.length?i+1:''}</td><td>${esc(r.c)}</td><td class="site">${esc(r.s)}</td><td>${esc(r.cat)}</td><td class="l">${esc(r.w)}</td><td>${esc(r.ab)}</td><td>${esc(r.t)}</td></tr>`).join('');
  return `<div class="rp">
    <h1>DHANMONDI SC</h1><div class="sub">Daily Activity Report</div>
    <div class="meta">
      <div>SC Head: ${esc(d.assigned)}<br>Name: ${esc(d.name||DEFAULTS.name)}<br>HR ID: ${esc(d.hr)}<br>Designation: ${esc(d.desig||DEFAULTS.desig)}</div>
      <div>Date: ${esc(d.date)}<br>From: ${esc(d.startTime)} To: ${esc(d.endTime)}${esc(endSuffix(d))}<br>OT of the day: <span class="red">${esc(d.ot||'0 hrs')}</span><br>Shift: <span class="${isOffShift(d.shift)?'amber':''}">${esc(label(d.shift))}</span></div>
    </div>
    <table><thead><tr><th style="width:4%">SL</th><th style="width:12%">Client</th><th style="width:12%">Site code</th><th style="width:12%">Category</th><th style="width:34%">Activity details</th><th style="width:13%">Assigned by</th><th style="width:13%">Team / person</th></tr></thead><tbody>${body}</tbody></table>
    <div class="sign"><div>SUBMITTED BY</div><div>CHECKED BY</div><div>RECEIVED BY</div></div>
  </div>`;
}
function getTargets(){
  if(tab==='history'){
    const list=DB.filter(r=>selected.has(r.id)).sort(byDate);
    if(!list.length){toast('Select one or more reports in History first','warn');return null}
    return list;
  }
  const d=getFormData();
  if(!d.date){toast('Choose a report date first','warn');return null}
  return [d];
}
function printReports(){
  const list=getTargets();if(!list)return;
  $('printRoot').innerHTML=list.map(reportHTML).join('');
  setTimeout(()=>window.print(),300);
}
window.addEventListener('afterprint',()=>{$('printRoot').innerHTML=''});

async function exportPDF(){
  const list=getTargets();if(!list)return;
  if(!window.jspdf||!window.html2canvas){toast('PDF tools failed to load.','error');return}
  showLoader('Creating PDF…');
  const host=document.createElement('div');
  host.style.cssText='position:fixed;left:-10000px;top:0;background:var(--surface)';
  document.body.appendChild(host);
  try{
    const pdf=new window.jspdf.jsPDF({orientation:'landscape',unit:'mm',format:'a4'});
    for(let i=0;i<list.length;i++){
      host.innerHTML=reportHTML(list[i]);
      const canvas=await html2canvas(host.firstElementChild,{scale:2,backgroundColor:getComputedStyle(document.documentElement).getPropertyValue('--surface').trim()});
      let w=297,h=canvas.height*297/canvas.width;
      if(h>210){h=210;w=canvas.width*210/canvas.height}
      if(i>0)pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg',0.95),'JPEG',(297-w)/2,0,w,h);
    }
    const a=list[0].date,b=list[list.length-1].date;
    pdf.save(list.length>1?`Activity_Report_${a}_to_${b}.pdf`:`Activity_Report_${a}.pdf`);
  }catch(e){toast('PDF failed: '+e.message,'error')}
  host.remove();hideLoader();
}

/* ---------- Excel / JSON ---------- */
const XL_HEAD=["SL","Date","Shift","In Time","Out Time","OT","Client","Site Code","Category","Activity Details","Assigned By","Team/Person","Name","HR ID","SC Head","Designation"];
function download(blob,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
function exportExcel(){
  const list=getTargets();if(!list)return;
  if(!window.XLSX){toast('Excel tools failed to load.','error');return}
  const out=[XL_HEAD];let sl=1;
  list.forEach(d=>{
    const rows=normalize(d).rows.filter(rowFilled);
    (rows.length?rows:[{}]).forEach(r=>{
      out.push([sl++,d.date,d.shift,d.startTime||'',d.endTime||'',d.ot||'',r.c||'',r.s||'',r.cat||'',r.w||'',r.ab||'',r.t||'',d.name||'',d.hr||'',d.assigned||'',d.desig||'']);
    });
  });
  const ws=XLSX.utils.aoa_to_sheet(out);
  ws['!cols']=[5,12,16,9,9,12,22,14,20,50,20,20,20,8,20,16].map(wch=>({wch}));
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Activity Report');
  XLSX.writeFile(wb,`Activity_Backup_Report_${todayStr()}.xlsx`);
}
function exportJSON(){
  const financePayload=window.exportPersonalFinanceBackup?window.exportPersonalFinanceBackup():parseJSON(store.get('personal_finance_v1'),null);
  const bundle={backupType:'activity-tracker-full-backup',backupVersion:2,createdAt:new Date().toISOString(),reports:DB,personalFinance:financePayload};
  download(new Blob([JSON.stringify(bundle,null,2)],{type:'application/json'}),`activity_backup_${todayStr()}.json`);
  toast(`Backed up ${DB.length} reports${bundle.personalFinance?' plus personal finance records':''}`,'success');
}
function normDate(v){
  if(typeof v==='number')return new Date(Math.round((v-25569)*86400000)).toISOString().split('T')[0];
  const s=String(v||'').trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s)?s.slice(0,10):'';
}
async function importRecords(list){
  const updates={};let n=0,seq=0;
  const before=DB.slice();
  list.forEach(raw=>{
    if(!raw||!raw.date)return;
    const r=normalize(JSON.parse(JSON.stringify(raw)));
    const ex=DB.find(x=>x.date===r.date);
    let id=ex?ex.id:(r.id?String(r.id):'');
    if(!id||DB.some(x=>x.id===id&&x.date!==r.date))id=Date.now().toString()+(1000+seq++);
    r.id=id;
    const i=DB.findIndex(x=>x.id===id);
    if(i>=0)DB[i]=r;else DB.push(r);
    updates[id]=r;n++;
  });
  DB.sort(byDate);
  if(!persistLocal()){DB=before;toast('Restore cancelled: could not write the restored reports to device storage. Existing data was retained.','error');return 0}
  refreshData();
  if(dbRef&&currentUser&&n){
    const q=readPending();Object.entries(updates).forEach(([id,r])=>q[id]=r);
    try{
      if(writePending(q))await Promise.race([flushPending(),timeout(15000)]);
      else await Promise.race([dbRef.update(updates),timeout(15000)]);
    }catch(e){toast('Reports restored locally; cloud sync is pending. Use Sync from cloud when online.','warn')}
  }
  return n;
}
function recordsFromSheet(rows){
  const H=(rows[0]||[]).map(h=>String(h||'').trim().toLowerCase());
  const col=(names,fb)=>{for(const n of names){const i=H.indexOf(n);if(i>=0)return i}return fb};
  const ix={date:col(['date'],1),shift:col(['shift'],2),inT:col(['in time'],3),outT:col(['out time'],4),ot:col(['ot'],5),c:col(['client'],6),s:col(['site code'],7),cat:col(['category'],8),w:col(['activity details'],9),ab:col(['assigned by'],10),t:col(['team/person','remarks'],11),name:col(['name'],-1),hr:col(['hr id'],-1),head:col(['sc head'],-1),desig:col(['designation'],-1)};
  const g=(row,i)=>i>=0&&row[i]!=null?String(row[i]).trim():'';
  const grouped={};
  for(let i=1;i<rows.length;i++){
    const row=rows[i];if(!row||!row.length)continue;
    const date=normDate(row[ix.date]);if(!date)continue;
    const d=grouped[date]||(grouped[date]={date,shift:g(row,ix.shift)||'DAY',startTime:g(row,ix.inT)||'09:00',endTime:g(row,ix.outT)||'18:00',ot:g(row,ix.ot)||'0 hrs',hr:g(row,ix.hr)||DEFAULTS.hr,assigned:g(row,ix.head)||DEFAULTS.assigned,name:g(row,ix.name)||DEFAULTS.name,desig:g(row,ix.desig)||DEFAULTS.desig,rows:[]});
    const r={c:g(row,ix.c),s:g(row,ix.s),cat:g(row,ix.cat),w:g(row,ix.w),ab:g(row,ix.ab),t:g(row,ix.t)};
    if(rowFilled(r))d.rows.push(r);
  }
  return Object.values(grouped);
}
function handleRestore(e){
  const file=e.target.files[0];e.target.value='';if(!file)return;
  showLoader('Restoring…');
  const reader=new FileReader();
  const isJson=/\.json$/i.test(file.name);
  reader.onload=async ev=>{
    try{
      let list;
      let financePayload=null;
      if(isJson){
        const parsed=parseJSON(ev.target.result,null);
        if(Array.isArray(parsed))list=parsed; // legacy report-only backups remain supported
        else if(parsed&&Array.isArray(parsed.reports)){list=parsed.reports;financePayload=parsed.personalFinance||null}
        else throw new Error('Invalid backup file');
      } else {const wb=XLSX.read(new Uint8Array(ev.target.result),{type:'array'});list=recordsFromSheet(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:false}))}
      if(!list.length&&!financePayload)throw new Error('No reports or finance records found in this file');
      const n=list.length?await importRecords(list):0;
      if(financePayload&&window.importPersonalFinanceBackup){const financeOk=window.importPersonalFinanceBackup(financePayload);if(!financeOk)toast('Reports restored, but personal finance records could not be stored. Export current data and check device storage.','warn')}
      toast(`Restored ${n} report${n===1?'':'s'}${financePayload?' and personal finance records':''}`,'success');showTab(n?'history':'money');
    }catch(err){toast('Restore failed: '+err.message,'error')}
    hideLoader();
  };
  isJson?reader.readAsText(file):reader.readAsArrayBuffer(file);
}
async function syncNow(){
  if(!dbRef||!currentUser){toast('Sign in and configure Firebase to sync.','warn');return}
  showLoader('Syncing…');
  try{
    await flushPending();
    const snap=await Promise.race([dbRef.once('value'),timeout(10000,'Cloud request timed out')]);
    const cloud=snap.val()?Object.values(snap.val()).filter(Boolean).map(normalize):[];
    const local=parseJSON(store.get(DB_KEY),[]);
    if(!cloud.length&&local.length){
      const q=readPending();local.forEach(r=>q[String(r.id)]={...r,updatedAt:r.updatedAt||Date.now(),updatedBy:currentUser.uid,schemaVersion:2});
      if(writePending(q))await flushPending();else await dbRef.update(rowsObject(local));
    }
    else{
      const before=DB;
      DB=mergeInitialRows(local,cloud);
      if(!persistLocal()){DB=before;throw new Error('Local storage write failed; existing local reports retained')}
      await dbRef.update(rowsObject(DB));
    }
    refreshData();setSync('online');toast(`Sync complete: ${DB.length} reports`,'success');
  }catch(e){console.warn(e);setSync('error');toast('Sync failed. Local reports preserved.','warn')}
  hideLoader();
}

/* ---------- Events ---------- */
const actions={
  tab:b=>{otReturn=false;if(b.dataset.tab!==tab)showTab(b.dataset.tab)},
  new:()=>{otReturn=false;newEntry()},save:saveData,
  prev:()=>navigate('prev'),next:()=>navigate('next'),
  'add-row':()=>{addRow({},true);setDirty(true);scheduleDraft()},
  'copy-row':b=>{
    const src=b.closest('.entry');if(!src)return;
    const copy=addRow(readEntry(src),false,src);if(!copy)return;
    const site=copy.querySelector('.site');site.focus();site.select();
    setDirty(true);scheduleDraft();toast('Activity copied','success');
  },
  'remove-row':b=>{
    if(document.querySelectorAll('.entry').length<=1){toast('A report needs at least one activity box','info');return}
    b.closest('.entry').remove();renumber();setDirty(true);scheduleDraft();
  },
  edit:b=>{const r=DB.find(x=>x.id===b.dataset.id);if(r&&confirmDiscard())openRecord(r)},
  del:b=>{if(confirm('Delete this report?'))deleteRecords([b.dataset.id])},
  'del-selected':()=>{if(selected.size&&confirm(`Delete ${selected.size} selected report(s)?`))deleteRecords([...selected])},
  'select-all':()=>{const list=filtered(),all=list.every(r=>selected.has(r.id));list.forEach(r=>all?selected.delete(r.id):selected.add(r.id));renderHistory()},
  'reset-filters':()=>{['hSearch','dateFrom','dateTo'].forEach(i=>$(i).value='');$('hShift').value='all';renderHistory()},
  pdf:exportPDF,excel:exportExcel,print:printReports,
  'json-backup':exportJSON,restore:()=>$('restoreInput').click(),sync:syncNow,'wipe-all':wipeAllData,
  bin:()=>openBin(),
  signout:()=>$('signOutBtn').click(),
  'ot-print':()=>printOtSheet(),
  'ot-edit':b=>{const r=DB.find(x=>x.date===b.dataset.date);if(!r){toast('Report not found for '+b.dataset.date,'warn');return}if(!confirmDiscard())return;openRecord(r);otReturn=true},
  'ot-add':b=>{if(!confirmDiscard())return;newEntryOn(b.dataset.date);otReturn=true},
  'ot-copy':b=>otCopyDay(b.dataset.date),
  'ot-prev-month':()=>otShiftMonth(-1),'ot-next-month':()=>otShiftMonth(1),
  more:()=>{const s=$('moreSheet');if(s)s.hidden=false},'more-close':()=>{const s=$('moreSheet');if(s)s.hidden=true},
  'tg-push':()=>pushTelegram(),'tg-set':()=>telegramSettings(),
  'bk-excel':exportExcel,'bk-json':exportJSON,
  'rs-excel':()=>{const i=$('restoreInput');i.accept='.xlsx,.xls';i.click()},
  'rs-json':()=>{const i=$('restoreInput');i.accept='.json';i.click()},
  theme:b=>window.ReportProTheme?.toggleMenu(b)
};
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]');
  if(b&&actions[b.dataset.act]){closePops();if(b.dataset.act!=='more'){const ms=$('moreSheet');if(ms)ms.hidden=true}actions[b.dataset.act](b,e);return}
  closePops(e.target.closest('.hdr-pop'));
});
$('historyList').addEventListener('change',e=>{
  if(e.target.classList.contains('chk')){e.target.checked?selected.add(e.target.dataset.id):selected.delete(e.target.dataset.id);updateSelUI()}
});
// Wrapped on purpose: passing renderHistory directly handed it the event object,
// which it read as "show skeleton" and the list never refreshed until the tab was reopened.
['hSearch','hShift','dateFrom','dateTo'].forEach(id=>['input','change','search'].forEach(ev=>$(id).addEventListener(ev,()=>renderHistory())));
$('yearSel').addEventListener('change',renderAnalytics);
$('dashYear').addEventListener('change',()=>{renderDashboard();if(window.renderPersonalDashboard)window.renderPersonalDashboard()});
$('restoreInput').addEventListener('change',handleRestore);
$('gotoDate').addEventListener('change',e=>{
  const d=e.target.value;e.target.value='';if(!d)return;
  const r=DB.find(x=>x.date===d);
  if(!r){toast(`No report saved for ${d}`,'info');return}
  if(confirmDiscard())openRecord(r);
});
const form=$('reportForm');
$('governmentHolidayDuty')?.addEventListener('change',calcOT);
['input','change'].forEach(ev=>form.addEventListener(ev,e=>{
  const id=e.target.id;
  if(id==='endDate'){const ed=e.target,auto=autoEndDate();
    if(ed.value&&ed.value!==auto){ed.dataset.manual='1';ed.dataset.span=String(dayNum(ed.value)-dayNum($('reportDate').value))}
    else{ed.dataset.manual='';ed.dataset.span=''}}
  if(id==='reportDate'){const ed=$('endDate');
    if(ed&&ed.dataset.manual==='1'&&e.target.value&&ed.dataset.span)ed.value=numToDate(dayNum(e.target.value)+Number(ed.dataset.span))}
  if(id==='startTime'||id==='endTime'||id==='reportDate'||id==='endDate'||id==='governmentHolidayDuty')calcOT();
  if(e.target.name==='shift')syncShiftUI();
  setDirty(true);scheduleDraft();
}));
form.addEventListener('focusout',e=>{if(e.target.classList.contains('site'))e.target.value=e.target.value.trim().toUpperCase()});
const entriesBox=$('entries');
entriesBox.addEventListener('input',e=>{if(!sugMute&&e.target.classList.contains('work'))openSuggest(e.target.closest('.entry'))});
entriesBox.addEventListener('focusin',e=>{if(e.target.classList.contains('work'))openSuggest(e.target.closest('.entry'))});
const CMB_SEL='.client,.site,.assignBy,.team';
entriesBox.addEventListener('focusin',e=>{const t=e.target;if(t.matches&&t.matches(CMB_SEL))cmbOpen(t);else cmbClose()});
entriesBox.addEventListener('input',e=>{const t=e.target;if(!cmbMute&&t.matches&&t.matches(CMB_SEL))cmbOpen(t)});
entriesBox.addEventListener('focusout',e=>{const t=e.target;if(t.matches&&t.matches(CMB_SEL))setTimeout(()=>{if(cmbInput===t&&document.activeElement!==t)cmbClose()},150)});
entriesBox.addEventListener('keydown',e=>{if(e.key==='Escape'&&cmbBox){e.preventDefault();cmbClose()}});
entriesBox.addEventListener('focusout',e=>{
  if(!e.target.classList.contains('work'))return;
  const ent=e.target.closest('.entry'),ta=e.target;
  setTimeout(()=>{if(sugEntry===ent&&document.activeElement!==ta)closeSuggest()},120);
});
entriesBox.addEventListener('keydown',e=>{
  if(!sugBox||!e.target.classList.contains('work'))return;
  const n=sugList.length;
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();
    const down=e.key==='ArrowDown';
    setSugActive(sugIdx<0?(down?0:n-1):(sugIdx+(down?1:-1)+n)%n);
  }else if(e.key==='Enter'&&sugIdx>=0){e.preventDefault();applySuggestion(sugIdx)}
  else if(e.key==='Escape'){e.preventDefault();closeSuggest()}
});
// mousedown keeps the textarea focused; click applies the choice (also works for taps)
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'&&tab==='report'){e.preventDefault();saveData()}
});

/* ---------- Init and authentication ---------- */
function init(){
  if(appInitialized){startCloud();return}
  appInitialized=true;
  window.ReportProTheme?.applySaved();
  const opts=a=>a.map(x=>`<option value="${esc(x)}">`).join('');
  $('dl-client').innerHTML=opts(CLIENTS);$('dl-assign').innerHTML=opts(ASSIGN);$('dl-team').innerHTML=opts(TEAM);
  refreshData();showTab('dashboard');initDashboardYears();
  const draft=parseJSON(store.get(DRAFT_KEY),null);
  if(draft&&draft.date){draft.id=draft._editing||'';loadForm(draft);setDirty(true);toast('Restored your unsaved draft','info')}
  else newEntry(true);
  startCloud();
}
function showAuthError(message){$('authError').textContent=message||''}
function bootAuthenticatedUser(user){
  currentUser=user;
  window.currentActivityUid=user.uid;
  window.dispatchEvent(new CustomEvent('activity-auth-changed',{detail:{uid:user.uid}}));
  $('authGate').hidden=true;$('app').hidden=false;
  $('currentUser').textContent=user.email||user.uid;$('currentUser').title=user.email||user.uid;
  if(appInitialized)startCloud();else init();
}
function bootSignedOut(){stopCloud();window.currentActivityUid=null;window.dispatchEvent(new CustomEvent('activity-auth-changed',{detail:{uid:null}}));currentUser=null;$('app').hidden=true;$('authGate').hidden=false;setSync('offline')}
$('loginForm').addEventListener('submit',async e=>{
  e.preventDefault();showAuthError('');
  if(!firebaseReady||!auth){showAuthError('Setup required: configure Firebase and enable Email/Password sign-in.');return}
  $('loginBtn').disabled=true;$('loginBtn').textContent='Signing in…';
  try{await auth.signInWithEmailAndPassword($('loginEmail').value.trim(),$('loginPassword').value)}
  catch(err){showAuthError(err.code==='auth/invalid-credential'||err.code==='auth/wrong-password'?'Email or password is incorrect.':err.message)}
  finally{$('loginBtn').disabled=false;$('loginBtn').textContent='Sign in'}
});
$('resetPasswordBtn').addEventListener('click',async()=>{
  showAuthError('');if(!firebaseReady||!auth){showAuthError('Configure Firebase first.');return}
  const email=$('loginEmail').value.trim();if(!email){showAuthError('Enter your work email first.');return}
  try{await auth.sendPasswordResetEmail(email);showAuthError('Password reset email sent if the account exists.')}catch(err){showAuthError(err.message)}
});
/* ---------- OT breakdown: monthly sheet in the office "OT and Attendance Report" layout ---------- */
function otMonths(){return['January','February','March','April','May','June','July','August','September','October','November','December']}
function otDays(){return['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']}
function otHM(min){min=Math.max(0,Math.round(min||0));return Math.floor(min/60)+':'+String(min%60).padStart(2,'0')}
function otT12(t){
  if(!t||!/^\d{1,2}:\d{2}$/.test(t))return '—';
  const p=t.split(':').map(Number),ap=p[0]>=12?'pm':'am';
  return (p[0]%12||12)+':'+String(p[1]).padStart(2,'0')+' '+ap;
}
function otShortDate(ds){return +ds.slice(8)+'-'+otMonths()[+ds.slice(5,7)-1].slice(0,3)}
function otSheetModel(ym){
  const p=ym.split('-').map(Number),Y=p[0],M=p[1],n=new Date(Y,M,0).getDate(),days=[];
  for(let d=1;d<=n;d++)days.push({date:ym+'-'+String(d).padStart(2,'0'),segs:[],ot:0,hasOT:false,off:'',notes:[],cum:0,own:false,rec:false,src:''});
  const at=ds=>days.find(x=>x.date===ds);
  DB.forEach(r=>{
    if(!r||!r.date)return;
    const row=at(r.date);
    if(row)row.rec=true;      // any report (duty or off) exists on this date
    if(isOffShift(r.shift)){if(row)row.off=label(r.shift);return}
    const multi=!!(r.endDate&&r.endDate>r.date&&r.dayNight),ot=parseOT(r.ot);   // carries to next day ONLY when Day+Night is ticked; otherwise whole duty + OT stay on the start date
    if(row){
      row.own=true;
      row.segs.push({from:otT12(r.startTime),to:multi?'—':otT12(r.endTime)});
      if(multi)row.notes.push('Continues next day');else{row.ot+=ot;row.hasOT=true;if(r.endDate&&r.endDate>r.date)row.notes.push('Duty till '+otShortDate(r.endDate))}
      if(r.dayNight)row.notes.push('Day+Night duty');
      if(r.governmentHolidayDuty||r.holidayDuty)row.notes.push('Government holiday duty');
    }
    if(multi){      // like the paper sheet: To time and OT are written on the day the duty ends
      const e=at(r.endDate);
      if(e){e.segs.push({from:'—',to:otT12(r.endTime)});e.ot+=ot;e.hasOT=true;e.notes.push('Duty from '+otShortDate(r.date));if(!e.src)e.src=r.date}
    }
  });
  let cum=0,duty=0,off=0;
  days.forEach(d=>{if(d.hasOT){cum+=d.ot;d.cum=cum}if(d.own)duty++;if(d.off)off++});
  return {days,total:cum,duty,off,Y,M};
}
function otCells(d){
  const wd=otDays()[new Date(Date.UTC(+d.date.slice(0,4),+d.date.slice(5,7)-1,+d.date.slice(8))).getUTCDay()];
  return {
    date:(+d.date.slice(8))+'-'+otMonths()[+d.date.slice(5,7)-1].slice(0,3)+'-'+d.date.slice(2,4),
    day:wd,
    from:d.segs.length?d.segs.map(s=>esc(s.from)).join('<br>'):'',
    to:d.segs.length?d.segs.map(s=>esc(s.to)).join('<br>'):'',
    ot:d.hasOT?otHM(d.ot):(d.segs.length?'—':''),
    cum:d.hasOT?otHM(d.cum):'',
    notes:d.notes.join(', ')
  };
}
function renderOtSheet(){
  const tbl=$('otSheetTable'),mi=$('otSheetMonth');if(!tbl||!mi)return;
  if(!mi.value)mi.value=todayStr().slice(0,7);
  const m=otSheetModel(mi.value);
  const body=m.days.map(d=>{
    const c=otCells(d);
    const cd=otCopyDate(d);
    return '<tr'+(d.off?' class="ot-offrow"':'')+(cd?' data-copy="'+esc(cd)+'"':'')+'><td>'+esc(c.date)+'<span class="ot-wd">'+esc(c.day.slice(0,3))+'</span></td><td class="ot-dcol">'+esc(c.day)+'</td>'+
      (d.off?'<td colspan="2" class="ot-off">'+esc(d.off)+'</td>':'<td>'+c.from+'</td><td>'+c.to+'</td>')+
      '<td><b>'+esc(c.ot)+'</b></td><td>'+esc(c.cum)+'</td><td class="l">'+esc(c.notes)+'</td><td class="ot-act">'+otActBtn(d,c)+'</td></tr>';
  }).join('');
  tbl.innerHTML='<thead><tr><th>Date</th><th class="ot-dcol">Day</th><th>From</th><th>To</th><th>OT of the day</th><th>Cumulative OT</th><th>Remarks</th><th class="ot-act"><span class="sr-only">Edit</span></th></tr></thead><tbody>'+body+
    '</tbody><tfoot><tr><td colspan="4" class="l">Total · '+m.duty+' duty day'+(m.duty===1?'':'s')+' · '+m.off+' off / leave</td><td colspan="2"><b>'+otHM(m.total)+' hrs</b></td><td></td><td class="ot-act"></td></tr></tfoot>';
}
function otActBtn(d,c){
  const svg={copy:'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',edit:'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',add:'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'};
  const mk=(kind,date,label)=>'<button type="button" class="ot-btn'+(kind==='add'?' ot-add':'')+'" data-act="ot-'+kind+'" data-date="'+esc(date)+'" aria-label="'+esc(label)+'" title="'+esc(label)+'">'+svg[kind]+'</button>';
  const cd=otCopyDate(d),cp=cd?mk('copy',cd,'Copy activities · '+otShortDate(cd)):'';
  if(d.rec)return mk('edit',d.date,'Edit report · '+c.date)+cp;
  if(d.src)return mk('edit',d.src,'Edit duty from '+otShortDate(d.src))+cp;
  return mk('add',d.date,'Add report · '+c.date);
}
function otCopyDate(d){return (d.rec&&!d.off)?d.date:((!d.rec&&d.src)?d.src:'')}   // which record's activities this row copies
function otActivitiesText(r){
  const clean=v=>String(v==null?'':v).trim();
  const rows=(Array.isArray(r.rows)?r.rows:[]).filter(x=>x&&(clean(x.c)||clean(x.s)||clean(x.cat)||clean(x.w)));
  if(!rows.length)return '';
  return 'Activities:\n'+rows.map((x,i)=>{
    const head=[x.c,x.s,x.cat].map(clean).filter(Boolean).join(' · ');
    const w=clean(x.w);
    return (i+1)+'. '+head+(w?'\n   Work: '+w:'');
  }).join('\n');
}
async function copyText(t){
  try{if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(t);return true}}catch(e){}
  try{
    const a=document.createElement('textarea');a.value=t;a.setAttribute('readonly','');
    a.style.cssText='position:fixed;top:0;left:0;opacity:0';document.body.appendChild(a);
    a.select();a.setSelectionRange(0,t.length);const ok=document.execCommand('copy');a.remove();return ok;
  }catch(e){return false}
}
async function otCopyDay(date){
  const r=DB.find(x=>x.date===date);
  if(!r){toast('Report not found for '+date,'warn');return}
  const t=otActivitiesText(r);
  if(!t){toast('No activities to copy for '+otShortDate(date),'info');return}
  if(await copyText(t))toast('Activities copied · '+otShortDate(date),'success');
  else toast('Copy failed: the browser blocked clipboard access','error');
}
// phone / tablet: press and hold a row (~0.6s) to copy its activities. Mouse users use the copy icon.
(function(){
  const tbl=$('otSheetTable');if(!tbl)return;
  let timer=0,sx=0,sy=0,fired=false;
  const clear=()=>{clearTimeout(timer);timer=0};
  tbl.addEventListener('pointerdown',e=>{
    fired=false;
    if(e.pointerType==='mouse'||e.target.closest('button'))return;
    const tr=e.target.closest('tr[data-copy]');if(!tr)return;
    sx=e.clientX;sy=e.clientY;clear();
    timer=setTimeout(()=>{timer=0;fired=true;try{if(navigator.vibrate)navigator.vibrate(30)}catch(_){}otCopyDay(tr.dataset.copy)},600);
  });
  tbl.addEventListener('pointermove',e=>{if(timer&&(Math.abs(e.clientX-sx)>10||Math.abs(e.clientY-sy)>10))clear()});
  ['pointerup','pointercancel','pointerleave'].forEach(ev=>tbl.addEventListener(ev,clear));
  tbl.addEventListener('contextmenu',e=>{if(fired||timer)e.preventDefault()});
})();
function otShiftMonth(n){
  const mi=$('otSheetMonth');if(!mi)return;
  const p=(mi.value||todayStr().slice(0,7)).split('-').map(Number),t=new Date(p[0],p[1]-1+n,1);
  mi.value=t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0');renderOtSheet();
}
function sheetInfo(){
  const s=parseJSON(store.get('reportpro_sheet_v1'),{})||{};
  return {company:s.company||'Resources & Solutions Limited (RSL)',mobile:s.mobile||'',dept:s.dept||'',loc:s.loc||''};
}
function printOtSheet(){
  const mi=$('otSheetMonth');if(!mi||!mi.value){toast('Choose a month first','warn');return}
  const m=otSheetModel(mi.value),info=sheetInfo(),v=id=>esc(($(id)&&$(id).value)||'');
  const rows=m.days.map(d=>{
    const c=otCells(d);
    return '<tr><td>'+esc(c.date)+'</td><td class="l">'+esc(c.day)+'</td>'+
      (d.off?'<td colspan="2" class="off">'+esc(d.off)+'</td>':'<td>'+c.from+'</td><td>'+c.to+'</td>')+
      '<td>'+esc(c.ot)+'</td><td>'+esc(c.cum)+'</td><td></td><td></td><td></td><td class="l">'+esc(c.notes)+'</td></tr>';
  }).join('');
  $('printRoot').innerHTML='<div class="otp"><h1>Overtime (OT) and Attendance Report</h1><div class="otp-co">'+esc(info.company)+'</div><div class="otp-mo">Month of '+otMonths()[m.M-1]+'-'+m.Y+'</div>'+
    '<table class="otp-info"><tr><th>Name</th><td>'+v('userName')+'</td><th>Mobile No</th><td>'+esc(info.mobile)+'</td></tr>'+
    '<tr><th>HR ID</th><td>'+v('hrId')+'</td><th>Department</th><td>'+esc(info.dept)+'</td></tr>'+
    '<tr><th>Designation</th><td>'+v('userDesig')+'</td><th>Work location</th><td>'+esc(info.loc)+'</td></tr></table>'+
    '<table class="otp-t"><colgroup><col style="width:17mm"><col style="width:21mm"><col style="width:17mm"><col style="width:17mm"><col style="width:14mm"><col style="width:18mm"><col style="width:23mm"><col style="width:27mm"><col style="width:22mm"><col style="width:22mm"></colgroup><thead><tr><th rowspan="2">Date</th><th rowspan="2">Day</th><th colspan="2">Time</th><th rowspan="2">OT of the day</th><th rowspan="2">Cumulative OT hours</th><th rowspan="2">Employee Signature</th><th rowspan="2">Certified by Authorized Person</th><th rowspan="2">Certified by SC Head</th><th rowspan="2">Remarks</th></tr><tr><th>From</th><th>To</th></tr></thead><tbody>'+rows+
    '</tbody><tfoot><tr><td colspan="4" class="l">Total OT</td><td colspan="2">'+otHM(m.total)+'</td><td colspan="4"></td></tr></tfoot></table></div>';
  let st=document.getElementById('otPageStyle');
  if(!st){st=document.createElement('style');st.id='otPageStyle';document.head.appendChild(st)}
  st.textContent='@page{size:A4 portrait;margin:0}';
  setTimeout(()=>window.print(),300);
}
window.addEventListener('afterprint',()=>{const st=document.getElementById('otPageStyle');if(st)st.remove()});
(function(){
  const mi=$('otSheetMonth');if(!mi)return;
  mi.value=todayStr().slice(0,7);
  mi.addEventListener('change',renderOtSheet);
  const map={shCompany:'company',shMobile:'mobile',shDept:'dept',shLoc:'loc'};
  const s=parseJSON(store.get('reportpro_sheet_v1'),{})||{};
  Object.keys(map).forEach(id=>{
    const el=$(id);if(!el)return;
    el.value=s[map[id]]||'';
    el.addEventListener('input',()=>{s[map[id]]=el.value.trim();store.set('reportpro_sheet_v1',JSON.stringify(s))});
  });
})();

/* ---------- Custom dropdowns: replaces the native <select> picker (it turns the screen black in some phone WebViews) ---------- */
(function(){
  const map=new WeakMap();
  let box=null,cur=null;
  const optText=s=>{const o=s.options[s.selectedIndex];return o?o.textContent.trim():''};
  function sync(s){
    const b=map.get(s);if(!b)return;
    b.querySelector('.cs-label').textContent=optText(s)||'Select';
    b.disabled=s.disabled;b.hidden=s.hidden;
  }
  function closeSel(){if(box){box.remove();box=null}cur=null}
  function pick(i){
    const s=cur;if(!s)return;
    s.selectedIndex=i;
    s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}));
    sync(s);closeSel();
  }
  function openSel(s,b){
    if(box&&cur===s){closeSel();return}
    closeSel();cmbClose();closeSuggest();
    cur=s;
    box=document.createElement('div');box.className='suggest-pop sel-pop';box.setAttribute('role','listbox');
    box.innerHTML=[...s.options].map((o,i)=>'<div class="suggest-item sel-item'+(i===s.selectedIndex?' on':'')+(o.disabled?' dis':'')+'" role="option" data-i="'+i+'"><span class="suggest-text">'+esc(o.textContent.trim()||'—')+'</span></div>').join('');
    box.addEventListener('mousedown',e=>e.preventDefault());
    box.addEventListener('click',e=>{const it=e.target.closest('.sel-item');if(it&&!it.classList.contains('dis'))pick(Number(it.dataset.i))});
    document.body.appendChild(box);
    placePop(box,b);
    const on=box.querySelector('.on');if(on)on.scrollIntoView({block:'nearest'});
  }
  function enhance(s){
    if(s.multiple||map.has(s)||s.closest('#printRoot'))return;
    const b=document.createElement('button');
    b.type='button';b.className='cs-btn';
    b.innerHTML='<span class="cs-label"></span><span class="cs-caret" aria-hidden="true"></span>';
    const al=s.getAttribute('aria-label');if(al)b.setAttribute('aria-label',al);
    s.after(b);s.classList.add('cs-native');map.set(s,b);sync(s);
    new MutationObserver(()=>sync(s)).observe(s,{attributes:true,attributeFilter:['disabled','hidden'],childList:true,subtree:true});
    s.addEventListener('change',()=>sync(s));
    b.addEventListener('click',()=>openSel(s,b));
  }
  // programmatic changes (select.value = ...) keep the visible label in step
  ['value','selectedIndex'].forEach(p=>{
    const d=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,p);
    if(!d||!d.set)return;
    Object.defineProperty(HTMLSelectElement.prototype,p,{get:d.get,set(v){d.set.call(this,v);if(map.has(this))sync(this)},configurable:true,enumerable:d.enumerable});
  });
  const scan=root=>{if(root.matches&&root.matches('select'))enhance(root);if(root.querySelectorAll)root.querySelectorAll('select').forEach(enhance)};
  scan(document);
  new MutationObserver(ms=>ms.forEach(m=>m.addedNodes.forEach(n=>{if(n.nodeType===1)scan(n)}))).observe(document.body,{childList:true,subtree:true});
  document.addEventListener('pointerdown',e=>{
    if(!box)return;
    const b=map.get(cur);
    if(!box.contains(e.target)&&!(b&&b.contains(e.target)))closeSel();
  },true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&box)closeSel()});
  const re=()=>{if(box&&cur&&map.get(cur))placePop(box,map.get(cur))};
  document.addEventListener('scroll',re,true);window.addEventListener('resize',re);
  if(window.visualViewport){window.visualViewport.addEventListener('resize',re);window.visualViewport.addEventListener('scroll',re)}
})();

/* ---------- Every section: its own collapse / expand toggle ---------- */
(function(){
  const KEY='reportpro_collapsed_v1';
  const saved=parseJSON(store.get(KEY),{})||{};
  const viewOf=el=>{const v=el.closest('section[id^="view-"]');return v?v.id.slice(5):''};
  const sk=sec=>sec.dataset.sec?viewOf(sec)+':'+sec.dataset.sec:'';
  const TITLE='h2,h3,.card-title,.form-section-title';
  function headOf(sec){
    const isEntry=sec.classList.contains('entry');
    return [...sec.children].find(c=>c.classList.contains('sec-head-syn')||(isEntry?c.classList.contains('entry-head'):((c.matches(TITLE)||c.querySelector(TITLE))&&!c.querySelector('.entry,table,canvas'))))||null;
  }
  function labelFor(sec){
    const v=sec.closest('section[id^="view-"]');
    const inp=v&&v.querySelector('.sec-panel input[value="'+sec.dataset.sec+'"]');
    const names={activities:'Activities',table:'Duty table',roster:'Expected duty weekdays'},k=sec.dataset.sec||'';
    return (inp&&inp.nextElementSibling&&inp.nextElementSibling.textContent)||names[k]||(k?k.charAt(0).toUpperCase()+k.slice(1):'Section');
  }
  function setState(sec,collapsed){
    sec.classList.toggle('sec-collapsed',collapsed);
    const c=sec.querySelector(':scope>.sec-head .sec-chev');
    if(c){c.setAttribute('aria-expanded',String(!collapsed));c.setAttribute('aria-label',(collapsed?'Expand ':'Collapse ')+'section')}
  }
  function enhance(sec){
    if(sec.closest('#printRoot'))return;
    let head=headOf(sec);
    if(!head){
      if(!sec.dataset.sec)return;
      head=document.createElement('div');head.className='sec-head-syn';
      head.innerHTML='<b>'+esc(labelFor(sec))+'</b>';
      sec.prepend(head);
    }
    head.classList.add('sec-head');
    if(!head.querySelector(':scope>.sec-chev')){
      const b=document.createElement('button');b.type='button';b.className='sec-chev';b.setAttribute('aria-expanded','true');
      b.innerHTML='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
      head.appendChild(b);
    }
    if(sec.dataset.col!=='1'){
      sec.dataset.col='1';
      const k=sk(sec);
      if(k&&saved[k])sec.classList.add('sec-collapsed');
    }
    setState(sec,sec.classList.contains('sec-collapsed'));
  }
  let queued=false;
  function run(){
    queued=false;
    document.querySelectorAll('section[id^="view-"] [data-sec], #entries .entry').forEach(enhance);
  }
  const schedule=()=>{if(!queued){queued=true;requestAnimationFrame(run)}};
  new MutationObserver(schedule).observe(document.getElementById('app')||document.body,{childList:true,subtree:true});
  run();
  document.addEventListener('click',e=>{
    const head=e.target.closest('.sec-head');if(!head)return;
    if(!e.target.closest('.sec-chev')&&e.target.closest('button,input,select,textarea,a,label,summary,.cs-btn'))return;
    const sec=head.parentElement;if(!sec)return;
    const collapsed=!sec.classList.contains('sec-collapsed');
    setState(sec,collapsed);
    const k=sk(sec);if(k){saved[k]=collapsed?1:0;store.set(KEY,JSON.stringify(saved))}
  });
})();

/* ---------- Sections dropdown: choose which detail cards a page shows ---------- */
(function(){
  const KEY='reportpro_sections_v1';
  const CFG={
    dashboard:{items:[['otsheet','OT breakdown'],['payroll','Payroll'],['overtime','Overtime'],['goal','Goal'],['alert','Alert'],['otchart','Annual activity'],['income','Salary-month income']],def:[]},
    report:{items:[['employee','Employee details'],['duty','Duty'],['activities','Activities']],def:['duty','activities']},
    history:{items:[['find','Archive: find reports'],['saved','Saved reports']],def:['saved']},
    analytics:{items:[['monthly','Monthly overtime'],['table','Duty table']],def:['monthly','table']},
    calendar:{items:[['cal','Attendance calendar'],['roster','Expected duty weekdays']],def:['cal']},
    money:{items:[['payout','Salary and OT payout'],['appraisal','Appraisal and rate history']],def:['payout']}
  };
  const saved=parseJSON(store.get(KEY),{})||{};
  const persist=()=>store.set(KEY,JSON.stringify(saved));
  Object.keys(CFG).forEach(name=>{
    const view=$('view-'+name);if(!view)return;
    const cfg=CFG[name],keys=cfg.items.map(i=>i[0]);
    let open=(Array.isArray(saved[name])?saved[name]:cfg.def).filter(k=>keys.includes(k));
    const bar=document.createElement('div');bar.className='sec-bar';
    bar.innerHTML='<button type="button" class="btn sec-btn" aria-expanded="false"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg><span>Sections</span><span class="sec-count"></span></button>';
    if(name!=='dashboard'&&name!=='report'){
      const ab=document.createElement('button');ab.type='button';ab.className='btn btn-primary sec-add';ab.dataset.act='new';ab.textContent='+ Add report';
      bar.prepend(ab);
    }
    const panel=document.createElement('div');panel.className='sec-panel';panel.hidden=true;
    panel.innerHTML='<div class="sec-tools"><button type="button" class="btn btn-sm" data-s="all">Select all</button><button type="button" class="btn btn-sm" data-s="none">Clear</button><span class="sec-spacer"></span><button type="button" class="btn btn-sm btn-primary" data-s="done">Done</button></div><div class="sec-list">'+cfg.items.map(i=>'<label class="sec-row"><input type="checkbox" value="'+i[0]+'"><span>'+i[1]+'</span></label>').join('')+'</div>';
    const empty=document.createElement('p');empty.className='muted sec-empty';empty.textContent='No sections shown. Tap Sections to choose.';
    const top=name==='dashboard'?view.querySelector('.dash-top'):null;
    if(top){const yr=top.querySelector('.dash-year');top.insertBefore(bar,yr||null);top.after(panel);panel.after(empty)}
    else{view.prepend(empty);view.prepend(panel);view.prepend(bar)}
    const btn=bar.querySelector('.sec-btn'),count=bar.querySelector('.sec-count');
    function paint(){
      view.dataset.open=open.join(' ');
      count.textContent=open.length+'/'+keys.length;
      panel.querySelectorAll('input').forEach(c=>{c.checked=open.includes(c.value)});
      empty.hidden=open.length>0;
      saved[name]=open.slice();persist();
    }
    const setPanel=v=>{panel.hidden=!v;btn.setAttribute('aria-expanded',String(v))};
    btn.addEventListener('click',()=>setPanel(panel.hidden));
    panel.addEventListener('change',e=>{
      const c=e.target.closest('input');if(!c)return;
      open=keys.filter(k=>k===c.value?c.checked:open.includes(k));paint();
    });
    panel.addEventListener('click',e=>{
      const b=e.target.closest('[data-s]');if(!b)return;
      if(b.dataset.s==='all')open=keys.slice();
      else if(b.dataset.s==='none')open=[];
      else{setPanel(false);return}
      paint();
    });
    document.addEventListener('click',e=>{if(!panel.hidden&&!panel.contains(e.target)&&!bar.contains(e.target))setPanel(false)});
    paint();
  });
})();

document.addEventListener('keydown',e=>{if(e.key==='Escape'){const ms=$('moreSheet');if(ms&&!ms.hidden)ms.hidden=true}});
/* ---------- Header popups ---------- */
function closePops(except){document.querySelectorAll('.hdr-pop[open]').forEach(d=>{if(d!==except)d.open=false})}

/* ---------- Employee details (collapsed by default) ---------- */
function updateEmpSummary(){
  const s=$('empSummary');if(!s)return;
  const parts=[$('userName').value,$('hrId').value,$('userDesig').value].map(v=>v.trim()).filter(Boolean);
  s.textContent=parts.length?parts.join(' · '):'Not filled';
}
function setEmpOpen(open){
  const f=$('empFields'),b=$('empToggle');if(!f||!b)return;
  f.hidden=!open;b.setAttribute('aria-expanded',String(open));b.textContent=open?'Hide details':'Edit details';
}
(function(){
  const b=$('empToggle'),f=$('empFields');if(!b||!f)return;
  b.addEventListener('click',()=>setEmpOpen(f.hidden));
  f.addEventListener('input',updateEmpSummary);
  updateEmpSummary();
})();

/* ---------- Recycle bin (device-local) ---------- */
const TRASH_KEY='reportpro_trash_v1',TRASH_MAX=300;
function readTrash(){const t=parseJSON(store.get(TRASH_KEY),[]);return Array.isArray(t)?t.filter(r=>r&&r.id):[]}
function writeTrash(t){store.set(TRASH_KEY,JSON.stringify(t.slice(0,TRASH_MAX)));updateBinBadge()}
function updateBinBadge(){const el=$('binCount');if(!el)return;const n=readTrash().length;el.textContent=n?String(n):'';el.hidden=!n}
function addToTrash(recs){
  const ids=new Set(recs.map(r=>r.id)),now=Date.now();
  writeTrash([...recs.map(r=>({...r,deletedAt:now})),...readTrash().filter(r=>!ids.has(r.id))]);
}
function restoreFromBin(ids){
  const t=readTrash();
  const recs=t.filter(r=>ids.includes(r.id)).map(r=>{const c={...r};delete c.deletedAt;return c});
  if(!recs.length)return false;
  const before=DB.slice();
  recs.forEach(r=>{if(!DB.some(x=>x.id===r.id))DB.push(r)});
  DB=cleanDuplicates(DB);DB.sort(byDate);
  if(!persistLocal()){DB=before;toast('Restore failed: device storage is full.','error');return false}
  const q=readPending();
  const kept=recs.filter(r=>DB.some(x=>x.id===r.id));
  kept.forEach(r=>q[String(r.id)]={...r,updatedAt:Date.now(),updatedBy:currentUser?currentUser.uid:'local',schemaVersion:2});
  if(!writePending(q)){
    if(dbRef&&currentUser)kept.forEach(r=>dbRef.child(String(r.id)).set(r).catch(e=>{console.warn(e);setSync('error')}));
    else toast('Restored locally, but cloud queue could not be saved. Sync before using another device.','warn');
  } else if(dbRef&&currentUser)flushPending().catch(e=>{console.warn(e);setSync('error')});
  writeTrash(t.filter(r=>!ids.includes(r.id)));
  refreshData();
  toast(`${recs.length} report${recs.length>1?'s':''} restored`,'success');
  return true;
}
function openBin(){
  if(document.getElementById('binOverlay'))return;
  const ov=document.createElement('div');ov.id='binOverlay';ov.className='bin-ov';
  ov.innerHTML='<div class="bin-box" role="dialog" aria-modal="true" aria-label="Recycle bin"><div class="bin-head"><b>Recycle bin</b><button type="button" class="btn btn-sm" data-bin="close">Close</button></div><div class="bin-list" id="binList"></div><div class="bin-foot"><button type="button" class="btn btn-sm" data-bin="empty">Empty bin</button><button type="button" class="btn btn-sm btn-danger" data-bin="wipe">Delete ALL data…</button></div></div>';
  document.body.appendChild(ov);
  const close=()=>{ov.remove();document.removeEventListener('keydown',onKey)};
  const onKey=e=>{if(e.key==='Escape')close()};
  document.addEventListener('keydown',onKey);
  const render=()=>{
    const t=readTrash(),box=ov.querySelector('#binList');
    if(!t.length){box.innerHTML='<p class="bin-empty">Bin is empty. Deleted reports appear here.</p>';return}
    box.innerHTML=t.map(r=>{
      const first=(r.rows||[]).find(x=>rowFilled(x))||{};
      const label=[first.c,first.s,first.cat].filter(Boolean).join(' · ')||'No activity';
      const when=r.deletedAt?new Date(r.deletedAt).toLocaleString():'';
      return `<div class="bin-row"><div class="bin-info"><b>${esc(r.date||'')}</b> <span>${esc(r.shift||'')}</span><small>${esc(label)}${when?' · deleted '+esc(when):''}</small></div><div class="bin-btns"><button type="button" class="btn btn-sm" data-bin="restore" data-id="${esc(String(r.id))}">Restore</button><button type="button" class="btn btn-sm btn-danger" data-bin="purge" data-id="${esc(String(r.id))}">Delete forever</button></div></div>`;
    }).join('');
  };
  render();
  ov.addEventListener('click',e=>{
    if(e.target===ov){close();return}
    const b=e.target.closest('[data-bin]');if(!b)return;
    const k=b.dataset.bin,id=b.dataset.id;
    if(k==='close')close();
    else if(k==='restore'){restoreFromBin([id]);render()}
    else if(k==='purge'){if(confirm('Delete this report forever? This cannot be undone.')){writeTrash(readTrash().filter(r=>String(r.id)!==id));render()}}
    else if(k==='empty'){if(readTrash().length&&confirm('Empty the recycle bin? These reports cannot be restored afterwards.')){writeTrash([]);render()}}
    else if(k==='wipe'){close();wipeAllData()}
  });
}
updateBinBadge();

/* ---------- Push backup to Telegram (token stays in this browser only) ---------- */
const TG_KEY='reportpro_tg_v1';
function tgCfg(){const c=parseJSON(store.get(TG_KEY),null);return c&&c.token&&c.chat?c:null}
function tgParseToken(raw){const m=String(raw||'').match(/(\d{5,}:[A-Za-z0-9_-]{25,})/);return m?m[1]:''}
function tgParseChat(raw){
  const v=String(raw||'').trim().replace(/^https?:\/\/t\.me\//i,'@');
  return(/^-?\d+$/.test(v)||/^@[A-Za-z]\w{3,}$/.test(v))?v:'';
}
function tgExplain(m){
  m=String(m||'');
  if(/unauthorized/i.test(m))return 'The bot token is wrong. Copy it again from @BotFather.';
  if(/chat not found/i.test(m))return 'Chat not found. Open your bot in Telegram, press Start (send /start), then check the Chat ID.';
  if(/forbidden|blocked/i.test(m))return 'The bot cannot message this chat. Press Start in the bot first, or add the bot to the group.';
  if(/failed to fetch|networkerror|load failed|timed out/i.test(m))return 'Could not reach Telegram. Check the internet connection (some networks block Telegram).';
  return m;
}
async function tgSendText(token,chat,text){
  const res=await Promise.race([
    fetch('https://api.telegram.org/bot'+token+'/sendMessage',{method:'POST',body:new URLSearchParams({chat_id:chat,text})}),
    timeout(20000,'Telegram timed out')
  ]);
  const j=await res.json().catch(()=>({}));
  if(!res.ok||!j.ok)throw new Error(j.description||('HTTP '+res.status));
}
function askTelegram(cur){
  return new Promise(res=>{
    const ov=document.createElement('div');ov.className='bin-ov';
    ov.innerHTML='<div class="bin-box tg-box" role="dialog" aria-modal="true" aria-label="Telegram settings"><div class="bin-head"><b>Telegram settings</b></div><div class="tg-form"><p class="tg-note">Saved only in this browser. It is never uploaded or stored in the code.</p><label>Bot token<input type="text" id="tgToken" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="123456789:AAH..."></label><label>Chat ID<input type="text" id="tgChat" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="text" placeholder="123456789"></label><p class="tg-err" id="tgErr" role="alert" hidden></p></div><div class="bin-foot"><button type="button" class="btn btn-sm btn-danger" data-k="remove"'+(cur?'':' hidden')+'>Remove saved</button><span style="flex:1"></span><button type="button" class="btn btn-sm" data-k="cancel">Cancel</button><button type="button" class="btn btn-sm btn-primary" data-k="save">Save &amp; send backup</button></div></div>';
    document.body.appendChild(ov);
    const t=ov.querySelector('#tgToken'),c=ov.querySelector('#tgChat'),err=ov.querySelector('#tgErr'),sv=ov.querySelector('[data-k="save"]');
    if(cur){c.value=cur.chat;t.placeholder='Saved (leave empty to keep)'}
    t.focus();
    const done=v=>{ov.remove();res(v)};
    const showErr=m=>{err.textContent=m;err.hidden=!m};
    ov.addEventListener('click',async e=>{
      if(e.target===ov){done(null);return}
      const k=e.target.closest('[data-k]')?.dataset.k;if(!k)return;
      if(k==='cancel')done(null);
      else if(k==='remove')done({remove:true});
      else{
        showErr('');
        const token=tgParseToken(t.value)||(cur?cur.token:''),chat=tgParseChat(c.value);
        if(!token){showErr('Paste the bot token from @BotFather. It looks like 123456789:AAH...');return}
        if(!chat){showErr('Chat ID must be a number like 123456789 (or -100... for a group or channel, or @channelname).');return}
        sv.disabled=true;sv.textContent='Checking…';
        try{await tgSendText(token,chat,'✅ Report Pro is connected to this chat.')}
        catch(ex){showErr(tgExplain(ex.message||ex));sv.disabled=false;sv.textContent='Save & send backup';return}
        done({token,chat});
      }
    });
  });
}
async function telegramSettings(){
  const v=await askTelegram(tgCfg());if(!v)return;
  if(v.remove){store.del(TG_KEY);toast('Telegram settings removed from this browser','success');return}
  store.set(TG_KEY,JSON.stringify(v));
  await pushTelegram();
}
async function pushTelegram(){
  const cfg=tgCfg();
  if(!cfg){await telegramSettings();return}
  const financePayload=window.exportPersonalFinanceBackup?window.exportPersonalFinanceBackup():parseJSON(store.get('personal_finance_v1'),null);
  const bundle={backupType:'activity-tracker-full-backup',backupVersion:2,createdAt:new Date().toISOString(),source:'telegram-button',reports:DB,personalFinance:financePayload};
  const form=new FormData();
  form.append('chat_id',cfg.chat);
  form.append('caption',`✅ Manual backup ${todayStr()}\nReports: ${DB.length}${financePayload?'\nIncludes personal finance':''}`);
  form.append('document',new Blob([JSON.stringify(bundle,null,2)],{type:'application/json'}),`activity_backup_${todayStr()}.json`);
  showLoader('Sending to Telegram…');
  try{
    const res=await Promise.race([fetch('https://api.telegram.org/bot'+cfg.token+'/sendDocument',{method:'POST',body:form}),timeout(30000,'Telegram timed out')]);
    const j=await res.json().catch(()=>({}));
    if(!res.ok||!j.ok)throw new Error(j.description||('HTTP '+res.status));
    toast(`Backup sent to Telegram (${DB.length} reports)`,'success');
  }catch(e){
    const m=String(e.message||e);
    toast('Telegram: '+tgExplain(m),'error');
  }finally{hideLoader()}
}

/* ---------- Full data wipe (needs login password) ---------- */
function askPassword(){
  return new Promise(res=>{
    const w=document.createElement('div');
    w.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;z-index:99999';
    w.innerHTML='<div style="background:#fff;color:#111;padding:20px;border-radius:12px;width:min(92vw,360px);font:14px system-ui"><b style="color:#c62828">Delete ALL data</b><p style="margin:8px 0">Enter your login password to confirm. This cannot be undone.</p><input type="password" autocomplete="current-password" style="width:100%;padding:10px;box-sizing:border-box;border:1px solid #999;border-radius:8px"><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button type="button" data-c style="padding:8px 14px">Cancel</button><button type="button" data-o style="padding:8px 14px;background:#c62828;color:#fff;border:0;border-radius:6px">Delete everything</button></div></div>';
    document.body.appendChild(w);
    const i=w.querySelector('input');i.focus();
    const done=v=>{w.remove();res(v)};
    w.querySelector('[data-c]').onclick=()=>done(null);
    w.querySelector('[data-o]').onclick=()=>done(i.value);
    i.addEventListener('keydown',e=>{if(e.key==='Enter')done(i.value);if(e.key==='Escape')done(null)});
  });
}
async function wipeAllData(){
  if(!currentUser||!auth){toast('Sign in first','error');return}
  if(!confirm('Delete ALL reports and personal finance data from cloud and this device? Download a JSON backup first. This cannot be undone.'))return;
  const pw=await askPassword();if(!pw)return;
  showLoader('Verifying password…');
  try{await currentUser.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(currentUser.email,pw))}
  catch(err){hideLoader();toast('Wrong password. Nothing was deleted.','error');return}
  showLoader('Deleting all data…');
  try{
    stopCloud();
    if(dbRef)await Promise.race([dbRef.remove(),timeout(20000,'Cloud delete timed out')]);
  }catch(err){hideLoader();toast('Cloud delete failed: '+err.message+'. Local data was kept.','error');startCloud();return}
  try{
    [DB_KEY,DRAFT_KEY,PENDING_KEY,TRASH_KEY,'personal_finance_v1'].forEach(k=>store.del(k));
    Object.keys(localStorage).filter(k=>/personal_finance/i.test(k)).forEach(k=>localStorage.removeItem(k));
  }catch(e){console.warn(e)}
  DB=[];hideLoader();location.reload();
}
(function(){const p=$('syncPill');if(!p)return;
  p.setAttribute('role','button');p.setAttribute('tabindex','0');p.title='Tap to sync now';p.style.cursor='pointer';
  p.addEventListener('click',()=>syncNow());
  p.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();syncNow()}});
})();
$('signOutBtn').addEventListener('click',async()=>{if(dirty&&!confirmDiscard())return;try{await auth.signOut()}catch(err){toast('Could not sign out: '+err.message,'error')}});
window.ReportProTheme?.applySaved();
if(firebaseReady&&auth)auth.onAuthStateChanged(user=>{if(user)bootAuthenticatedUser(user);else bootSignedOut()});
else{bootSignedOut();showAuthError('Setup required: configure Firebase and enable Email/Password sign-in in Firebase Console.')}
})();