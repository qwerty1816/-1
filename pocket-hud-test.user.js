// ==UserScript==

// @name         🎛️ Pocket HUD (테스트 전용)

// @namespace    crack-standalone-meter

// @version      0.1.15

// @changelog    저장 기록 캐시 및 손상 기록 격리 (내부 테스트)

// @description  내 채팅 정보, 한눈에. 방별 턴·크래커 소비량·잔여량, 모델 선택 및 입력창 확대

// @match        https://crack.wrtn.ai/*

// @run-at       document-idle

// @grant        unsafeWindow

// ==/UserScript==

(() => {

'use strict';

const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

if (W.__standaloneMeter010) return;

W.__standaloneMeter010 = true;

const D = document, prefix = 'crack-standalone-meter:v1:', fmt = n => Number(n).toLocaleString('ko-KR');

const room = () => location.pathname.match(/^\/(?:stories|characters)\/[^/]+\/episodes\/([^/]+)/)?.[1] || null;

const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };

const cookie = k => { try { return decodeURIComponent(D.cookie.split('; ').find(s=>s.startsWith(k+'='))?.slice(k.length+1)||''); } catch { return ''; } };

let id=null, editor=null, shell=null, bar=null, model=null, session=null, offs=[], turns=null, balance=null, timer=0, refreshTimer=0, controller=null, busy=false, pending=false, storageError=false, modelSignature='', lastBalance=0;

const style=D.createElement('style'); style.textContent=`

#csm-bar{display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding:5px 10px 2px;min-height:25px;box-sizing:border-box;font:inherit;font-size:12px;line-height:1.35;color:var(--text_secondary,inherit);font-variant-numeric:tabular-nums;flex-shrink:0;max-width:100%;}

#csm-bar .csm-part{white-space:nowrap;display:inline-flex;align-items:center;gap:3px}#csm-bar .csm-sep{opacity:.35}#csm-model{display:inline-flex;align-items:center;gap:3px;border:0;background:transparent;color:inherit;padding:0 2px;min-height:24px;cursor:pointer;font:inherit}#csm-model img,#csm-model svg{width:17px;height:17px;object-fit:contain}#csm-model[hidden]{display:none}#csm-bar svg{width:14px;height:14px;flex:none} [data-csm-native]{position:absolute!important;width:1px!important;height:1px!important;min-width:0!important;min-height:0!important;padding:0!important;overflow:hidden!important;clip-path:inset(50%)!important;opacity:0!important;pointer-events:none!important} [data-csm-editor]{min-height:90px!important;max-height: min(40vh,300px)!important;overflow-y:auto!important;box-sizing:border-box!important;}

@media(max-width:380px){#csm-bar{font-size:11px;gap:3px;padding-left:7px;padding-right:7px}}

`; (D.head||D.documentElement).append(style);

const icon = type => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${type==='clock'?'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>':'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 8h.1M16 8h.1M12 12h.1M8 16h.1M16 16h.1" stroke-width="3"/>'}</svg>`;

const pendingCosts=new Map(), failedRooms=new Set();

const journalPrefix=prefix+'pending:';

function journal(r,q){try{sessionStorage.setItem(journalPrefix+r,JSON.stringify([...q]));}catch{failedRooms.add(r);}}

function recover(r){try{const raw=sessionStorage.getItem(journalPrefix+r);if(!raw)return;const entries=JSON.parse(raw);if(!Array.isArray(entries))return;let q=pendingCosts.get(r)||new Map();for(const e of entries){if(Array.isArray(e)&&typeof e[0]==='string'&&typeof e[1]==='number'&&Number.isFinite(e[1])&&e[1]>=0&&!q.has(e[0]))q.set(...e);}if(q.size){pendingCosts.set(r,q);flushCosts(r);}}catch{failedRooms.add(r);}}

const legacyPrefix=prefix+'legacy:';

const eventPrefix=prefix+'event:';

const eventRoom=r=>eventPrefix+encodeURIComponent(r)+':';

const eventKey=(r,k)=>eventRoom(r)+encodeURIComponent(k);

function storedCost(r,k){const raw=localStorage.getItem(eventKey(r,k));if(raw!==null){const v=JSON.parse(raw);if(typeof v!=='number'||!Number.isFinite(v)||v<0)throw Error('Invalid event');return v;}return ledger(r,false).events[k];}

const ledgerCache=new Map();

function invalidateLedger(r){ledgerCache.delete(r);}

function ledger(r,includeEvents=true){

 const raw=localStorage.getItem(prefix+r);const x=raw===null?{events:{}}:JSON.parse(raw);

 if(!x||!x.events||typeof x.events!=='object'||Array.isArray(x.events)||Object.values(x.events).some(v=>typeof v!=='number'||!Number.isFinite(v)||v<0))throw Error('Invalid ledger');

 const l={...x,events:Object.assign(Object.create(null),x.events)};

 if(!includeEvents)return l;

 const cached=ledgerCache.get(r);if(cached&&cached.raw===raw)return cached.value;

 const base=eventRoom(r);let damaged=false;

 for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(!key?.startsWith(base))continue;try{const value=JSON.parse(localStorage.getItem(key));if(typeof value!=='number'||!Number.isFinite(value)||value<0)throw Error('Invalid event');l.events[decodeURIComponent(key.slice(base.length))]=value;}catch{damaged=true;}}

 l.damaged=damaged;ledgerCache.delete(r);ledgerCache.set(r,{raw,value:l});while(ledgerCache.size>8)ledgerCache.delete(ledgerCache.keys().next().value);return l;

}

function legacyBase(r){const key=legacyPrefix+r;const saved=localStorage.getItem(key);if(saved!==null){const n=Number(saved);return Number.isFinite(n)&&n>=0?n:null;}const old=read('chud_cum_v3_'+r);const n=typeof old?.sum==='number'&&old.sum>0?old.sum:0;localStorage.setItem(key,String(n));return n;}

const flushing=new Set();

function flushCosts(r){if(flushing.has(r)||!pendingCosts.get(r)?.size)return;flushing.add(r);const write=()=>{const q=pendingCosts.get(r);if(!q?.size)return;try{ledger(r,false);for(const [k,v] of q){if(storedCost(r,k)!==v){localStorage.setItem(eventKey(r,k),JSON.stringify(v));invalidateLedger(r);}}pendingCosts.delete(r);sessionStorage.removeItem(journalPrefix+r);failedRooms.delete(r);}catch{failedRooms.add(r);}};const finish=()=>{flushing.delete(r);if(id===r)paint();};try{if(W.navigator?.locks?.request){W.navigator.locks.request(prefix+r,write).catch(()=>{failedRooms.add(r);}).finally(finish);}else{write();finish();}}catch{failedRooms.add(r);finish();}}

function paint(){if(!bar||!id)return;let l,legacy=null;try{l=ledger(id);legacy=legacyBase(id)||null;}catch{failedRooms.add(id);l={events:{}};}const vals=Object.values(l.events);const total=vals.reduce((a,b)=>a+b,0); const cost=l.damaged&&legacy===null&&vals.length?'약 '+fmt(total):legacy!==null?`약 ${fmt(legacy+total)}`:vals.length?fmt(total):'—'; const values=[turns===null?'—턴':fmt(turns)+'턴',cost+(cost==='—'?'':'개'),balance===null?'잔여 —':'잔여 '+fmt(balance)+'개'];bar.querySelectorAll('[data-value]').forEach((e,i)=>{if(e.textContent!==values[i])e.textContent=values[i];});bar.querySelector('[data-cost]').title=l.damaged?'일부 소비 기록 손상: 정상 기록만 표시':failedRooms.has(id)?'저장 실패: 기록이 누락될 수 있음':legacy!==null?'기존 모바일 유틸 기록의 최초 스냅샷 + 새 확프 관측 소비량(과거 중복 가능). 전체 과거 소비량은 아님.':'새 확프에서 관측한 생성 완료 소비량만 표시. 전체 과거 소비량은 아님.';}

async function get(path,signal){const token=cookie('access_token');if(!token)throw Error('로그인 정보 없음');const headers={authorization:'Bearer '+token,platform:'web','wrtn-locale':'ko-KR'};const wid=cookie('__w_id');if(wid)headers['x-wrtn-id']=wid;const res=await W.fetch('https://crack-api.wrtn.ai'+path,{headers,signal,credentials:'include'});if(!res.ok)throw Error('HTTP '+res.status);return (await res.json()).data;}

async function refresh(){if(!id||D.hidden)return;if(busy){pending=true;return;}busy=true;const r=id,c=new AbortController();controller=c;const timeout=setTimeout(()=>c.abort(),30000);try{const tasks=[];if(Date.now()-lastBalance>3000)tasks.push(get('/crack-cash/crackers',c.signal).then(d=>{if(id===r&&typeof d?.quantity==='number'){balance=d.quantity;lastBalance=Date.now();}}).catch(()=>{if(id===r)balance=null;}));tasks.push((async()=>{let cursor='',n=0;const seen=new Set(), messages=[];for(let i=0;i<300;i++){const d=await get('/crack-gen/v3/chats/'+encodeURIComponent(r)+'/messages?limit=500'+(cursor?'&cursor='+encodeURIComponent(cursor):''),c.signal);if(!Array.isArray(d?.messages))throw Error('메시지 형식');for(const m of d.messages){if(!m._id||seen.has(m._id))continue;seen.add(m._id);messages.push(m);if(m.role==='user')n++;}if(!d.hasNext){if(id===r){turns=n;const prior=observedIds.get(r);if(prior)for(const m of messages){if(!prior.has(m._id)){if(recordCost(r,m)){if(activeBinding?.room===r)noteReceived(activeBinding,m);}else if(m.role==='assistant')noteAssistant(r,m._id);}}observedIds.delete(r);observedIds.set(r,seen);while(observedIds.size>8)observedIds.delete(observedIds.keys().next().value);}return;}if(!d.nextCursor||d.nextCursor===cursor)throw Error('페이지 누락');cursor=d.nextCursor;}throw Error('페이지 한도');})().catch(()=>{if(id===r)turns=null;}));await Promise.all(tasks);}finally{clearTimeout(timeout);busy=false;paint();if(pending){pending=false;queueRefresh(500);}}}

function queueRefresh(ms=1200){clearTimeout(refreshTimer);refreshTimer=setTimeout(refresh,ms);}

const subscriptions=new WeakMap();

let activeBinding=null;

function detachSession(){if(activeBinding)activeBinding.active=false;activeBinding=null;session=null;}

function validCost(r,d){

 if(!d||d.role!=='assistant'||typeof d._id!=='string'||!d._id.trim()||(d.chatId!=null&&d.chatId!==r))return null;

 const raw=d.cashUsage?.total;

 if(typeof raw!=='number'&&(typeof raw!=='string'||!/^\d+(?:\.\d+)?$/.test(raw.trim())))return null;

 const amount=Number(raw);return Number.isFinite(amount)&&amount>=0?amount:null;

}

function recordCost(r,d){const amount=validCost(r,d);if(amount===null)return false;let q=pendingCosts.get(r);if(q?.get(d._id)===amount)return true;try{if(!q?.has(d._id)&&storedCost(r,d._id)===amount)return true;}catch{}if(!q){q=new Map();pendingCosts.set(r,q);}q.set(d._id,amount);journal(r,q);flushCosts(r);return true;}

function noteAssistant(r,key){

 const b=activeBinding;if(!b||b.room!==r||typeof key!=='string')return;

 if(b.seen.has(key))return;

 if(!b.missing.has(key))b.missing.set(key,Date.now());

 while(b.missing.size>128)b.missing.delete(b.missing.keys().next().value);

}

function noteReceived(b,d){

 if(validCost(b.room,d)===null)return;

 b.received=true;b.seen.add(d._id);b.missing.delete(d._id);

 while(b.seen.size>256)b.seen.delete(b.seen.values().next().value);

}

function shouldRetry(b,now){

 return b.attempts<3&&now-b.lastAttempt>=120000&&(!b.received||[...b.missing.values()].some(t=>now-t>=30000));

}

function subscribeCost(binding){

 binding.attempts++;binding.lastAttempt=Date.now();

 try{binding.source.onCharacterMessageGenerated(e=>{try{

  const d=e?.data??e;

  

  const explicit=typeof d?.chatId==='string'&&d.chatId.trim();

  if(!binding.active||activeBinding!==binding){if(explicit&&d.chatId===binding.room&&validCost(binding.room,d)!==null)recordCost(d.chatId,d);return;}

  const r=explicit?d.chatId:(binding.room===room()&&binding.room===id&&!binding.reused?binding.room:null);

  if(r&&r===binding.room&&recordCost(r,d))noteReceived(binding,d);

  lastBalance=0;queueRefresh();

 }catch{}});}catch{}

}

function currentFiber(f){let root=f;while(root?.return)root=root.return;return root?.stateNode?.current===root?.alternate&&f?.alternate?f.alternate:f;}

let lastHook=0;

function hook(){if(Date.now()-lastHook<1000)return;lastHook=Date.now();

 const main=D.querySelector('main');if(!main||!id)return;

 const groups=main.querySelectorAll('[data-message-group-id]');

 const nodes=[groups[0],groups[groups.length-1],editor,editor?.parentElement,main,...main.querySelectorAll('form,textarea,[contenteditable=true]')].filter(Boolean);

 const visited=new Set();let found=null;

 function inspect(f){for(let i=0;f&&i<150&&!visited.has(f);i++,f=f.return){visited.add(f);for(const v of [f.memoizedProps?.value]){if(typeof v?.onCharacterMessageGenerated==='function')return v;}}return null;}

 for(const node of nodes){try{const k=Object.keys(node).find(k=>k.startsWith('__reactFiber$'));const f=node[k];found=inspect(currentFiber(f));if(found)break;}catch{}}

 if(!found){const walker=D.createTreeWalker(main,1);for(let i=0;i<350;i++){const n=walker.nextNode();if(!n)break;try{const k=Object.keys(n).find(k=>k.startsWith('__reactFiber$'));const f=n[k];found=inspect(currentFiber(f));if(found)break;}catch{}}}

 if(!found)return;

 let binding=subscriptions.get(found);

 if(binding){

  if(activeBinding!==binding){detachSession();binding.active=true;if(binding.room!==id){binding.reused=true;binding.received=false;binding.seen.clear();binding.missing.clear();}binding.room=id;activeBinding=binding;session=found;}

  // Bounded recovery: never call an undocumented unsubscribe or retry indefinitely.

  if(shouldRetry(binding,Date.now())){subscribeCost(binding);}

  return;

 }

 detachSession();

 binding={source:found,room:id,active:true,reused:false,received:false,attempts:0,lastAttempt:0,seen:new Set(),missing:new Map()};

 subscriptions.set(found,binding);activeBinding=binding;session=found;

 subscribeCost(binding);

 for(const name of ['onUserMessageCreated','onGenerationError']){try{if(typeof found[name]==='function')found[name](()=>{if(binding.active){lastBalance=0;queueRefresh();}});}catch{}}

 activeBinding=binding;session=found;

}

function restoreModel(){if(model){model.removeAttribute('data-csm-native');model=null;}modelSignature='';}

function modelSync(){const candidates=[...D.querySelectorAll('main button[aria-haspopup="dialog"],main button[aria-haspopup="menu"]')];const b=candidates.find(x=>x.getClientRects().length&&!x.closest('[data-message-group-id], [role="dialog"],#csm-bar')&&x.querySelector('img[src*="/model-icon/"],img[srcset*="/model-icon/"]'));const proxy=bar.querySelector('#csm-model');if(!b){restoreModel();proxy.hidden=true;return;}if(model!==b){restoreModel();model=b;}const img=b.querySelector('img[src*="/model-icon/"],img[srcset*="/model-icon/"]');const score=[...b.querySelectorAll('span,div,p')].filter(x=>!x.children.length&&/^\d{1,3}$/.test(x.textContent.trim())).pop();const sig=img.getAttribute('src')+'|'+img.getAttribute('srcset')+'|'+(score?.textContent||'')+'|'+(score?getComputedStyle(score).color:'');if(sig!==modelSignature){modelSignature=sig;proxy.replaceChildren();const copy=img.cloneNode(false);copy.removeAttribute('class');copy.removeAttribute('style');proxy.append(copy);if(score){const s=D.createElement('span');s.textContent=score.textContent.trim();s.style.color=getComputedStyle(score).color;s.style.fontWeight='600';proxy.append(s);}}proxy.hidden=false;if(!b.hasAttribute('data-csm-native'))b.setAttribute('data-csm-native','');}

let lastOwnHeight=null;function resize(){if(!editor||editor.tagName!=='TEXTAREA')return;if(lastOwnHeight!==null&&editor.style.height!==lastOwnHeight)return;editor.style.height='auto';editor.style.height=Math.min(Math.max(editor.scrollHeight,90),Math.min(innerHeight*.4,300))+'px';lastOwnHeight=editor.style.height;}

let originalHeight='';function cleanup(){restoreModel();if(editor){editor.removeEventListener('input',resize);editor.removeAttribute('data-csm-editor');if(editor.tagName==='TEXTAREA'&&editor.style.height===lastOwnHeight)editor.style.height=originalHeight;lastOwnHeight=null;}bar?.remove();bar=null;editor=null;shell=null;}

function scan(){const r=room();if(r!==id){controller?.abort();lastHook=0;detachSession();cleanup();id=r;turns=null;balance=null;lastBalance=0;if(r){recover(r);queueRefresh(300);}}if(!id)return;try{hook();}catch(e){console.warn('[Pocket HUD] event',e);}const e=[...D.querySelectorAll('main .__chat_input_textarea,main textarea[placeholder*="메시지"],main [contenteditable="true"].ProseMirror,main [contenteditable="true"].tiptap')].filter(x=>!x.closest('[role="dialog"],[data-message-group-id]')&&x.getClientRects().length).pop();if(!e){if(editor&&!editor.isConnected)cleanup();return;}const s=e.closest('form')||e.closest('div.flex.flex-col.rounded-lg.border,div.rounded-lg.border.bg-background')||e.parentElement;if(e!==editor||s!==shell||!bar?.isConnected){cleanup();editor=e;shell=s;originalHeight=e.style.height;e.setAttribute('data-csm-editor','');e.addEventListener('input',resize);resize();bar=D.createElement('div');bar.id='csm-bar';bar.innerHTML=`<button type="button" id="csm-model" aria-label="채팅 모델 선택" hidden></button><span class="csm-part">${icon('clock')}<span data-value></span></span><span class="csm-sep">|</span><span class="csm-part" data-cost>${icon('cookie')}<span data-value></span></span><span class="csm-sep">|</span><span class="csm-part">${icon('cookie')}<span data-value></span></span>`;shell.prepend(bar);bar.querySelector('#csm-model').addEventListener('click',()=>model?.click());bar.addEventListener('click',ev=>{if(!ev.target.closest('button')){lastBalance=0;queueRefresh(0);}});paint();}try{modelSync();}catch{restoreModel();const proxy=bar?.querySelector('#csm-model');if(proxy)proxy.hidden=true;}const groups=D.querySelectorAll("main [data-message-group-id]");const sig=id+":"+groups.length+":"+(groups[groups.length-1]?.getAttribute("data-message-group-id")||"");if(sig!==lastGroupSignature){lastGroupSignature=sig;lastBalance=0;queueRefresh();}}

let lastGroupSignature=null;const observedIds=new Map();

function schedule(){if(timer)return;timer=setTimeout(()=>{timer=0;try{scan();}catch(e){console.warn('[Pocket HUD]',e);}},180);}

const observer=new MutationObserver(records=>{if(records.some(m=>!m.target.closest?.('#csm-bar')&&!m.target.closest?.('[data-message-group-id] .wrtn-markdown')))schedule();});observer.observe(D.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['src','srcset']});

setInterval(()=>{if(!D.hidden)schedule();},1500);setInterval(()=>{if(!D.hidden&&id&&!busy){invalidateLedger(id);queueRefresh(0);}for(const r of pendingCosts.keys())flushCosts(r);},60000);D.addEventListener('visibilitychange',()=>{if(!D.hidden){ledgerCache.clear();lastHook=0;schedule();lastBalance=0;queueRefresh();}});W.addEventListener('popstate',schedule);W.addEventListener('storage',e=>{if(e.key===null){ledgerCache.clear();paint();return;}for(const r of ledgerCache.keys())if(e.key===prefix+r||e.key.startsWith(eventRoom(r)))invalidateLedger(r);if(id&&(e.key===prefix+id||e.key.startsWith(eventRoom(id))))paint();});try{const keys=Array.from({length:sessionStorage.length},(_,i)=>sessionStorage.key(i));for(const k of keys)if(k?.startsWith(journalPrefix))recover(k.slice(journalPrefix.length));}catch{}schedule();

// Test build: update notification disabled.

})();