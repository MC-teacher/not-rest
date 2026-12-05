/* netplay.js — 보드게임 놀이터 공통 온라인 대전 모듈
   방장(host)이 게임을 진행하고, 참가자(guest)는 자기 차례에 직접 두어 상태를 방장에게 보냅니다.
   게임 쪽에서 NP.setup({...})으로 연결합니다. (Firebase Realtime Database, 4자리 방 코드) */
(function(){
const FIREBASE_CONFIG = { databaseURL: "https://hanami-online-default-rtdb.asia-southeast1.firebasedatabase.app", projectId: "hanami-online" };
const LOCALNET=/[?&]net=local/.test(location.search);
const PCOL=['#d9473b','#2b74c8','#e0a81a','#3c9a4a','#8d4fc0','#e07a1a'];
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function loadScript(src){ return new Promise((ok,no)=>{ const s=document.createElement('script'); s.src=src; s.onload=ok; s.onerror=()=>no(new Error('스크립트를 불러오지 못했어요')); document.head.appendChild(s); }); }
function genCode(){ const A='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s=''; for(let i=0;i<4;i++) s+=A[Math.floor(Math.random()*A.length)]; return s; }

function localDb(){
  const KEY='npMockDb';
  const load=()=>{try{return JSON.parse(localStorage.getItem(KEY))||{};}catch(e){return {};}};
  const parts=p=>p.split('/').filter(Boolean);
  const getAt=(t,p)=>{ for(const k of parts(p)){ if(t==null||typeof t!=='object') return null; t=t[k]; } return t===undefined?null:t; };
  const setAt=(t,p,v)=>{ const ks=parts(p); let o=t; for(let i=0;i<ks.length-1;i++){ if(typeof o[ks[i]]!=='object'||o[ks[i]]===null) o[ks[i]]={}; o=o[ks[i]]; } if(v===null) delete o[ks[ks.length-1]]; else o[ks[ks.length-1]]=v; };
  const L=[];
  const fire=()=>{ const t=load(); for(const l of L.slice()){ const v=getAt(t,l.path);
    if(l.ev==='value'){ const j=JSON.stringify(v); if(j!==l.last){ l.last=j; l.cb(snap(l.path,v)); } }
    else { const o=v&&typeof v==='object'?v:{}; for(const k of Object.keys(o)) if(!l.seen.has(k)){ l.seen.add(k); l.cb(snap(l.path+'/'+k,o[k])); } } } };
  window.addEventListener('storage',e=>{ if(e.key===KEY) setTimeout(fire,0); });
  const write=(p,v)=>{ const t=load(); setAt(t,p,v); localStorage.setItem(KEY,JSON.stringify(t)); setTimeout(fire,0); };
  const discs=[]; window.addEventListener('pagehide',()=>discs.forEach(f=>f()));
  let seq=0;
  function snap(p,v){ return {key:parts(p).pop(),val:()=>v,exists:()=>v!==null,ref:ref(p)}; }
  function ref(p){ return { set:v=>{write(p,v);return Promise.resolve();}, remove:()=>{write(p,null);return Promise.resolve();},
    push:v=>{ write(p+'/'+Date.now().toString(36)+(seq++).toString(36).padStart(4,'0')+Math.random().toString(36).slice(2,5),v); return Promise.resolve(); },
    once:()=>Promise.resolve(snap(p,getAt(load(),p))),
    on:(ev,cb)=>{ if(p==='.info/connected'){ cb(snap(p,true)); return cb; } L.push({path:p,ev,cb,last:undefined,seen:new Set()}); setTimeout(fire,0); return cb; },
    off:(ev,cb)=>{ const i=L.findIndex(l=>l.cb===cb); if(i>=0) L.splice(i,1); },
    onDisconnect:()=>({remove:()=>{discs.push(()=>write(p,null));},cancel:()=>{}}) }; }
  return {ref};
}

const Net={
  uid:(()=>{ try{ let u=sessionStorage.getItem('npUid'); if(!u){ u=Math.random().toString(36).slice(2,10); sessionStorage.setItem('npUid',u); } return u; }catch(e){ return Math.random().toString(36).slice(2,10); } })(),
  db:null, offs:[], pres:null, pfx:'NP',
  async init(){ if(this.db) return; if(LOCALNET){ this.db=localDb(); return; }
    const V='10.12.2';
    if(!window.firebase){ await loadScript(`https://www.gstatic.com/firebasejs/${V}/firebase-app-compat.js`); await loadScript(`https://www.gstatic.com/firebasejs/${V}/firebase-database-compat.js`); }
    if(!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG); this.db=firebase.database(); },
  RP(code){ return `rooms/${this.pfx}-${code}`; },
  r(p){ return this.db.ref(p); },
  listen(ref,ev,cb){ ref.on(ev,cb); this.offs.push(()=>ref.off(ev,cb)); },
  async roomHost(code){ const s=await this.r(`${this.RP(code)}/host`).once('value'); return s.exists()?s.val():null; },
  async createRoom(name){ let code; for(let k=0;k<20;k++){ code=genCode(); if(!(await this.roomHost(code))) break; }
    await this.r(this.RP(code)).set({host:this.uid,created:Date.now()}); await this.presence(code,name); return code; },
  async presence(code,name){ const ref=this.r(`${this.RP(code)}/players/${this.uid}`), t=Date.now(), me=this;
    const go=()=>{ ref.set({name,t}); ref.onDisconnect().remove(); }; this.pres=ref; go();
    this.listen(this.r('.info/connected'),'value',s=>{ if(s.val()&&me.pres===ref) go(); }); },
  onPlayers(code,cb){ this.listen(this.r(`${this.RP(code)}/players`),'value',s=>{ const v=s.val()||{}; cb(Object.keys(v).map(uid=>({uid,...v[uid]})).sort((a,b)=>a.t-b.t)); }); },
  onRoom(code,cb){ this.listen(this.r(`${this.RP(code)}/host`),'value',s=>cb(s.val())); },
  onState(code,cb){ this.listen(this.r(`${this.RP(code)}/state`),'value',s=>{ const v=s.val(); if(v) cb(v); }); },
  onAction(code,cb){ this.listen(this.r(`${this.RP(code)}/actions`),'child_added',s=>{ const v=s.val(); s.ref.remove(); cb(v); }); },
  sendAction(code,str){ return this.r(`${this.RP(code)}/actions`).push(str); },
  setState(code,str){ return this.r(`${this.RP(code)}/state`).set(str); },
  async getState(code){ const s=await this.r(`${this.RP(code)}/state`).once('value'); return s.val(); },
  leave(code,isHost){ this.offs.forEach(f=>{try{f();}catch(e){}}); this.offs=[];
    if(this.pres){ try{ this.pres.remove(); }catch(e){} this.pres=null; }
    if(isHost&&code) this.r(this.RP(code)).remove(); }
};

const CSS=`
#npBtn{position:fixed;right:12px;bottom:12px;z-index:9000;border:none;border-radius:999px;padding:10px 16px;font:700 15px/1 -apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;background:#1f6fb2;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.35);cursor:pointer}
#npBtn.on{background:#2f8a4a}
#npBar{position:fixed;left:50%;top:6px;transform:translateX(-50%);opacity:.93;z-index:9000;background:rgba(20,30,40,.92);color:#fff;border-radius:999px;padding:6px 14px;font:600 13px/1.3 -apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;box-shadow:0 3px 10px rgba(0,0,0,.3);pointer-events:none;max-width:80vw;text-align:center;font-size:12px!important}
#npBar.me{background:#2f8a4a}#npBar.warn{background:#a8322a}
#npModal{position:fixed;inset:0;z-index:9500;background:rgba(5,15,25,.62);display:grid;place-items:center;padding:14px;font:15px/1.5 -apple-system,"Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",sans-serif;color:#1f2a33}
#npModal[hidden]{display:none}
#npModal .box{background:#f7f2e6;border-radius:16px;max-width:440px;width:100%;max-height:92vh;overflow:auto;padding:16px 18px;box-shadow:0 10px 40px rgba(0,0,0,.5)}
#npModal h2{margin:0 0 8px;font-size:20px}
#npModal .hint{color:#6c6a5e;font-size:13px}
#npModal label{display:block;font-weight:700;font-size:14px;margin:10px 0 4px}
#npModal input{width:100%;padding:9px 11px;border-radius:9px;border:1.5px solid #a9b8c2;background:#fff;font:inherit;box-sizing:border-box}
#npModal .seg{display:flex;flex-wrap:wrap;gap:6px}
#npModal .seg button{border:1.5px solid #a9b8c2;background:#fff;border-radius:9px;padding:7px 12px;font:inherit;font-size:14px;cursor:pointer;color:#1f2a33}
#npModal .seg button.on{background:#1f6fb2;color:#fff;border-color:#1f6fb2}
#npModal .btns{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
#npModal .b{border:none;border-radius:9px;padding:9px 14px;font:700 14px/1 inherit;background:#1f6fb2;color:#fff;cursor:pointer}
#npModal .b.gray{background:#7c7a70}#npModal .b.grn{background:#2f8a4a}#npModal .b.red{background:#a8322a}
#npModal .b:disabled{opacity:.45;cursor:not-allowed}
#npModal .code{font-size:32px;font-weight:900;letter-spacing:7px;text-align:center;background:#fff;border-radius:10px;padding:6px;border:2px dashed #a9b8c2;margin:6px 0}
#npModal .lp{display:flex;align-items:center;gap:8px;padding:3px 0}
#npModal .dot{display:inline-block;width:13px;height:13px;border-radius:50%;border:2px solid rgba(0,0,0,.3)}
#npModal .err{color:#a8322a;font-size:13px;margin-top:6px}
`;

const NP={
  mode:'solo', me:0, room:null, lobby:[], seats:null, cfg:null, n:2, _v:0, _pub:null, _last:'', _drop:{}, _sending:false,
  get online(){ return this.mode!=='solo'; },
  get isHost(){ return this.mode==='host'; },
  get isGuest(){ return this.mode==='guest'; },
  // 이 자리를 컴퓨터가 두는가 (방장 화면에서만 의미 있음)
  ai(seat){ if(!this.online) return null; const s=this.seats&&this.seats[seat]; return !s||s.type==='ai'; },
  remote(seat){ return this.online&&this.seats&&this.seats[seat]&&this.seats[seat].type==='remote'; },
  // 지금 내 입력 차례인가
  myTurn(){ if(!this.online) return true; const a=this.cfg.actor(); return Array.isArray(a)?a.includes(this.me):a===this.me; },
  canAct(){ return !this.online||this.myTurn(); },
  name(seat){ const s=this.seats&&this.seats[seat]; return s?s.name:''; },

  setup(cfg){
    this.cfg=Object.assign({min:2,max:2,def:2,key:'NP',title:'게임',undoOnline:false},cfg);
    Net.pfx=this.cfg.key; this.n=this.cfg.def;
    const st=document.createElement('style'); st.textContent=CSS; document.head.appendChild(st);
    const btn=document.createElement('button'); btn.id='npBtn'; btn.textContent='👥 온라인'; btn.onclick=()=>this.openMenu(); document.body.appendChild(btn);
    const bar=document.createElement('div'); bar.id='npBar'; bar.hidden=true; document.body.appendChild(bar);
    const m=document.createElement('div'); m.id='npModal'; m.hidden=true; m.innerHTML='<div class="box" id="npBox"></div>'; document.body.appendChild(m);
    try{ this.myName=localStorage.getItem('npName')||''; }catch(e){ this.myName=''; }
    // 시작 설정 창(<dialog>)이 열려 있으면 바깥 버튼을 누를 수 없으므로 창 안에도 온라인 버튼을 넣음
    document.querySelectorAll('dialog').forEach(d=>{ if(!/setup|start|new/i.test(d.id||'')) return;
      const b=document.createElement('button'); b.type='button'; b.textContent='👥 친구와 온라인 대전'; b.style.cssText='margin-top:10px;width:100%;border:none;border-radius:9px;padding:10px;font:700 15px/1.2 inherit;background:#1f6fb2;color:#fff;cursor:pointer';
      b.onclick=()=>{ try{d.close();}catch(e){} this.openMenu(); }; d.appendChild(b); });
    const h=(location.hash||'').replace('#','').toUpperCase();
    if(/^[A-Z0-9]{4}$/.test(h)) setTimeout(()=>this.openMenu('join',h),300);
  },
  openMenu(tab,code){
    document.querySelectorAll('dialog[open]').forEach(d=>{ try{d.close();}catch(e){} });
    if(this.room){ this.showLobby(); return; }
    const c=this.cfg, nOpts=[]; for(let k=c.min;k<=c.max;k++) nOpts.push(k);
    const box=document.getElementById('npBox'); tab=tab||'host';
    box.innerHTML=`<h2>👥 친구와 온라인 대전</h2>
      <div class="hint">방을 만들어 4자리 코드를 친구에게 알려 주거나, 받은 코드로 들어가세요. 빈자리는 컴퓨터가 맡아요.</div>
      <div class="seg" style="margin-top:10px" id="npTab"><button data-v="host" class="${tab==='host'?'on':''}">방 만들기</button><button data-v="join" class="${tab==='join'?'on':''}">코드로 참가</button></div>
      <label>내 이름</label><input id="npName" maxlength="8" placeholder="이름" value="${esc(this.myName)}">
      <div id="npHostOpt" ${tab==='host'?'':'hidden'}>${nOpts.length>1?`<label>인원</label><div class="seg" id="npN">${nOpts.map(k=>`<button data-v="${k}" class="${k===this.n?'on':''}">${k}인</button>`).join('')}</div>`:''}${c.hostOptions?`<div id="npExtra">${c.hostOptions()}</div>`:''}</div>
      <div id="npJoinOpt" ${tab==='join'?'':'hidden'}><label>방 코드 (4자리)</label><input id="npCode" maxlength="4" placeholder="예: K7QP" style="text-transform:uppercase" value="${code||''}"></div>
      <div class="btns"><button class="b" id="npGo">${tab==='host'?'방 만들기':'참가하기'}</button><button class="b gray" id="npX">닫기</button></div>
      <div class="err" id="npErr"></div>`;
    document.getElementById('npModal').hidden=false;
    const self=this;
    box.querySelectorAll('#npTab button').forEach(b=>b.onclick=()=>self.openMenu(b.dataset.v,document.getElementById('npCode')&&document.getElementById('npCode').value));
    box.querySelectorAll('#npN button').forEach(b=>b.onclick=()=>{ self.n=+b.dataset.v; box.querySelectorAll('#npN button').forEach(x=>x.classList.toggle('on',x===b)); });
    if(c.bindHostOptions) c.bindHostOptions(box);
    document.getElementById('npX').onclick=()=>{ document.getElementById('npModal').hidden=true; };
    document.getElementById('npGo').onclick=()=>self.go(tab);
  },
  async go(tab){
    const err=document.getElementById('npErr'), go=document.getElementById('npGo');
    this.myName=(document.getElementById('npName').value.trim()||'친구').slice(0,8); try{localStorage.setItem('npName',this.myName);}catch(e){}
    const code=tab==='join'?document.getElementById('npCode').value.trim().toUpperCase():'';
    if(tab==='join'&&!/^[A-Z0-9]{4}$/.test(code)){ err.textContent='방 코드 4자리를 입력해 주세요.'; return; }
    err.textContent='연결 중…'; go.disabled=true;
    try{
      await Net.init();
      if(tab==='host'){ const c=await Net.createRoom(this.myName); this.enter(c,'host'); }
      else {
        const host=await Net.roomHost(code);
        if(!host){ err.textContent='그런 방이 없어요. 코드를 확인해 주세요.'; go.disabled=false; return; }
        await Net.presence(code,this.myName);
        if(host===Net.uid){ this.enter(code,'host'); const s=await Net.getState(code); if(s) this.hostResume(s); }
        else this.enter(code,'guest');
      }
    }catch(e){ err.textContent='서버에 연결하지 못했어요: '+(e&&e.message||e); go.disabled=false; }
  },
  enter(code,role){
    this.room=code; this.mode=role; this._v=0; this._last='';
    try{ history.replaceState(null,'','#'+code); }catch(e){}
    document.getElementById('npBtn').classList.add('on'); document.getElementById('npBtn').textContent='👥 '+code;
    Net.onPlayers(code,list=>{ this.lobby=list; if(!document.getElementById('npModal').hidden&&document.getElementById('npLob')) this.showLobby(); if(this.isHost) this.checkDrops(); else this.checkHost(); });
    if(role==='guest'){ Net.onState(code,s=>this.onState(s)); Net.onRoom(code,h=>{ if(!h&&this.isGuest){ this.leave(); alert('방이 닫혔어요.'); } }); }
    else Net.onAction(code,s=>this.onAction(s));
    this.showLobby();
  },
  showLobby(){
    const box=document.getElementById('npBox'), host=this.isHost, link=location.origin+location.pathname+'#'+this.room;
    const playing=!!this.seats;
    box.innerHTML=`<h2>👥 온라인 방</h2><div class="code">${this.room}</div>
      <div class="hint" style="text-align:center">친구는 이 게임 화면의 “👥 온라인 → 코드로 참가”에 코드를 넣거나 아래 링크로 들어와요.</div>
      <div class="hint" style="text-align:center;word-break:break-all;margin:4px 0">${esc(link)}</div>
      <div class="btns" style="justify-content:center;margin-top:4px"><button class="b gray" id="npCopy">🔗 링크 복사</button></div>
      <div id="npLob" style="margin-top:8px">${this.lobby.map((p,k)=>`<div class="lp"><span class="dot" style="background:${PCOL[k%6]}"></span><b>${esc(p.name)}</b>${k===0?' <span class="hint">방장</span>':''}${p.uid===Net.uid?' <span class="hint">(나)</span>':''}${host&&k>=this.n?' <span class="hint">관전</span>':''}</div>`).join('')||'<div class="hint">연결 중…</div>'}</div>
      <div class="hint" style="font-weight:700;margin-top:6px">${host?`${this.n}인 · 사람 ${Math.min(this.lobby.length,this.n)}명 + 컴퓨터 ${Math.max(0,this.n-this.lobby.length)}명`:(playing?'게임 중이에요.':'방장이 시작하길 기다리는 중…')}</div>
      <div class="btns">${host?`<button class="b grn" id="npStart">${playing?'새 판 시작':'게임 시작'}</button>`:''}${playing?'<button class="b" id="npBack">게임으로</button>':''}<button class="b red" id="npLeave">방 나가기</button></div>`;
    document.getElementById('npModal').hidden=false;
    document.getElementById('npCopy').onclick=async e=>{ try{ await navigator.clipboard.writeText(link); e.target.textContent='✅ 복사했어요'; }catch(x){ e.target.textContent='링크를 길게 눌러 복사하세요'; } };
    if(host) document.getElementById('npStart').onclick=()=>this.start();
    if(playing) document.getElementById('npBack').onclick=()=>{ document.getElementById('npModal').hidden=true; };
    document.getElementById('npLeave').onclick=()=>{ this.leave(); };
  },
  start(){
    const others=this.lobby.filter(p=>p.uid!==Net.uid).slice(0,this.n-1);
    const seats=[{type:'me',name:this.myName,uid:Net.uid}]; others.forEach(p=>seats.push({type:'remote',name:p.name,uid:p.uid}));
    let k=1; while(seats.length<this.n) seats.push({type:'ai',name:'컴퓨터'+(this.n>2?' '+k:''),uid:null}),k++;
    this.seats=seats; this.me=0; this._drop={};
    document.getElementById('npModal').hidden=true;
    this.gid=Math.random().toString(36).slice(2,8);
    this.cfg.start(seats.map(s=>({name:s.name,human:s.type!=='ai'})), this.n);
    this.changed(true);
  },
  hostResume(str){
    const m=JSON.parse(str); this.seats=m.seats; this.n=m.seats.length; this.gid=m.gid; this._v=m.v||0; this.me=0;
    this.seats.forEach(s=>{ if(s.uid===Net.uid) s.type='me'; });
    this.cfg.setState(m.state); document.getElementById('npModal').hidden=true; this.refreshBar();
    if(this.cfg.resume) this.cfg.resume();
  },
  leave(){
    if(this.room) Net.leave(this.room,this.isHost);
    const was=this.online;
    this.room=null; this.mode='solo'; this.seats=null; this.lobby=[]; this.me=0;
    document.getElementById('npModal').hidden=true; document.getElementById('npBar').hidden=true;
    const b=document.getElementById('npBtn'); b.classList.remove('on'); b.textContent='👥 온라인';
    try{ history.replaceState(null,'',location.pathname+location.search); }catch(e){}
    if(was&&this.cfg.onLeave) this.cfg.onLeave();
  },
  // 게임 상태가 바뀔 때마다 호출 (render 안에서 불러도 됨)
  changed(now){
    if(!this.online||!this.seats) return;
    this.refreshBar();
    if(this._inApply) return;
    if(this.isHost){ if(now){ clearTimeout(this._pub); this._pub=null; this._doPub(); } else if(!this._pub) this._pub=setTimeout(()=>{ this._pub=null; this._doPub(); },120); }
    else {
      if(this._snap()===this._lastIn) return;   // 방장에게서 받은 그대로면 보낼 것 없음
      if(!this._pub) this._pub=setTimeout(()=>{ this._pub=null; this._sendMine(); },150);
    }
  },
  acted(){},
  _snap(){ return JSON.stringify(this.cfg.getState()); },
  _doPub(){
    const st=this._snap(), ak=JSON.stringify(this._acks||{}); if(st===this._lastSt&&ak===this._lastAk) return; this._lastSt=st; this._lastAk=ak; this._v++;
    Net.setState(this.room,JSON.stringify({gid:this.gid,v:this._v,seats:this.seats,acks:this._acks||{},state:JSON.parse(st)}));
  },
  _sendMine(){
    const st=this._snap(); if(st===this._lastSent) return; this._lastSent=st; this._sid=(this._sid||0)+1;
    Net.sendAction(this.room,JSON.stringify({gid:this.gid,seat:this.me,base:this._v,sid:this._sid,state:JSON.parse(st)}));
  },
  onAction(str){
    let m; try{ m=JSON.parse(str); }catch(e){ return; }
    if(!this.seats||m.gid!==this.gid) return;
    if(m.move!==undefined){ if(this.cfg.onMove) this.cfg.onMove(m.seat,m.move); return; }
    const a=this.cfg.actor(); const ok=Array.isArray(a)?a.includes(m.seat):a===m.seat;
    this._acks=this._acks||{}; if(m.sid) this._acks[m.seat]=m.sid;   // 받았다는 표시 (거절해도 보내서 참가자가 다시 맞추게)
    if(!ok||!this.remote(m.seat)){ this.changed(true); return; }
    this._inApply=true; try{ this.cfg.setState(m.state); }finally{ this._inApply=false; }
    this.changed(true);
    if(this.cfg.afterRemote) this.cfg.afterRemote(m.seat);
  },
  // 동시 선택 게임용: 참가자 → 방장에게 선택만 보내기
  sendMove(move){ if(this.isGuest) Net.sendAction(this.room,JSON.stringify({gid:this.gid,seat:this.me,move})); },
  onState(str){
    const m=JSON.parse(str);
    const first=!this.seats||this.gid!==m.gid; if(first) this._sid=0;
    this.seats=m.seats; this.gid=m.gid; this._v=m.v;
    this.me=m.seats.findIndex(s=>s.uid===Net.uid);
    const inc=JSON.stringify(m.state);
    if(!first){ const local=this._snap(); const waiting=this._pub||(m.acks?(this._sid||0)>(m.acks[this.me]||0):local===this._lastSent); if(local!==inc&&waiting&&local!==this._lastIn){ this.refreshBar(); return; } }
    this._lastIn=inc; this._lastSent=null;
    this._inApply=true; try{ this.cfg.setState(m.state); }finally{ this._inApply=false; }
    this._lastIn=this._snap();
    if(first) document.getElementById('npModal').hidden=true;
    this.refreshBar();
  },
  refreshBar(){
    const bar=document.getElementById('npBar'); if(!this.online||!this.seats){ bar.hidden=true; return; }
    const a=this.cfg.actor(); bar.hidden=false;
    const gone=this.isGuest&&this.seats[0]&&!this.lobby.some(p=>p.uid===this.seats[0].uid);
    if(gone){ bar.className='warn'; bar.textContent='방장의 연결이 끊겼어요. 돌아오면 이어서 진행돼요.'; return; }
    if(this.cfg.over&&this.cfg.over()){ bar.className=''; bar.textContent=`👥 ${this.room} · 게임 끝`; return; }
    const mine=Array.isArray(a)?a.includes(this.me):a===this.me;
    if(mine){ bar.className='me'; bar.textContent=`👥 ${this.room} · 내 차례예요 (${this.seats[this.me].name})`; }
    else { bar.className=''; const who=Array.isArray(a)?a.map(i=>this.name(i)).join(', '):(a>=0&&a!==null&&a!==undefined?this.name(a):''); bar.textContent=`👥 ${this.room} · ${who?who+' 차례':'진행 중'}`; }
  },
  checkDrops(){
    if(!this.seats) return;
    const ids=new Set(this.lobby.map(p=>p.uid));
    this.seats.forEach((s,i)=>{
      if(!s.uid||s.type==='me') return;
      if(ids.has(s.uid)){ clearTimeout(this._drop[s.uid]); delete this._drop[s.uid]; if(s.type==='ai'&&s.dropped){ s.type='remote'; s.dropped=false; this.changed(true); } }
      else if(s.type==='remote'&&!this._drop[s.uid]){
        this._drop[s.uid]=setTimeout(()=>{ delete this._drop[s.uid]; if(this.lobby.some(x=>x.uid===s.uid)) return;
          s.type='ai'; s.dropped=true; if(this.cfg.onDrop) this.cfg.onDrop(i); this.changed(true); },20000);
      }
    });
    this.refreshBar();
  },
  checkHost(){ this.refreshBar(); }
};
window.NP=NP;
})();
