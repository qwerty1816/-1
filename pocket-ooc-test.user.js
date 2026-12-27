// ==UserScript==
// @name         포켓OOC (테스트)
// @namespace    local.crack.pocket-ooc
// @version      0.0.21
// @description  공용·방별 OOC 보관 및 수동 삽입 테스트
// @match        https://crack.wrtn.ai/*
// @match        https://crack.wrtn.com/*
// @run-at       document-start
// @grant        none
// @inject-into  page
// @sandbox      raw
// ==/UserScript==
(() => {
  'use strict';
  // Read only responses already requested by the site's native shortcut hub.
  // No new HTTP requests, tokens, or server-side writes.
  const cache=new Map(), metadata=new Map();
  let activeSelection=null, onObserved=null;
  // Kept as a no-op so the already verified control-flow is unchanged.
  function trace(){}
  function selectedURL(value,method='GET'){
    try{const u=new URL(String(value),location.href),id=activeSelection?.sourceId;
      return String(method).toUpperCase()==='GET'&&!!id&&/^[a-f0-9]{24}$/i.test(id)&&['crack-api.wrtn.ai','crack-api.wrtn.com','crack.wrtn.ai','crack.wrtn.com'].includes(u.hostname)&&u.pathname.split('/').includes(id);
    }catch{return false;}
  }
  function recoverDetail(value,url){
    // Only a GET whose path contains the exact selected public source ID
    // permits binding a prompt-only response back to that source. Never guess.
    const source=activeSelection;if(!source||!selectedURL(url))return false;
    const known=metadata.get(source.sourceId)||source;
    if(!known.title||norm(known.title)!==norm(source.title))return false;
    const q=[value],seen=new WeakSet(),matches=[];let remaining=2000;
    while(q.length&&remaining--){const x=q.pop();if(!x||typeof x!=='object'||seen.has(x))continue;seen.add(x);
      if(Array.isArray(x)){continue;} // a detail request must not select arbitrary records from a list
      if(typeof x.prompt==='string'&&x.prompt.trim()){
        const id=x._id||x.id;if(id&&id!==source.sourceId)continue;
        if(typeof x.name==='string'&&norm(x.name)!==norm(known.title))continue;
        if(typeof x.description==='string'&&known.description&&norm(x.description)!==norm(known.description))continue;
        matches.push({text:x.prompt});
      }
      for(const v of Object.values(x))if(v&&typeof v==='object'&&!Array.isArray(v))q.push(v);
    }
    if(matches.length!==1)return false;
    const item={...known,sourceId:source.sourceId,title:known.title,description:known.description||source.description||'',author:known.author||source.author||'',text:matches[0].text};
    cache.set(item.sourceId,item);trace('selected-detail-read',{length:item.text.length});return true;
  }
  function ingest(value,url,status){
    collect(value);
    if(activeSelection)recoverDetail(value,url);
    if(onObserved)onObserved();
  }
  const norm=v=>typeof v==='string'?v.trim().replace(/^\/\s*/,'').replace(/\s+/g,' '):'';
  const str=v=>typeof v==='string'?v:'';
  function hubURL(value,method='GET'){
    try{const u=new URL(String(value),location.href);return String(method).toUpperCase()==='GET'&&['crack-api.wrtn.ai','crack-api.wrtn.com','crack.wrtn.ai','crack.wrtn.com'].includes(u.hostname)&&/^\/(?:crack-gen\/)?shortcut-commands(?:\/|$)/.test(u.pathname);}catch{return false;}
  }
  function record(v){
    if(!v||typeof v!=='object'||typeof v._id!=='string'||typeof v.name!=='string'||!norm(v.name))return null;
    return {sourceId:v._id,title:v.name,description:str(v.description),author:str(v.nickname),text:str(v.prompt)};
  }
  function collect(value,output=cache,limit=16000){
    const q=[value],seen=new WeakSet();
    while(q.length&&limit--){const x=q.pop();if(!x||typeof x!=='object'||seen.has(x))continue;seen.add(x);const r=record(x);if(r){
      if(output===cache){const old=metadata.get(r.sourceId)||{};metadata.set(r.sourceId,{...old,...r,description:r.description||old.description||'',author:r.author||old.author||'',text:r.text||old.text||''});}
      if(r.text.trim())output.set(r.sourceId,{...(metadata.get(r.sourceId)||{}),...r,description:r.description||metadata.get(r.sourceId)?.description||'',author:r.author||metadata.get(r.sourceId)?.author||''});
    }if(Array.isArray(x)){for(const v of x)q.push(v);}else for(const k of Object.keys(x)){const d=Object.getOwnPropertyDescriptor(x,k);if(d&&'value' in d&&d.value&&typeof d.value==='object')q.push(d.value);}}
    while(output.size>1000)output.delete(output.keys().next().value);
    while(metadata.size>8000)metadata.delete(metadata.keys().next().value);
  }
  function findRecord(hint,records=cache){
    if(hint.sourceId){const x=records.get(hint.sourceId);return x&&(!hint.title||norm(x.title)===norm(hint.title))?x:null;}
    if(!hint.title||(!hint.description&&!hint.author))return null;
    let a=[...records.values()].filter(x=>norm(x.title)===norm(hint.title));
    if(hint.description)a=a.filter(x=>norm(x.description)===norm(hint.description));
    if(hint.author)a=a.filter(x=>norm(x.author)===norm(hint.author));
    return a.length===1?a[0]:null;
  }
  function observeHub(){
    try{const original=window.fetch;if(typeof original==='function'){window.fetch=function(input,init){
      const p=Reflect.apply(original,this,arguments);const url=typeof input==='string'||input instanceof URL?input:input?.url;const method=init?.method||input?.method||'GET';
      if(hubURL(url,method)||selectedURL(url,method)){
        p.then(r=>{if(r.ok)r.clone().json().then(x=>ingest(x,r.url||url,r.status)).catch(()=>{});}).catch(()=>{});
      }return p;};}}catch{}
    try{const proto=XMLHttpRequest.prototype,original=proto.open,requests=new WeakMap();proto.open=function(method,url){
      const result=Reflect.apply(original,this,arguments),marker={};requests.set(this,marker);
      if(hubURL(url,method)||selectedURL(url,method)){
        this.addEventListener('load',function(){try{if(requests.get(this)!==marker)return;const finalURL=this.responseURL||url;if(this.status>=200&&this.status<300&&(hubURL(finalURL,method)||selectedURL(finalURL,method))){
          const value=this.responseType==='json'?this.response:JSON.parse(this.responseText);ingest(value,finalURL,this.status);
        }}catch{}},{once:true});
      }return result;};}catch{}
  }
  observeHub();
  let pocketLocalSend=null,pocketLocalSent=null;
  const pocketNativeSend=WebSocket.prototype.send;
  WebSocket.prototype.send=function(data){
    let result=null;
    try{result=pocketLocalSend?.(data)||null;}catch{
      // An unexpected local adapter error must not interfere with native
      // traffic; staged data remains available for user recovery.
      result=null;
    }
    if(result?.blocked)return;
    const open=this.readyState===1;
    const sent=result?.wire?Reflect.apply(pocketNativeSend,this,[result.wire]):Reflect.apply(pocketNativeSend,this,arguments);
    if(open&&result?.room)try{pocketLocalSent?.(result.room);}catch{}
    return sent;
  };
  function boot(){
  if (document.getElementById('pocket-ooc-host')) return;
  const KEY = 'crack.pocket.ooc.v1', POS = KEY + '.pos', PREF=KEY+'.pref', SIZE=KEY+'.size';
  const ICON_SIZE=34, DEFAULT_SIZE={w:320,h:390};
  let panelSize={...DEFAULT_SIZE};try{const p=JSON.parse(localStorage.getItem(SIZE)||'null');if(p&&Number.isFinite(p.w)&&Number.isFinite(p.h)&&p.w>0&&p.h>0)panelSize={w:Math.min(8192,p.w),h:Math.min(8192,p.h)};}catch{}
  let prefs={float:true,tab:true};try{const p=JSON.parse(localStorage.getItem(PREF)||'null');if(p&&typeof p.float==='boolean'&&typeof p.tab==='boolean'&&(p.float||p.tab))prefs=p;}catch{}
  const POP = '[data-slash-command-suggestion-popup]';
  const ACTION = '[data-slash-command-row-actions="true"]';
  const EXCLUDED = '[data-message-group-id],[role="dialog"],.wrtn-markdown,#pocket-ooc-host';
  const SELECTOR = '.__chat_input_textarea[contenteditable=true],.tiptap.ProseMirror[contenteditable=true],[contenteditable=true][data-placeholder*=메시지],textarea[placeholder*=메시지]';
  const room = () => location.pathname.match(/\/(?:episodes|chats|c)\/([a-f0-9]{24})(?:\/|$)/i)?.[1] || '';
  const visible = e => !!e?.isConnected && !!e.getClientRects().length;
  const uid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  const clean = x => typeof x === 'string' ? x : '';
  const el = (tag, text, cls) => { const e=document.createElement(tag); if(text!==undefined)e.textContent=text; if(cls)e.className=cls; return e; };
  const btn = (text, cb, cls) => {const b=el('button',text,cls);b.type='button';b.addEventListener('click',cb);return b;};
  let pendingPreview=null, hiddenNative=[], editReturn=null, scrollCleanup=null;
  let storageOK=true, state=[], scope='all', search='', category='', favorite=false, sort='recent', editing=null, currentRoot=null, mode='float', lastRoom=room(), menuSource=null;
  function load(){
    try{const raw=localStorage.getItem(KEY);const data=raw===null?[]:JSON.parse(raw);if(!Array.isArray(data))throw Error();state=data;storageOK=true;}
    catch{storageOK=false;}
  }
  function commit(next){
    if(!storageOK){notice('저장소를 읽을 수 없어요. 기존 데이터를 보호하기 위해 저장을 중단했어요.');toast('포켓OOC 저장소 읽기 실패');return false;}
    try{localStorage.setItem(KEY,JSON.stringify(next));state=next;return true;}catch{notice('저장 실패: 저장 공간을 확인해 주세요. 편집 내용은 유지됩니다.');toast('저장 실패: 기존 저장 내용은 유지했어요.');return false;}
  }
  load();
  const css = `
:host{font-family:-apple-system,BlinkMacSystemFont,"Noto Sans KR",sans-serif;color:#603947;font-size:14px;line-height:1.45;box-sizing:border-box}
*,*:before,*:after{box-sizing:border-box}[hidden]{display:none!important}
button,input,textarea,select{font:inherit}button{cursor:pointer;touch-action:manipulation}
.launch{position:fixed;right:15px;bottom:140px;width:34px;height:34px;display:grid;place-items:center;border:0;padding:0;background:transparent;border-radius:50%;color:#E7B6CA;box-shadow:none;z-index:2147482001;touch-action:none;font-size:20px;pointer-events:auto;min-height:34px}
.launch:hover,.launch:focus-visible{background:transparent}.launch{width:34px!important;height:34px!important;min-width:34px!important;min-height:34px!important;max-width:34px!important;max-height:34px!important;padding:0!important;border:0!important;}.launch svg{display:block;width:28px!important;height:28px!important;pointer-events:none}
.panel{position:fixed;right:12px;bottom:195px;width:min(320px,calc(100vw - 24px));max-height:min(390px,calc(100dvh - 40px));display:flex;flex-direction:column;overflow:hidden;background:#fff8fa;color:#603947;border:1px solid #e9bdcc;box-shadow:0 12px 42px #501e3738;border-radius:20px;z-index:2147483646;pointer-events:auto}
.panel:not(.inline) .body{flex:1}.panel:not(.inline) .head{flex-shrink:0}.panel:not(.inline) .status{flex-shrink:0;max-height:52px;overflow:auto}
.resize-grip{position:absolute;top:0;left:0;width:24px;height:24px;padding:0;min-height:0;display:flex;align-items:flex-start;justify-content:flex-start;background:transparent!important;border:0!important;border-radius:0;cursor:nwse-resize;touch-action:none;z-index:2;color:#b46383}
.resize-grip:before{content:"";display:block;width:13px;height:13px;margin:5px;border-top:2px solid currentColor;border-left:2px solid currentColor;border-radius:4px 0 0 0;pointer-events:none}

.import-action{position:fixed;display:block;z-index:2147483647;pointer-events:auto;touch-action:none;padding:6px 9px;min-height:0;white-space:nowrap;text-align:left;overflow:hidden;border:0!important;border-radius:0!important;background:transparent!important;color:inherit;font-size:13px;font-weight:500;box-shadow:none!important}.import-action:hover,.import-action:focus-visible{background:transparent!important;text-decoration:underline;text-underline-offset:3px}
.panel.inline{position:relative;inset:auto;width:100%;max-height:min(270px,48dvh);box-shadow:none;border-radius:0;z-index:auto}.panel.inline .head{padding:6px 10px}.panel.inline .body{padding:8px}.panel.inline .head strong{font-size:14px}
.head{display:flex;align-items:center;padding:15px 14px 12px;gap:9px;background:#f9e4eb;border-bottom:1px solid #efd0dc}.head strong{font-size:15px;flex:1}.panel:not(.inline) .head{padding-left:22px}.panel[data-narrow] .head{gap:5px;flex-wrap:wrap;padding:12px 8px 8px 20px}.panel[data-narrow] .head strong{font-size:13px;min-width:58px}.panel[data-narrow] .head button{padding:4px 6px;font-size:12px;min-height:28px}.panel[data-narrow] .head small{font-size:10px}.panel[data-narrow] .body{padding:8px}.head small{color:#96677a;font-size:11px}
.body{overflow:auto;overscroll-behavior:contain;padding:12px;min-height:0}.row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.row>*{min-width:0}
button{border:1px solid #e7c1ce;border-radius:10px;padding:7px 10px;background:#fff;color:#754354;min-height:34px}button:hover,button:focus-visible{background:#f9e5ec}button.active,button.primary{background:#b46383;color:white;border-color:#b46383}button:disabled{opacity:.45;cursor:default}
input,select,textarea{background:white;color:#603947;border:1px solid #e9c5d2;border-radius:10px;padding:9px;width:100%;outline-color:#b46383;min-width:0}textarea{resize:vertical;min-height:130px;white-space:pre-wrap}
.search{margin-bottom:9px}.filters{margin:8px 0}.filters select{flex:1;width:auto}.card{background:white;border:1px solid #efd6df;border-radius:13px;padding:11px;margin:8px 0}.card h3{margin:0;font-size:14px;overflow-wrap:anywhere;flex:1}.desc{color:#986e7d;font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere;margin:5px 0}.preview{white-space:pre-wrap;overflow-wrap:anywhere;max-height:140px;overflow:auto;padding:9px;background:#fff0f5;border-radius:9px;font-size:12px;margin:8px 0}.empty{padding:18px 6px;text-align:center;color:#906b78}.status{min-height:0;color:#9b3f63;font-size:12px;white-space:pre-wrap;padding:0 13px 7px}.status:empty{display:none}.toast{position:fixed;right:12px;bottom:90px;max-width:min(300px,calc(100vw - 24px));padding:10px 13px;background:#3E2C38;color:#F9E4EB;border:1px solid #B4819C;border-radius:10px;box-shadow:0 4px 14px #0004;z-index:2147483647;pointer-events:none;white-space:pre-wrap;font-size:12px}.field{display:block;font-weight:600;margin:8px 0 4px}.hint{font-size:12px;font-weight:400;color:#8b6170;margin:5px 0}.foot{display:flex;gap:7px;margin-top:9px}.foot button{flex:1}.count{text-align:right;font-size:11px;color:#96677a}.fav{color:#a3486b}.danger{color:#a02f49}

.panel.inline.compact{max-height:min(300px,50dvh)}
.panel.inline.compact .head{padding:5px 6px;gap:4px;flex:0 0 auto;flex-wrap:nowrap}
.panel.inline.compact .compact-search{height:32px;min-height:32px;margin:0;padding:4px 7px;border-radius:8px;font-size:13px;flex:1;width:0;min-width:64px}
.panel.inline.compact .head button{padding:3px 7px;min-height:32px;border-radius:7px;font-size:12px;flex:none;white-space:nowrap}
.panel.inline.compact .body{padding:3px 7px;min-height:0;flex:1;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.compact-drawer{padding:4px 0 6px;border-bottom:1px solid #efd0dc}.compact-scopes{gap:4px}.compact-selects{gap:4px;margin-top:4px;flex-wrap:nowrap}
.compact-drawer button,.compact-actions button{min-height:29px;padding:3px 7px;border-radius:7px;font-size:12px}.compact-selects select{padding:4px 6px;font-size:12px;flex:1;width:0;min-width:0;border-radius:7px}
.compact-list{padding:0}.compact-card{padding:5px 1px;border-bottom:1px solid #efd6df}.compact-card:last-child{border-bottom:0}
.compact-line{display:flex;align-items:center;gap:4px;min-height:34px}.compact-main{min-width:0;flex:1}.compact-main h3{line-height:1.3;font-size:14px;margin:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.compact-desc{font-size:11px;color:#986e7d;line-height:1.3;margin:2px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.compact-line button{flex:none;padding:3px 7px;border-radius:7px;min-height:31px;font-size:12px}.compact-line .compact-heart,.compact-line .compact-more{background:transparent;border:0;padding:4px;min-width:27px;font-size:16px}
.compact-details{padding:4px 0 2px}.compact-details .desc{margin:2px 0 5px;font-size:11px}.compact-details .preview{margin:5px 0;max-height:125px}.compact .empty{padding:13px 5px}.compact .status{padding:3px 7px;font-size:11px}

/* Standalone editor: not constrained by the native suggestion popup.
   Only the body scrolls; the actual visible viewport controls its geometry. */
.editor-scrim{position:fixed;inset:0;background:#160d14a6;z-index:2147483645;pointer-events:auto;touch-action:none}
.panel.editor{position:fixed;right:auto;bottom:auto;max-width:none;max-height:none;border-radius:16px;overscroll-behavior:contain}
.panel.editor .head{padding:9px 12px;min-height:43px;gap:7px;flex:0 0 auto}
.panel.editor .head strong{font-size:15px}.panel.editor .head small{font-size:11px}
.panel.editor .body{flex:1 1 0;min-height:0;padding:7px 12px 10px;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
.panel.editor .field{font-size:13px;margin:5px 0 7px}
.panel.editor input,.panel.editor select,.panel.editor textarea{font-size:16px;line-height:1.4;padding:7px 9px;margin-top:3px;scroll-margin:8px}
.panel.editor textarea{display:block;height:var(--edit-text-height,230px);min-height:100px;max-height:none;resize:vertical;overscroll-behavior:contain}
.panel.editor .count{margin-top:-4px;margin-bottom:7px}
.editor-options{border:1px solid #efd6df;border-radius:10px;padding:7px 9px;background:#fffafd}
.editor-options summary{font-size:12px;color:#8b6170;cursor:pointer;padding:3px 0;touch-action:manipulation}
.panel.editor .foot{flex:0 0 auto;margin:0;padding:8px 12px;background:#f9e4eb;border-top:1px solid #efd0dc}
.panel.editor .foot button{min-height:36px;padding:5px 10px}
.panel.editor .status{padding:3px 12px;max-height:48px;overflow:auto}.panel.editor .status:empty{display:none}
/* Pocket's own controls use the rose palette, not the OS select popup. */
:host{color-scheme:light;scrollbar-color:#c5839e #f9e5ec;scrollbar-width:thin}
.panel input::placeholder,.panel textarea::placeholder{color:#b68b9c;opacity:1}
.panel input[type=checkbox]{accent-color:#b46383}
.panel :is(.preview,textarea,.status,.category-strip){scrollbar-color:#c5839e #f9e5ec;scrollbar-width:thin}
.panel :is(.preview,textarea,.status,.category-strip)::-webkit-scrollbar{width:5px;height:5px}
.panel :is(.preview,textarea,.status,.category-strip)::-webkit-scrollbar-thumb{background:#c5839e;border-radius:10px}
.panel :is(.preview,textarea,.status,.category-strip)::-webkit-scrollbar-track{background:#f9e5ec;border-radius:10px}
.panel .body{scrollbar-width:none}.panel .body::-webkit-scrollbar{display:none;width:0}
.rose-scroll{position:absolute;right:2px;width:8px;pointer-events:none;z-index:3;touch-action:none}
.rose-scroll:before{content:"";position:absolute;inset:0 auto 0 2px;width:4px;border-radius:5px;background:#f2d9e4}
.rose-scroll-thumb{position:absolute;right:0;width:8px;pointer-events:auto;cursor:ns-resize;touch-action:none}
.rose-scroll-thumb:before{content:"";position:absolute;inset:0 auto 0 2px;width:4px;border-radius:5px;background:#bd7795}
.category-strip{display:flex;align-items:center;gap:5px;overflow-x:auto;overflow-y:hidden;max-width:100%;min-width:0;white-space:nowrap;padding:3px 0 5px;scrollbar-width:none;scroll-behavior:auto;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain}
.category-strip::-webkit-scrollbar{display:none;height:0}
.category-strip button{flex:none;font-size:12px;line-height:1.25;min-height:29px;padding:5px 9px;border-radius:15px;background:#fff5f8;border:1px solid #efd0dc;color:#91516b;max-width:230px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.category-strip button.active{background:#b46383;color:white;border-color:#b46383}
.category-block{margin:5px 0 0}.compact .category-block{margin:0}.compact .category-strip{padding:3px 0}
.compact .category-strip button{min-height:26px;font-size:11px;padding:3px 8px}
.category-copy{font-size:11px;color:#a2647d;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rose-choice{position:relative;min-width:0;flex:1}.rose-choice-toggle{display:flex;align-items:center;justify-content:space-between;gap:7px;width:100%;text-align:left}
.rose-choice-toggle span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rose-chevron{width:7px;height:7px;flex:none;display:block;border-right:1.7px solid #b46383;border-bottom:1.7px solid #b46383;transform:rotate(45deg);margin:0 3px 3px}
.rose-choice-toggle[aria-expanded=true] .rose-chevron{transform:rotate(225deg);margin-top:4px}
.rose-options{border:1px solid #ebc4d3;border-radius:9px;padding:3px;margin-top:4px;background:#fff0f5;display:flex;flex-direction:column;gap:2px}
.rose-options button{width:100%;margin:0;padding:6px 8px;border:0;border-radius:6px;text-align:left;min-height:29px;background:transparent;color:#754354;font-size:12px}
.rose-options button.active{background:#b46383;color:white}.rose-options button:disabled{opacity:.45}
.filters .rose-choice{flex:1}.compact-selects .rose-choice{flex:1}.compact-selects .rose-choice-toggle{font-size:12px;padding:4px 7px;min-height:30px}
.panel.editor .rose-choice{margin-top:4px}.panel.editor .rose-choice-toggle{font-size:14px;min-height:34px}.panel.editor .rose-options button{font-size:14px}
.rose-gear{display:grid;place-items:center;color:#b46383!important}.rose-gear svg{display:block;width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.panel .foot{align-items:stretch}
/* Floating library shares the slim row list with the inline shortcut tab.
   The toolbar is a non-scrolling sibling of the list, not part of it. */
.panel.float-list .head{flex:0 0 auto;padding:9px 10px 8px 22px;gap:6px}
.panel.float-list .head strong{font-size:14px}.panel.float-list .head button{min-height:29px;padding:4px 7px;font-size:12px;border-radius:8px}
.float-tools{flex:0 0 auto;min-width:0;max-height:55%;overflow-y:auto;overscroll-behavior:contain;padding:5px 8px 4px;background:#fff8fa;border-bottom:1px solid #efd6df;scrollbar-color:#c5839e #f9e5ec;scrollbar-width:thin}
.float-tools::-webkit-scrollbar{width:4px}.float-tools::-webkit-scrollbar-thumb{background:#c5839e;border-radius:5px}
.float-search-row{display:flex;align-items:center;gap:4px;min-width:0}
.float-search-row .compact-search{flex:1;min-width:0;width:0;margin:0;padding:5px 7px;height:32px;font-size:13px;border-radius:8px}
.float-search-row button{flex:none;white-space:nowrap;min-height:32px;padding:4px 7px;border-radius:8px;font-size:12px}
.float-tools .category-block{margin:2px 0 0}.float-tools .category-strip{padding:3px 0}
.float-tools .category-strip button{font-size:11px;min-height:26px;padding:4px 8px}
.float-tools .compact-drawer{border:0;padding:4px 0 1px}
.panel.float-list .body{flex:1 1 0;min-height:0;padding:3px 9px;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.panel.float-list .compact-card{padding:4px 1px}
.panel.float-list .compact-line{min-height:36px;gap:5px}
.panel.float-list .compact-line button{min-height:34px}
.panel.float-list .compact-desc{font-size:11px;line-height:1.3}
.panel.float-list .compact-line .compact-main{min-width:0}
.panel.float-list[data-narrow] .head{padding:9px 7px 7px 20px}
.panel.float-list[data-narrow] .head strong{min-width:0;font-size:13px}
.panel.float-list[data-narrow] .float-search-row button{padding:4px 5px}
.panel.float-list[data-narrow] .compact-line{gap:2px}
.panel.float-list[data-narrow] .compact-line button{padding:3px 5px}
@media(max-width:480px){.head{padding:12px}.panel.editor{border-radius:13px}}
`;
  const host=el('div');host.id='pocket-ooc-host';host.style.cssText='position:fixed;inset:0;z-index:2147483647;pointer-events:none;';document.documentElement.append(host);
  const shadow=host.attachShadow({mode:'open'});shadow.append(el('style',css));
  const tabStyle=el('style', '[data-pocket-ooc-tab]{background:transparent!important;border:0!important;border-bottom:2px solid transparent!important;border-radius:0!important;box-shadow:none!important;cursor:pointer;white-space:nowrap;flex:none;}[data-pocket-ooc-tab][aria-pressed="true"]{border-bottom-color:currentColor!important;font-weight:600!important;}[data-pocket-ooc-tab]:hover,[data-pocket-ooc-tab]:focus-visible{background:transparent!important;text-decoration:underline;text-underline-offset:3px;}');
  (document.head||document.documentElement).append(tabStyle);
  function styleTab(tab,tabs){
    const native=[...tabs.querySelectorAll('[role="tab"]')];const reference=native.find(t=>t.getAttribute('aria-selected')!=='true')||native[0];
    if(!reference)return;const st=getComputedStyle(reference);
    tab.style.color=st.color;tab.style.fontFamily=st.fontFamily;tab.style.fontSize=st.fontSize;tab.style.lineHeight=st.lineHeight;tab.style.padding=st.padding;tab.style.margin=st.margin;
  }

  function toggleLauncher(){if(currentRoot&&mode==='float')close();else open('float');}
  const launcher=el('button','','launch');launcher.type='button';launcher.setAttribute('aria-label','포켓OOC 열기');
  launcher.innerHTML='<svg viewBox="0 0 84 84" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><circle cx="42" cy="42" r="39" fill="#3E2C38" stroke="#B4819C" stroke-width="3"/><g fill="none" stroke="#E7B6CA" stroke-width="3.1" stroke-linecap="round" stroke-linejoin="round"><rect x="20" y="24" width="44" height="36" rx="6"/><path d="M35 33 28 51M44 35h12m-12 8h12m-12 8h8"/></g></svg>';
  shadow.append(launcher);
  try{const p=JSON.parse(localStorage.getItem(POS)||'null');if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y)){launcher.style.left=Math.max(0,Math.min(innerWidth-ICON_SIZE,p.x))+'px';launcher.style.top=Math.max(0,Math.min(innerHeight-ICON_SIZE,p.y))+'px';launcher.style.right='auto';launcher.style.bottom='auto';}}catch{}
  let drag=null,suppressClick=0;
  launcher.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.stopPropagation();const r=launcher.getBoundingClientRect();drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top,moved:false};try{launcher.setPointerCapture(e.pointerId);}catch{}});
  launcher.addEventListener('pointermove',e=>{if(!drag||drag.id!==e.pointerId)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.hypot(dx,dy)>6)drag.moved=true;if(!drag.moved)return;e.stopPropagation();launcher.style.left=Math.max(0,Math.min(innerWidth-ICON_SIZE,drag.left+dx))+'px';launcher.style.top=Math.max(0,Math.min(innerHeight-ICON_SIZE,drag.top+dy))+'px';launcher.style.right='auto';launcher.style.bottom='auto';});
  launcher.addEventListener('pointerup',e=>{if(!drag||drag.id!==e.pointerId)return;e.stopPropagation();if(drag.moved){suppressClick=Date.now()+350;const r=launcher.getBoundingClientRect();try{localStorage.setItem(POS,JSON.stringify({x:r.left,y:r.top}));}catch{}}drag=null;});
  launcher.addEventListener('pointercancel',()=>{drag=null;});
  launcher.addEventListener('click',e=>{e.stopPropagation();e.preventDefault();if(Date.now()>suppressClick)toggleLauncher();});
  window.addEventListener('resize',()=>{const r=launcher.getBoundingClientRect();if(r.right>innerWidth||r.bottom>innerHeight){launcher.style.left=Math.max(0,Math.min(innerWidth-ICON_SIZE,r.left))+'px';launcher.style.top=Math.max(0,Math.min(innerHeight-ICON_SIZE,r.top))+'px';launcher.style.right='auto';launcher.style.bottom='auto';}},{passive:true});
  function viewport(){
    const v=window.visualViewport;
    return {w:Math.max(1,v?.width||innerWidth),h:Math.max(1,v?.height||innerHeight),x:v?.offsetLeft||0,y:v?.offsetTop||0};
  }
  function sizeBounds(v=viewport()){
    const maxW=Math.max(1,Math.floor(v.w-24));
    const maxH=Math.max(1,Math.floor(v.h-24));
    return {minW:Math.min(200,maxW),maxW,minH:Math.min(150,maxH),maxH};
  }
  function clampSize(size,b=sizeBounds()){
    return {w:Math.round(Math.max(b.minW,Math.min(b.maxW,size.w))),h:Math.round(Math.max(b.minH,Math.min(b.maxH,size.h)))};
  }
  function editorGeometry(v){
    const margin=v.w<=480?8:16;
    const w=Math.max(1,Math.min(560,Math.floor(v.w-2*margin)));
    const h=Math.max(1,Math.min(670,Math.floor(v.h-2*margin)));
    return {w,h,x:v.x+(v.w-w)/2,y:v.y+(v.h-h)/2,textHeight:Math.max(100,Math.min(340,h-195))};
  }
  function applyPanelSize(){
    const p=currentRoot?.querySelector('.panel:not(.inline)');if(!p)return;
    if(p.classList.contains('editor')){
      const v=viewport(),d=editorGeometry(v),scrim=currentRoot.querySelector('.editor-scrim');
      Object.assign(p.style,{left:d.x+'px',top:d.y+'px',width:d.w+'px',height:d.h+'px',maxWidth:'none',maxHeight:'none',right:'auto',bottom:'auto'});
      p.style.setProperty('--edit-text-height',d.textHeight+'px');
      if(scrim)Object.assign(scrim.style,{left:v.x+'px',top:v.y+'px',width:v.w+'px',height:v.h+'px',right:'auto',bottom:'auto'});
      return;
    }
    const v=viewport(), d=clampSize(panelSize,sizeBounds(v));
    // Keep desktop's original bottom anchor when space permits. A larger panel
    // expands upward first, then toward the bottom; never leave the viewport.
    const bottom=Math.max(12,Math.min(v.w<=480?12:195,v.h-d.h-12));
    p.style.width=d.w+'px';p.style.height=d.h+'px';p.style.maxWidth='none';p.style.maxHeight='none';
    p.style.left=Math.max(v.x,v.x+v.w-d.w-12)+'px';p.style.top=Math.max(v.y,v.y+v.h-d.h-bottom)+'px';p.style.right='auto';p.style.bottom='auto';
    if(d.w<260)p.dataset.narrow='1';else delete p.dataset.narrow;
  }
  function savePanelSize(){try{localStorage.setItem(SIZE,JSON.stringify(panelSize));return true;}catch{notice('창 크기를 저장하지 못했어요.');return false;}}
  function attachResize(panel){
    const grip=el('button','','resize-grip');grip.type='button';grip.setAttribute('aria-label','보관함 크기 조절');grip.title='모서리를 끌어서 크기 조절';
    let g=null;
    grip.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();const r=panel.getBoundingClientRect();g={id:e.pointerId,x:e.clientX,y:e.clientY,w:r.width,h:r.height};try{grip.setPointerCapture(e.pointerId);}catch{}});
    grip.addEventListener('pointermove',e=>{if(!g||g.id!==e.pointerId)return;e.preventDefault();e.stopPropagation();panelSize=clampSize({w:g.w+g.x-e.clientX,h:g.h+g.y-e.clientY});applyPanelSize();});
    function finish(e){if(!g||g.id!==e.pointerId)return;e.stopPropagation();g=null;savePanelSize();}
    grip.addEventListener('pointerup',finish);grip.addEventListener('pointercancel',finish);grip.addEventListener('lostpointercapture',finish);
    grip.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();const d=clampSize(panelSize);const step=e.shiftKey?25:5;panelSize=clampSize({w:d.w+(e.key==='ArrowLeft'?step:e.key==='ArrowRight'?-step:0),h:d.h+(e.key==='ArrowUp'?step:e.key==='ArrowDown'?-step:0)});applyPanelSize();savePanelSize();});
    panel.append(grip);
  }
  window.addEventListener('resize',applyPanelSize,{passive:true});window.visualViewport?.addEventListener('resize',applyPanelSize,{passive:true});window.visualViewport?.addEventListener('scroll',applyPanelSize,{passive:true});
  const toastEl=el('div',undefined,'toast');toastEl.hidden=true;toastEl.setAttribute('role','status');shadow.append(toastEl);let toastTimer;
  function toast(message){clearTimeout(toastTimer);toastEl.style.pointerEvents='none';toastEl.replaceChildren(document.createTextNode(message));toastEl.hidden=false;toastTimer=setTimeout(()=>{toastEl.hidden=true;},4500);}
  function close(){scrollCleanup?.();scrollCleanup=null;if(currentRoot){currentRoot.host.remove();currentRoot=null;}for(const [node,display] of hiddenNative){node.style.display=display;}hiddenNative=[];editing=null;editReturn=null;for(const t of document.querySelectorAll('[data-pocket-ooc-tab]'))t.setAttribute('aria-pressed','false');}
  function open(where,pop=null,edit=null){
    close();mode=where;editing=edit;if(where==='inline'||where==='float'){compactFiltersOpen=false;compactOpenId=null;}
    const box=el('div');box.dataset.pocketOocPanel='1';
    if(where==='inline'&&pop){const tabs=pop.querySelector('[role="tablist"]');if(!tabs){return;}const parent=tabs.parentElement;for(const n of parent.children){if(n!==tabs){hiddenNative.push([n,n.style.display]);n.style.display='none';}}tabs.after(box);tabs.querySelector('[data-pocket-ooc-tab]')?.setAttribute('aria-pressed','true');}else{shadow.append(box);}
    const r=box.attachShadow({mode:'open'});r.append(el('style',css));currentRoot=r;render();
  }
  function notice(t){const p=currentRoot?.querySelector('.status');if(p)p.textContent=t;}
  function composer(){
    const all=[...document.querySelectorAll(SELECTOR)].filter(e=>visible(e)&&!e.closest(EXCLUDED));
    return all.find(e=>{const shell=e.closest('form')||e.closest('div.flex.flex-col.rounded-lg.border,div.rounded-lg.border.bg-background');return shell&&!shell.closest(EXCLUDED)&&!shell.querySelector('[data-message-group-id]')&&shell.querySelector('button[aria-label="메시지 보내기"]');})||all.find(e=>e.matches('.__chat_input_textarea[contenteditable=true],[contenteditable=true][data-placeholder*=메시지],textarea[placeholder*=메시지]'));
  }
  const getText=e=>e.tagName==='TEXTAREA'?e.value:e.editor?.getText?e.editor.getText({blockSeparator:'\n'}):e.innerText||'';
  // Native shortcut chip, based on actual Crack editor JSON and the
  // captured production sourceType literal "HUB". Native Crack serializes
  // and sends it itself. No socket interception, prompt substitution,
  // CSS masking, synthetic source IDs, or server shortcut registration.
  const nativeName=t=>String(t||'').trim().replace(/^\/\s*/,'');
  function nativeNodes(doc){
    const out=[];
    function walk(n){if(!n||typeof n!=='object')return;if(n.type==='mention')out.push(n.attrs||{});if(Array.isArray(n.content))n.content.forEach(walk);}
    walk(doc);return out;
  }
  function nativeSourceStatus(item){
    const source=cache.get(item.sourceId);
    if(source&&typeof source.text==='string'&&source.text.trim())return source.text===item.text?'original':'edited';
    if(item.nativeOriginal&&typeof item.nativeOriginal.text==='string')return item.nativeOriginal.text===item.text?'original':'edited';
    // Legacy hub imports from v0.0.9 store both timestamps during the same
    // save operation. Known edited legacy records require a cached original
    // for verification rather than silently using a differing source.
    if(Number.isFinite(item.created)&&Number.isFinite(item.updated)&&item.updated>=item.created&&item.updated-item.created<=10)return 'original';
    return 'unknown';
  }
  function insertNative(item){
    const r=room(),e=composer();if(!r||!e||!visible(e)){notice('채팅 입력창을 찾지 못했어요. 입력창을 펼쳐 주세요.');return;}
    if(item.room&&item.room!==r){notice('다른 채팅방의 OOC예요.');return;}
    if(typeof item.sourceId!=='string'||!/^[0-9a-f]{24}$/i.test(item.sourceId)){notice('직접 만든 OOC는 크랙 원본 ID가 없어 아직 전용 단축어 삽입을 지원하지 않아요.');return;}
    const sourceStatus=nativeSourceStatus(item);
    if(sourceStatus!=='original'){notice(sourceStatus==='edited'?'수정한 원문은 아직 네이티브 단축어로 연결할 수 없어요.':'이전 수정 기록이 있는 OOC예요. 크랙 원본과 일치하는지 아직 확인할 수 없어 삽입하지 않았어요.');return;}
    if(item.scene&&item.scene!=='inherit'){notice('서사컨트롤러 1회 적용·제외 연동은 아직 준비 중이에요.');return;}
    const editor=e.editor;
    if(!editor||typeof editor.getJSON!=='function'||!editor.commands?.setContent||!editor.commands?.insertContentAt){notice('크랙 단축어 편집기를 찾지 못했어요. 원문을 대신 넣지 않았어요.');return;}
    let doc;try{doc=editor.getJSON();}catch{notice('입력창 데이터를 읽지 못했어요.');return;}
    const mention=editor.state?.schema?.nodes?.mention,attrs=mention?.attrs||mention?.spec?.attrs||{};
    if(!mention||!['id','label','sourceType'].every(k=>Object.prototype.hasOwnProperty.call(attrs,k))){notice('크랙 단축어 구조가 달라 삽입하지 않았어요.');return;}
    const label=nativeName(item.title);
    if(!label||!item.text?.trim()||item.text.length>2000){notice('OOC 이름이나 원문 길이를 확인해 주세요.');return;}
    const before=nativeNodes(doc);
    if(before.some(n=>n.id===item.sourceId)){notice('이미 입력창에 있는 단축어예요.');return;}
    const chip={type:'mention',attrs:{id:item.sourceId,label,sourceType:'HUB'}};
    const paragraph={type:'paragraph',content:[chip,{type:'text',text:' '}]};
    // Preserve the existing document and other native shortcut nodes.
    try{
      const empty=!getText(e).trim()&&!before.length;
      const ok=empty?editor.commands.setContent({type:'doc',content:[paragraph]},true):editor.commands.insertContentAt(editor.state.doc.content.size,[paragraph]);
      const found=nativeNodes(editor.getJSON()).some(n=>n.id===item.sourceId&&n.label===label&&n.sourceType==='HUB');
      if(!ok||!found){
        if(JSON.stringify(editor.getJSON())!==JSON.stringify(doc))editor.commands.setContent(doc,true);
        notice('단축어 토큰 삽입에 실패했어요.');return;
      }
      close();e.focus({preventScroll:true});
    }catch{
      try{if(JSON.stringify(editor.getJSON())!==JSON.stringify(doc))editor.commands.setContent(doc,true);}catch{}
      notice('단축어 토큰 삽입에 실패했어요.');
    }
  }
  // Local OOCs are independent of server shortcut IDs. Never create a fake
  // "mention" or register a shortcut in My Shortcuts. Only an explicitly
  // inserted !alias is expanded when the user chooses to send.
  const LOCAL_STAGE=KEY+'.local-draft-v16',LOCAL_MARK='POCKET_OOC_V1 OOC 원문(HTML 문자 참조는 원문으로 해석): ';
  const localDrafts=new Map();
  function localAlias(title){return '!'+String(title||'').trim().replace(/^[!/]+\s*/,'').replace(/[\r\n]+/g,' ').trim();}
  function localDraft(r){
    if(localDrafts.has(r))return localDrafts.get(r);
    let arr=[];try{
      const a=JSON.parse(sessionStorage.getItem(LOCAL_STAGE+':'+r)||'[]');
      if(Array.isArray(a))arr=a.filter(x=>x&&typeof x.alias==='string'&&/^![^\r\n]{1,100}$/.test(x.alias)&&typeof x.text==='string'&&x.text.length<=2000).slice(0,30);
    }catch{}
    localDrafts.set(r,arr);return arr;
  }
  function saveLocalDraft(r,arr){
    try{
      if(arr.length)sessionStorage.setItem(LOCAL_STAGE+':'+r,JSON.stringify(arr));else sessionStorage.removeItem(LOCAL_STAGE+':'+r);
      localDrafts.set(r,arr);return true;
    }catch{return false;}
  }
  // Unlike Scene Controller's fixed instruction list, Pocket accepts
  // arbitrary user text. Escape necessary characters in a quoted markdown
  // title without deleting, flattening or truncating a single character.
  // A compliant HTML link renderer decodes these references back to the
  // original title, including blank lines, quotes and literal backslashes.
  function encodeLocalTitle(s){
    return String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/\\/g,'&#92;')
      .replace(/\r/g,'&#13;').replace(/\n/g,'&#10;').replace(/\t/g,'&#9;')
      .replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
  function encodeLocalLabel(s){
    // Entity-escape markdown punctuation; displayed text preserves the
    // original alias even when it includes brackets or emphasis markers.
    return String(s).replace(/[&<>"\\\[\]*_`~]/g,c=>'&#'+c.charCodeAt(0)+';');
  }
  function localLink(item){
    if(typeof item.text!=='string'||!item.text.trim()||/[\u0000\u0001-\u0008\u000B\u000C\u000E-\u001F]/.test(item.text))return null;
    return encodeLocalLabel(item.alias)+'\n\n[ ](# "'+LOCAL_MARK+encodeLocalTitle(item.text)+'")';
  }
  function sceneTail(text){
    // Verified SC 0.10.0 appendix. Never edit, duplicate or remove it.
    const i=text.lastIndexOf('\n\n[ ](# "SCENE_CTRL_V1 ');
    return i>=0&&text.endsWith('")')?{body:text.slice(0,i),tail:text.slice(i)}:{body:text,tail:''};
  }
  function planLocal(text,arr){
    const {body,tail}=sceneTail(text),lookup=new Map(arr.map(x=>[x.alias,x])),parts=body.split(/(\r?\n)/),used=new Set();let full='';
    for(let i=0;i<parts.length;i++){
      const line=parts[i],item=i%2===0?lookup.get(line.trim()):null;
      if(!item){full+=line;continue;}
      if(used.has(item.alias))return {error:'duplicate'};
      const link=localLink(item);if(!link)return {error:'invalid'};
      used.add(item.alias);
      // Keep surrounding whitespace and all non-Pocket text exactly.
      const left=line.match(/^\s*/)?.[0]||'',right=line.match(/\s*$/)?.[0]||'';
      full+=left+link+right;
    }
    if(!used.size)return null;
    if((full+tail).length>2000)return {error:'length',length:(full+tail).length};
    return {wire:full+tail,used:[...used]};
  }
  // This function is called only for the actual user's Socket.IO send.
  // Native HUB mentions and ordinary messages have no staged !alias and
  // are forwarded untouched, regardless of Scene Controller hook order.
  pocketLocalSend=function(data){
    const r=room();if(!r||typeof data!=='string'||!data.startsWith('42'))return null;
    const arr=localDraft(r);if(!arr.length)return null;
    let a,p,i;try{i=data.indexOf('[');if(i<2)return null;a=JSON.parse(data.slice(i));p=a?.[1];}catch{return null;}
    if(a?.[0]!=='send'||String(p?.chatId)!==r||typeof p?.message!=='string')return null;
    let plan;try{plan=planLocal(p.message,arr);}catch{
      if(arr.some(x=>p.message.includes(x.alias))){
        toast('자체 단축어 변환에 실패했어요. 원문 없이 전송하지 않았어요.');
        return {blocked:true};
      }
      return {room:r};
    }
    if(!plan&&arr.some(x=>p.message.includes(x.alias))){
      toast('자체 단축어는 한 줄에 단독으로 넣어 주세요. 변환되지 않은 이름의 전송을 중단했어요.');
      return {blocked:true};
    }
    if(plan?.error){
      toast(plan.error==='length'?'OOC와 함께 전송할 내용이 2,000자를 넘었어요. 원문을 자르지 않고 전송을 중단했어요.':plan.error==='duplicate'?'같은 자체 단축어가 두 번 있어 전송을 중단했어요.':'OOC 원문에 지원하지 않는 제어 문자가 있어요.');
      return {blocked:true};
    }
    if(!plan&&arr.length&&/^\s*\/?\s*$/.test(sceneTail(p.message).body)){
      toast('입력창에서 자체 단축어가 빠져 전송을 중단했어요. 다시 삽입해 주세요.');
      return {blocked:true};
    }
    if(!plan)return {room:r};
    return {room:r,wire:data.slice(0,i)+JSON.stringify([a[0],{...p,message:plan.wire},...a.slice(2)])};
  };
  pocketLocalSent=function(r){if(r){localDrafts.set(r,[]);saveLocalDraft(r,[]);}};
  // Native editor transaction only. Never attach attributes to ProseMirror
  // paragraphs: it observes DOM mutations and may reparse or move the caret.
  function localPlainLine(t){return typeof t==='string'&&/^\s*\/?\s*$/.test(t);}
  function localDraftText(draft,alias){
    const a=String(draft||'').split('\n');
    if(localPlainLine(a[a.length-1]))a[a.length-1]=alias;
    else a.push(alias);
    return a.join('\n');
  }
  function localLastInfo(doc){
    const last=doc?.lastChild;
    if(!last||last.type?.name!=='paragraph')return null;
    let onlyText=true;
    last.forEach(n=>{if(!n.isText&&n.type?.name!=='hardBreak')onlyText=false;});
    // Reuse a final blank paragraph or the standalone slash left by
    // opening Crack's native shortcut suggestion menu.
    return {last,replace:onlyText&&localPlainLine(last.textContent),start:doc.content.size-last.nodeSize+1,end:doc.content.size-1};
  }
  function applyLocalTransaction(editor,alias){
    const state=editor.state,doc=state.doc,tr=state.tr,schema=state.schema,last=localLastInfo(doc);
    if(!tr||!editor.view?.dispatch||!schema?.nodes?.paragraph||typeof schema.text!=='function')return false;
    let caret;
    if(last?.replace){
      tr.insertText(alias,last.start,last.end);
      caret=last.start+alias.length;
    }else{
      const paragraph=schema.nodes.paragraph.create(null,schema.text(alias));
      tr.insert(doc.content.size,paragraph);
      caret=doc.content.size+1+alias.length;
    }
    // Use ProseMirror's inherited Selection.near constructor, not browser
    // Range APIs or a second asynchronous selection-changing command.
    const Sel=state.selection?.constructor;
    if(typeof Sel?.near!=='function')return false;
    tr.setSelection(Sel.near(tr.doc.resolve(caret),-1));
    editor.view.dispatch(tr);
    return true;
  }
  function insertLocal(item){
    const r=room(),e=composer();if(!r||!e||!visible(e)){notice('채팅 입력창을 찾지 못했어요. 입력창을 펼쳐 주세요.');return;}
    if(item.room&&item.room!==r){notice('다른 채팅방의 OOC예요.');return;}
    if(item.scene&&item.scene!=='inherit'){notice('서사컨트롤러 1회 적용·제외 연동은 아직 준비 중이에요.');return;}
    const alias=localAlias(item.title),entry={alias,text:item.text,id:item.id};
    if(alias.length<2||alias.length>101||!localLink(entry)){notice('OOC 이름이나 원문을 확인해 주세요.');return;}
    const draft=getText(e),lines=draft.split(/\r?\n/).map(x=>x.trim()),previous=localDraft(r),entries=previous.filter(v=>lines.includes(v.alias));
    if(lines.includes(alias)){notice('같은 이름의 OOC가 이미 입력창에 있어요. 이름이 겹치면 먼저 수정해 주세요.');return;}
    if(entries.length>=30){notice('한 번에 삽입하는 OOC가 너무 많아요.');return;}
    const next=[...entries,entry],preview=planLocal(localDraftText(draft,alias),next);
    if(!preview||preview.error){notice('OOC와 기존 문장의 전송값이 2,000자를 넘어 삽입하지 않았어요.');return;}
    if(!saveLocalDraft(r,next)){notice('임시 저장 공간을 사용할 수 없어요. 안전을 위해 삽입하지 않았어요.');return;}
    const editor=e.editor;let old=null;
    try{
      if(e.tagName==='TEXTAREA'){
        const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')?.set;if(!setter)throw Error();
        const updated=localDraftText(draft,alias);
        setter.call(e,updated);e.dispatchEvent(new Event('input',{bubbles:true}));
        try{e.setSelectionRange(updated.length,updated.length);}catch{}
      }else if(editor?.state?.doc&&typeof editor.getJSON==='function'){
        old=editor.getJSON();
        // Atomically replace the slash or add a paragraph, and establish
        // the caret in the very same editor transaction.
        if(!applyLocalTransaction(editor,alias)||!getText(e).split(/\r?\n/).some(t=>t.trim()===alias))throw Error();

      }else{throw Error();}
    }catch{
      try{if(old&&JSON.stringify(editor.getJSON())!==JSON.stringify(old))editor.commands.setContent(old,true);}catch{}
      saveLocalDraft(r,previous);notice('자체 단축어를 삽입하지 못했어요. 원문은 전송하지 않았어요.');return;
    }
    // Focus is a best-effort operation on iOS, not part of the edit.
    close();
    try{if(typeof editor?.view?.focus==='function')editor.view.focus();else e.focus({preventScroll:true});}catch{}
    toast('자체 단축어 '+alias+' · 원문 '+item.text.length+'자 · 예상 전송 '+preview.wire.length+'/2,000자');
  }
  // Reconcile only genuine user edits to the input (never the site's
  // programmatic reset during send). An edited/deleted alias is no longer
  // armed; ordinary text remains ordinary text.
  function reconcileLocalInput(ev){
    if(!ev.isTrusted)return;
    const e=composer();if(!e||!ev.target||!(ev.target===e||e.contains(ev.target)))return;
    const r=room();if(!localDraft(r).length)return;
    setTimeout(()=>{
      if(room()!==r)return;const current=composer();if(!current)return;
      const draft=getText(current),lines=draft.split(/\r?\n/).map(x=>x.trim());
      const arr=localDraft(r),next=arr.filter(x=>lines.includes(x.alias));
      if(next.length!==arr.length)saveLocalDraft(r,next);
    },0);
  }
  document.addEventListener('input',reconcileLocalInput,true);
  document.addEventListener('keydown',ev=>{if(ev.key==='Backspace'||ev.key==='Delete')reconcileLocalInput(ev);},true);
  function insert(item){
    load();const latest=storageOK?state.find(x=>x.id===item.id):null;
    if(!latest){notice('최신 OOC를 불러오지 못했어요. 보관함을 다시 열어 주세요.');return;}
    if(typeof latest.sourceId==='string'&&/^[0-9a-f]{24}$/i.test(latest.sourceId)&&nativeSourceStatus(latest)==='original')return insertNative(latest);
    return insertLocal(latest);
  }
  function syncEditedDraft(previous,next){
    // Update a locally staged copy on explicit Save (not during send).
    // Existing native mentions continue to refer to the original source,
    // so warn if one is already in the composer when the original changes.
    if(!previous||previous.text===next.text)return;
    const r=room(),arr=localDraft(r);
    if(arr.some(v=>v.id===next.id)){
      const updated=arr.map(v=>v.id===next.id?{...v,text:next.text}:v);
      if(!saveLocalDraft(r,updated)){localDrafts.set(r,updated);toast('수정 원문은 현재 입력창에 반영했어요. 새로고침하면 다시 삽입해 주세요.');}
      else toast('입력창에 삽입된 자체 OOC도 최신 원문으로 반영했어요.');
    }
    try{
      if(next.sourceId&&nativeNodes(composer()?.editor?.getJSON()).some(n=>n.id===next.sourceId))toast('입력창에 수정 전 원본 단축어가 있어요. 지운 뒤 수정한 OOC를 다시 삽입해 주세요.');
    }catch{}
  }
  function startEdit(existing={}){
    const origin={mode,pop:mode==='inline'?currentRoot?.host.closest(POP):null,room:room(),filters:compactFiltersOpen,expanded:compactOpenId};
    const draft={id:existing.id||uid(),title:existing.title||'',text:existing.text||'',description:existing.description||'',category:existing.category||'',room:existing.room||'',favorite:!!existing.favorite,scene:existing.scene==='off'?'exclude':existing.scene||'inherit',author:existing.author||'',sourceId:existing.sourceId||'',nativeOriginal:existing.nativeOriginal||(existing.sourceId&&nativeSourceStatus(existing)==='original'?{text:existing.text}:null),created:existing.created||Date.now()};
    // Detach from Crack's suggestion popup. The popup may disappear on
    // keyboard focus; the editor and unsaved draft must remain independent.
    open('edit',null,draft);editReturn=origin;
  }
  function finishEdit(){
    const origin=editReturn;
    if(origin?.mode==='inline'&&origin.room===room()&&visible(origin.pop)&&origin.pop.querySelector('[role="tablist"]')){
      open('inline',origin.pop);
      compactFiltersOpen=origin.filters;compactOpenId=origin.expanded;render();
    }else open('float');
  }
  let compactFiltersOpen=false,compactOpenId=null;
  function categories(){
    return [...new Set(state.filter(x=>!x.room||x.room===room()).map(x=>clean(x.category)).filter(x=>x.trim()))].sort((a,b)=>a.localeCompare(b,'ko'));
  }
  function ensureCategory(){if(category&&!categories().includes(category))category='';}
  function categoryStrip(values,selected,onPick,firstLabel='모든 카테고리'){
    const strip=el('div',undefined,'category-strip');strip.setAttribute('role','group');strip.setAttribute('aria-label','카테고리');
    const entries=[['',firstLabel],...values.map(v=>[v,v])],buttons=[];
    let active;
    function select(v){for(const [value,b] of buttons){b.classList.toggle('active',value===v);b.setAttribute('aria-pressed',String(value===v));}}
    for(const [value,label] of entries){
      const b=btn(label,()=>{select(value);onPick(value);},value===selected?'active':'');
      b.title=label;b.setAttribute('aria-pressed',String(value===selected));buttons.push([value,b]);strip.append(b);if(value===selected)active=b;
    }
    if(active)requestAnimationFrame(()=>{if(!strip.isConnected)return;const a=active.getBoundingClientRect(),r=strip.getBoundingClientRect();if(a.right>r.right)strip.scrollLeft+=a.right-r.right+4;});
    return {strip,select};
  }
  function categoryBlock(){
    const values=categories();if(!values.length)return null;
    const block=el('div',undefined,'category-block');
    block.append(categoryStrip(values,category,v=>{category=v;compactOpenId=null;render();}).strip);
    return block;
  }
  function roseChoice(label,choices,selected,onPick){
    const box=el('div',undefined,'rose-choice'),options=el('div',undefined,'rose-options');options.hidden=true;
    let value=selected;
    const title=el('span'),arrow=el('span',undefined,'rose-chevron');
    arrow.setAttribute('aria-hidden','true');
    const toggle=btn('',()=>{options.hidden=!options.hidden;toggle.setAttribute('aria-expanded',String(!options.hidden));},'rose-choice-toggle');
    toggle.setAttribute('aria-label',label);toggle.setAttribute('aria-expanded','false');toggle.append(title,arrow);box.append(toggle,options);
    const buttons=[];
    function refresh(){title.textContent=choices.find(x=>x[0]===value)?.[1]||label;for(const [v,b] of buttons){b.classList.toggle('active',v===value);b.setAttribute('aria-pressed',String(v===value));}}
    for(const [v,name,disabled] of choices){
      const b=btn(name,()=>{value=v;refresh();options.hidden=true;toggle.setAttribute('aria-expanded','false');onPick(v);});
      b.disabled=!!disabled;buttons.push([v,b]);options.append(b);
    }
    box.addEventListener('keydown',e=>{if(e.key==='Escape'&&!options.hidden){options.hidden=true;toggle.setAttribute('aria-expanded','false');toggle.focus();e.stopPropagation();}});
    refresh();return box;
  }
  const sortChoices=[['recent','최근 수정순'],['name','이름순'],['old','오래된순']];
  function sortControl(){return roseChoice('정렬',sortChoices,sort,v=>{sort=v;render();});}
  function pinkGear(button){
    button.classList.add('rose-gear');button.textContent='';
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    const path=document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d','M10 2h4l.6 3 2 .9 2.6-1.6 2.1 3.7-2.2 2 .2 2.2 2.4 1.9-2 3.6-2.9-1.1-1.8 1.2-.6 3.1h-4l-.6-3.1-1.8-1.2-2.9 1.1-2-3.6 2.4-1.9.2-2.2-2.2-2 2.1-3.7 2.6 1.6 2-.9z');
    const c=document.createElementNS(svg.namespaceURI,'circle');c.setAttribute('cx','12');c.setAttribute('cy','12');c.setAttribute('r','3');
    svg.append(path,c);button.append(svg);return button;
  }
  function attachRoseScroll(panel,body){
    scrollCleanup?.();
    const rail=el('div',undefined,'rose-scroll'),thumb=el('div',undefined,'rose-scroll-thumb');rail.setAttribute('aria-hidden','true');rail.hidden=true;rail.append(thumb);panel.append(rail);
    let frame=0,drag=null;
    function update(){
      frame=0;if(!panel.isConnected)return;
      const h=body.clientHeight,full=body.scrollHeight,max=full-h;
      rail.hidden=h<12||max<=1;if(rail.hidden)return;
      const y=body.getBoundingClientRect().top-panel.getBoundingClientRect().top;
      const track=Math.max(1,h-6),size=Math.min(track,Math.max(20,track*h/full));
      rail.style.top=(y+3)+'px';rail.style.height=track+'px';thumb.style.height=size+'px';thumb.style.top=((track-size)*Math.max(0,Math.min(max,body.scrollTop))/max)+'px';
    }
    function queueScroll(){if(!frame)frame=requestAnimationFrame(update);}
    body.addEventListener('scroll',queueScroll,{passive:true});window.addEventListener('resize',queueScroll,{passive:true});window.visualViewport?.addEventListener('resize',queueScroll,{passive:true});
    const mo=new MutationObserver(queueScroll);mo.observe(body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden','open','class']});
    const ro=typeof ResizeObserver==='function'?new ResizeObserver(queueScroll):null;ro?.observe(body);
    thumb.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();drag={id:e.pointerId,y:e.clientY,top:body.scrollTop};try{thumb.setPointerCapture(e.pointerId);}catch{}});
    thumb.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.id)return;e.preventDefault();e.stopPropagation();const travel=rail.clientHeight-thumb.clientHeight,max=body.scrollHeight-body.clientHeight;if(travel>0&&max>0)body.scrollTop=drag.top+(e.clientY-drag.y)*max/travel;});
    const end=e=>{if(drag?.id===e.pointerId)drag=null;};for(const t of ['pointerup','pointercancel','lostpointercapture'])thumb.addEventListener(t,end);
    scrollCleanup=()=>{if(frame)cancelAnimationFrame(frame);body.removeEventListener('scroll',queueScroll);window.removeEventListener('resize',queueScroll);window.visualViewport?.removeEventListener('resize',queueScroll);mo.disconnect();ro?.disconnect();rail.remove();};
    queueScroll();
  }
  function compactItems(){
    const q=search.toLocaleLowerCase();
    const items=state.filter(x=>(!x.room||x.room===room())&&(scope==='all'||scope==='global'&&!x.room||scope==='room'&&x.room===room()&&!!x.room)&&(!category||x.category===category)&&(!favorite||x.favorite)&&(!q||[x.title,x.text,x.description,x.category].some(v=>clean(v).toLocaleLowerCase().includes(q))));
    items.sort((a,b)=>sort==='name'?a.title.localeCompare(b.title,'ko'):sort==='old'?a.created-b.created:(b.updated||b.created)-(a.updated||a.created));
    return items;
  }
  function compactControl(text,caption,fn,cls){
    const b=btn(text,fn,cls);b.title=caption;b.setAttribute('aria-label',caption);return b;
  }
  function renderCompact(panel,head,body){
    // The native tab already identifies PocketOOC, so the list view needs
    // no duplicate heading or tall management toolbar.
    panel.classList.add('compact');head.replaceChildren();
    const searchBox=el('input',undefined,'compact-search');searchBox.type='search';searchBox.placeholder='OOC 검색';searchBox.value=search;searchBox.setAttribute('aria-label','OOC 검색');
    const drawer=el('div',undefined,'compact-drawer');drawer.hidden=!compactFiltersOpen;
    const hasFilter=()=>scope!=='all'||!!category||favorite||sort!=='recent';
    const filterButton=compactControl('필터','필터 및 정렬',()=>{
      compactFiltersOpen=!compactFiltersOpen;drawer.hidden=!compactFiltersOpen;filterButton.setAttribute('aria-expanded',String(compactFiltersOpen));filterButton.classList.toggle('active',compactFiltersOpen||hasFilter());
    },compactFiltersOpen||hasFilter()?'active':'');
    filterButton.setAttribute('aria-expanded',String(compactFiltersOpen));
    const settingsButton=pinkGear(compactControl('','설정',()=>{
      panel.classList.remove('compact');
      head.replaceChildren(el('strong','포켓OOC'),el('small','0.0.21'),btn('닫기',close));
      showSettings(body);
    }));
    head.append(searchBox,filterButton,compactControl('+','OOC 만들기',()=>startEdit(),'primary'),settingsButton,compactControl('×','닫기',close));
    const scopes=el('div',undefined,'row compact-scopes');
    for(const [v,label] of [['all','전체'],['global','공용'],['room','이 방']])scopes.append(btn(label,()=>{scope=v;render();},scope===v?'active':''));
    const filterRow=el('div',undefined,'row compact-selects');
    filterRow.append(sortControl(),compactControl('♥','즐겨찾기만 보기',()=>{favorite=!favorite;render();},favorite?'active':'fav'));
    drawer.append(scopes,filterRow);
    const cats=categoryBlock();if(cats)body.append(cats);
    body.append(drawer);
    const list=el('div',undefined,'compact-list');body.append(list);
    searchBox.oninput=()=>{search=searchBox.value;compactOpenId=null;body.scrollTop=0;drawCompactRows(list);};drawCompactRows(list);
  }
  function drawCompactRows(list){
    list.replaceChildren();const items=compactItems();
    if(!items.length){list.append(el('div','아직 담긴 OOC가 없어요.','empty'));return;}
    for(const x of items){
      const card=el('article',undefined,'compact-card'),line=el('div',undefined,'compact-line'),main=el('div',undefined,'compact-main');
      const title=el('h3',x.title);title.title=x.title;main.append(title);
      const desc=[x.category,x.description].filter(Boolean).join(' · ')||[x.room?'이 방':'공용',x.author?'원작자 '+x.author:null].filter(Boolean).join(' · ');
      if(desc){const p=el('p',desc,'compact-desc');p.title=desc;main.append(p);}
      const details=el('div',undefined,'compact-details');details.hidden=compactOpenId!==x.id;
      const meta=el('p',[x.room?'이 방':'공용',x.category,x.author?'원작자 '+x.author:null].filter(Boolean).join(' · '),'desc');
      const preview=el('div',undefined,'preview');preview.hidden=true;
      const more=compactControl('⋯',x.title+' 더보기',()=>{
        compactOpenId=details.hidden?x.id:null;
        // Keep at most one expanded card; no extra list reconstruction.
        for(const other of list.querySelectorAll('.compact-details')){other.hidden=true;const p=other.querySelector('.preview');if(p){p.hidden=true;p.textContent='';}other.parentElement?.querySelector('[data-pocket-more]')?.setAttribute('aria-expanded','false');}
        if(compactOpenId===x.id){details.hidden=false;more.setAttribute('aria-expanded','true');}
        if(details.hidden){preview.hidden=true;preview.textContent='';}
      },'compact-more');
      more.dataset.pocketMore='1';more.setAttribute('aria-expanded',String(!details.hidden));
      const fav=compactControl(x.favorite?'♥':'♡',x.favorite?'즐겨찾기 해제':'즐겨찾기 추가',()=>{load();if(commit(state.map(i=>i.id===x.id?{...i,favorite:!i.favorite}:i)))renderAtScroll();},'compact-heart fav');
      line.append(main,fav,btn('삽입',()=>insert(x),'primary compact-insert'),more);
      const actions=el('div',undefined,'row compact-actions');
      actions.append(btn('원문',()=>{preview.hidden=!preview.hidden;preview.textContent=preview.hidden?'':x.text;}),btn('수정',()=>startEdit(x)),btn('삭제',()=>{if(confirm('이 OOC를 포켓OOC에서 삭제할까요?')){load();if(commit(state.filter(i=>i.id!==x.id))){compactOpenId=null;renderAtScroll();}}},'danger'));
      details.append(meta,actions,preview);card.append(line,details);list.append(card);
    }
  }
  function renderAtScroll(){
    const top=currentRoot?.querySelector('.body')?.scrollTop||0;render();const body=currentRoot?.querySelector('.body');if(body)body.scrollTop=top;
  }
  function renderFloatList(panel,head,body){
    panel.classList.add('float-list');
    const tools=el('div',undefined,'float-tools'),row=el('div',undefined,'float-search-row');
    panel.insertBefore(tools,body);tools.append(row);
    const searchBox=el('input',undefined,'compact-search');searchBox.type='search';searchBox.placeholder='OOC 검색';searchBox.value=search;searchBox.setAttribute('aria-label','OOC 검색');
    const drawer=el('div',undefined,'compact-drawer');drawer.hidden=!compactFiltersOpen;
    const hasFilter=()=>scope!=='all'||!!category||favorite||sort!=='recent';
    const filterButton=compactControl('필터','필터 및 정렬',()=>{
      compactFiltersOpen=!compactFiltersOpen;drawer.hidden=!compactFiltersOpen;filterButton.setAttribute('aria-expanded',String(compactFiltersOpen));filterButton.classList.toggle('active',compactFiltersOpen||hasFilter());
    },compactFiltersOpen||hasFilter()?'active':'');
    filterButton.setAttribute('aria-expanded',String(compactFiltersOpen));
    row.append(searchBox,filterButton,compactControl('+','OOC 만들기',()=>startEdit(),'primary'));
    const cats=categoryBlock();if(cats)tools.append(cats);
    const scopes=el('div',undefined,'row compact-scopes');
    for(const [v,label] of [['all','전체'],['global','공용'],['room','이 방']])scopes.append(btn(label,()=>{scope=v;render();},scope===v?'active':''));
    const filterRow=el('div',undefined,'row compact-selects');
    filterRow.append(sortControl(),compactControl('♥','즐겨찾기만 보기',()=>{favorite=!favorite;render();},favorite?'active':'fav'));
    drawer.append(scopes,filterRow);tools.append(drawer);
    const list=el('div',undefined,'compact-list');body.append(list);
    searchBox.oninput=()=>{search=searchBox.value;compactOpenId=null;body.scrollTop=0;drawCompactRows(list);};
    drawCompactRows(list);
  }
  function render(){
    if(!currentRoot)return;
    scrollCleanup?.();scrollCleanup=null;ensureCategory();
    if(mode==='edit'&&editing){renderStandaloneEdit();return;}
    const old=currentRoot.querySelector('.panel');old?.remove();
    const panel=el('section',undefined,'panel'+(mode==='inline'?' inline':''));panel.setAttribute('aria-label','포켓OOC');const head=el('div',undefined,'head');head.append(el('strong','포켓OOC'),el('small','0.0.21'),btn('설정',()=>showSettings(body)),btn('닫기',close));panel.append(head);
    const body=el('div',undefined,'body');panel.append(body);const status=el('div',undefined,'status');status.setAttribute('role','status');panel.append(status);currentRoot.append(panel);if(mode==='float'){attachResize(panel);applyPanelSize();}
    attachRoseScroll(panel,body);
    if(!storageOK)notice('저장소 읽기 실패: 기존 데이터 보호를 위해 저장을 중단했어요.');
    if(mode==='inline'){renderCompact(panel,head,body);return;}
    renderFloatList(panel,head,body);
  }
  function showSettings(body){
    if(editing){notice('편집을 완료한 뒤 설정할 수 있어요.');return;}
    const panel=body.closest('.panel');panel?.querySelector('.float-tools')?.remove();panel?.classList.remove('float-list');body.scrollTop=0;
    body.replaceChildren();body.append(el('p','접근 방식','field'));
    for(const [key,label] of [['float','플로팅 아이콘'],['tab','단축어 메뉴 탭']]){
      const line=el('label',undefined,'row'),c=el('input');c.type='checkbox';c.style.width='auto';c.checked=prefs[key];c.onchange=()=>{if(!c.checked&&!prefs[key==='float'?'tab':'float']){c.checked=true;notice('접근 방식은 하나 이상 켜 두어야 해요.');return;}const next={...prefs,[key]:c.checked};try{localStorage.setItem(PREF,JSON.stringify(next));prefs=next;}catch{c.checked=prefs[key];notice('설정을 저장하지 못했어요.');return;}scan();};line.append(c,document.createTextNode(label));body.append(line);
    }
    body.append(btn('돌아가기',render));
  }
  function renderStandaloneEdit(){
    const item=editing;
    currentRoot.querySelector('.panel')?.remove();currentRoot.querySelector('.editor-scrim')?.remove();
    const scrim=el('div',undefined,'editor-scrim');scrim.setAttribute('aria-hidden','true');
    // Outside taps never discard an unsaved draft.
    const panel=el('section',undefined,'panel editor');panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');
    const title=state.some(x=>x.id===item.id)?'OOC 수정':'OOC 만들기';
    panel.setAttribute('aria-label',title);
    const head=el('div',undefined,'head');head.append(el('strong',title),el('small','0.0.21'));
    const body=el('div',undefined,'body'),status=el('div',undefined,'status');status.setAttribute('role','status');
    const f=el('div',undefined,'foot');
    // Do not propagate typing or tapping to the underlying slash menu.
    for(const type of ['keydown','keyup','click','pointerdown','pointerup'])panel.addEventListener(type,e=>e.stopPropagation());
    panel.append(head,body,status,f);currentRoot.append(scrim,panel);
    const count=el('div',item.text.length+' / 2,000자','count');
    function field(parent,label,key,multi=false){
      const l=el('label',label,'field'),input=el(multi?'textarea':'input');
      input.value=item[key];input.addEventListener('input',()=>{item[key]=input.value;if(key==='text')count.textContent=item.text.length+' / 2,000자';});
      l.append(input);parent.append(l);return input;
    }
    field(body,'이름','title');field(body,'OOC 원문','text',true);body.append(count);
    const options=el('details',undefined,'editor-options');options.append(el('summary','설명·카테고리·저장 설정'));body.append(options);
    field(options,'설명','description');
    const catInput=field(options,'카테고리','category');catInput.placeholder='새 카테고리 이름';
    const reuse=categories();if(reuse.length){const chips=categoryStrip(reuse,item.category,v=>{item.category=v;catInput.value=v;},'분류 없음');options.append(chips.strip);catInput.addEventListener('input',()=>chips.select(catInput.value));}
    if(item.author||item.sourceId)options.append(el('p',[item.author?'원작자 '+item.author:'',item.sourceId?'원본 ID '+item.sourceId:''].filter(Boolean).join(' · '),'hint'));
    const l=el('div','저장 범위','field');l.append(roseChoice('저장 범위',[['','공용'],[room(),'현재 채팅방',!room()]],item.room,v=>item.room=v));options.append(l);
    const sl=el('div','서사컨트롤러','field');sl.append(roseChoice('서사컨트롤러',[['inherit','현재 설정 따르기'],['apply','적용 (연동 준비 중)',true],['exclude','제외 (연동 준비 중)',true]],item.scene,v=>item.scene=v));options.append(sl,el('p','1회 적용·제외는 서컨 연동 준비 중이에요. 기존 설정은 변경하지 않아요.','hint'));
    f.append(btn('취소',finishEdit),btn('저장',()=>{if(!item.title.trim()||!item.text.trim()){notice('이름과 원문을 입력해 주세요.');return;}if(item.text.length>2000){notice('2,000자 이내로 입력해 주세요. 원문을 자동으로 자르지 않아요.');return;}if(item.room&&item.room!==room()){notice('채팅방이 변경됐어요.');return;}load();const previous=state.find(x=>x.id===item.id);const next={...item,title:item.title.trim(),category:clean(item.category).trim(),updated:Date.now()};if(commit([...state.filter(x=>x.id!==next.id),next])){syncEditedDraft(previous,next);if(category&&category!==next.category)category=next.category;finishEdit();queueChatColor(true);}},'primary'));
    if(!storageOK)notice('저장소 읽기 실패: 기존 데이터 보호를 위해 저장을 중단했어요.');
    applyPanelSize();attachRoseScroll(panel,body);
  }
  // Reserve a non-interactive slot in the native menu. The real button lives
  // in PocketOOC's own shadow root, outside the native React/Radix event tree.
  let importUI=null, gesture=null, ghost=null, menuFrame=0;
  function removeImportUI(){
    if(!importUI)return;importUI.slot.remove();importUI.button.remove();importUI=null;
  }
  function syncImportUI(){
    const ui=importUI;if(!ui)return;
    if(!ui.menu.isConnected||!ui.slot.isConnected||!visible(ui.menu)||ui.menu.getAttribute('data-state')==='closed'||room()!==ui.room){removeImportUI();return;}
    const r=ui.slot.getBoundingClientRect();if(!r.width||!r.height){removeImportUI();return;}
    const rectKey=[r.left,r.top,r.width,r.height].join(',');if(ui.rectKey!==rectKey){ui.rectKey=rectKey;ui.button.style.left=r.left+'px';ui.button.style.top=r.top+'px';ui.button.style.width=r.width+'px';ui.button.style.height=r.height+'px';}
    if(!menuFrame)menuFrame=requestAnimationFrame(()=>{menuFrame=0;syncImportUI();});
  }
  function importHit(e,ui){
    if(!ui)return false;return e.composedPath().includes(ui.button);
  }
  function stopOwn(e){e.stopImmediatePropagation();if(e.cancelable)e.preventDefault();}
  function captureOwn(e){
    const ui=importUI, hit=importHit(e,ui);
    if(!e.isTrusted&&!hit)return;
    // A fresh physical press is intentional, even within the ghost-click guard.
    if(e.type==='pointerdown'&&!gesture)ghost=null;
    const keyboard=e.type==='keydown'||e.type==='keyup';
    if(keyboard){if(!hit||!['Enter',' '].includes(e.key))return;stopOwn(e);if(e.type==='keydown'&&!e.repeat)pocketImport(ui);return;}
    // A canceled pointer/touch gesture must not produce a delayed native click
    // on another option when the host repositions or closes its menu.
    const point=e.changedTouches?.[0]||e;
    const nearby=ghost&&Date.now()<ghost.until&&Number.isFinite(point.clientX)&&Math.hypot(point.clientX-ghost.x,point.clientY-ghost.y)<30;
    const tail=nearby&&['mousedown','mouseup','click','dblclick','touchend','contextmenu'].includes(e.type);
    if(!hit&&!gesture&&!tail)return;
    if(e.type==='pointerdown'){
      if(!hit){return;}
      if(e.button!==0){stopOwn(e);return;}
      gesture={id:e.pointerId,ui,x:e.clientX,y:e.clientY};stopOwn(e);return;
    }
    if(e.type==='pointermove'){if(gesture&&gesture.id===e.pointerId)stopOwn(e);else if(hit)stopOwn(e);return;}
    if(e.type==='pointerup'||e.type==='pointercancel'){
      if(!gesture||gesture.id!==e.pointerId){if(hit)stopOwn(e);return;}
      const g=gesture;gesture=null;stopOwn(e);ghost={x:e.clientX,y:e.clientY,until:Date.now()+650};
      if(e.type==='pointerup'&&g.ui===ui&&hit&&Math.hypot(e.clientX-g.x,e.clientY-g.y)<12)pocketImport(g.ui);
      return;
    }
    if(!hit&&!tail&&!gesture)return;
    stopOwn(e);
    if(e.type==='click'&&hit&&!tail&&!gesture){ghost={x:e.clientX,y:e.clientY,until:Date.now()+650};pocketImport(ui);}
  }
  for(const event of ['pointerdown','pointerup','pointercancel','pointermove','mousedown','mouseup','touchstart','touchend','touchcancel','click','dblclick','keydown','keyup','contextmenu']){
    window.addEventListener(event,captureOwn,{capture:true,passive:false});
  }
  function sourceFrom(action){
    // F12: the virtualized list has data-item-index rows; the action wrapper and
    // the text column are siblings in the row. Never use a guessed command ID attribute.
    const row=action.parentElement;
    const textCol=[...row?.children||[]].find(n=>n!==action&&!n.contains(action));
    const lines=(textCol?.innerText||'').split('\n').map(x=>x.trim()).filter(Boolean);
    const title=lines[0]||'';
    const description=lines[1]||'';
    const author=(lines[2]||'').split(/[·•]/)[0].trim();
    const hint={at:Date.now(),title,description,author,sourceId:'',text:''};
    if(!title)return hint;
    const candidates=new Map();
    for(let n=row,i=0;n&&i<3&&!n.matches(POP);n=n.parentElement,i++){
      for(const key of Object.keys(n)){
        if(key.startsWith('__reactProps$'))collect(n[key],candidates,100);
        if(key.startsWith('__reactFiber$')){let f=n[key];for(let j=0;f&&j<4;j++,f=f.return)collect(f.memoizedProps,candidates,100);}
      }
    }
    // If the metadata is unambiguous, preserve its exact ID and raw values.
    let found=findRecord(hint,candidates)||findRecord(hint,metadata)||findRecord(hint);
    if(!found&&hint.description&&hint.author){
      const rowText=norm(textCol?.innerText||'');
      const matching=[...metadata.values()].filter(x=>norm(x.title)===norm(hint.title)&&norm(x.description)===norm(hint.description)&&x.author&&rowText.includes(norm(x.author)));
      if(matching.length===1){found=matching[0];trace('row-badge-normalized');}
    }
    return found?{...hint,...found}:hint;
  }
  function saveHub(source){
    const item=findRecord(source)||source;
    if(!item.sourceId||!item.title||!item.text||!item.text.trim())return false;
    if(item.text.length>2000){trace('over-limit',{length:item.text.length});toast('OOC 원문이 2,000자를 넘어 저장하지 않았어요.');return true;}
    load();if(!storageOK){toast('포켓OOC 저장소를 읽지 못했어요.');return true;}
    if(state.some(x=>!x.room&&x.sourceId===item.sourceId)){trace('already-saved');toast('이미 포켓OOC에 담긴 단축어예요.');return true;}
    const data={id:uid(),title:item.title,description:str(item.description),author:str(item.author),sourceId:item.sourceId,text:item.text,nativeOriginal:{text:item.text},room:'',category:'',favorite:false,scene:'inherit',created:Date.now(),updated:Date.now()};
    if(commit([...state,data])){trace('saved',{length:data.text.length});toast('포켓OOC에 담았어요.');if(currentRoot&&!editing)render();}else trace('storage-failed');
    return true;
  }
  const dialogSel='[role="dialog"],dialog[open],[role="alertdialog"]';
  const labelText=v=>str(v).replace(/\*/g,'').replace(/\s+/g,' ').trim();
  function infoCandidates(){
    const dialogs=new Set(document.querySelectorAll(dialogSel));
    // The previous screenshot establishes the exact dialog title, but not its
    // ARIA markup. Support an ordinary modal container without role=dialog.
    for(const h of document.querySelectorAll('h1,h2,h3,h4,[role="heading"],div,span,p')){
      if(h.children.length>2)continue;const heading=h.textContent||'';if(heading.length>32||labelText(heading)!=='단축어 정보')continue;
      for(let n=h,i=0;n&&n!==document.body&&i<9;i++,n=n.parentElement){
        const t=n.textContent||'';
        if(t.includes('단축어 이름')&&t.includes('설명')&&t.includes('프롬프트 본문')&&[...n.querySelectorAll('button,[role="button"]')].some(b=>labelText(b.textContent)==='담기')){dialogs.add(n);break;}
      }
    }
    return [...dialogs];
  }
  function rawValue(node){
    if(!node)return '';
    if(typeof node.value==='string')return node.value;
    const control=node.querySelector?.('input:not([type="hidden"]),textarea,[contenteditable="true"],[role="textbox"]');
    if(control&&control!==node)return rawValue(control);
    return node.children.length&&typeof node.innerText==='string'?node.innerText:node.textContent||'';
  }
  function readLabeled(dialog,name){
    const labels=[...dialog.querySelectorAll('label,span,div,p,h3,h4')].filter(e=>labelText(e.textContent)===name);
    // Most specific labels first: a wrapping div containing just the label
    // is also valid, but prefer the label's actual field if it is associated.
    labels.sort((a,b)=>(a.tagName==='LABEL'?0:1)-(b.tagName==='LABEL'?0:1));
    for(const l of labels){
      const id=l.getAttribute('for'),target=id&&document.getElementById(id);if(target&&dialog.contains(target))return rawValue(target);
      const ctrl=l.querySelector('input,textarea,[contenteditable="true"],[role="textbox"]');if(ctrl)return rawValue(ctrl);
      // Covers a read-only div as well as an input/textarea. Exact field label
      // must precede a single value region, not an entire form/dialog.
      for(const n of [l,l.parentElement]){
        if(!n||n===dialog||labelText(n.textContent)!==name)continue;
        const next=n.nextElementSibling;if(!next||!dialog.contains(next)||next.matches('button,[role="button"]'))continue;
        const value=rawValue(next);if(value&&labelText(value)!==name)return value;
      }
      const parent=l.parentElement;
      if(parent&&parent!==dialog){const candidates=[...parent.children].filter(e=>e!==l&&!e.contains(l)&&!e.matches('button,[role="button"]'));if(candidates.length===1){const v=rawValue(candidates[0]);if(v)return v;}}
    }
    return null;
  }
  function infoDialog(dialog,source){
    const text=dialog.textContent||'';
    const named=text.includes('단축어 정보')&&text.includes('단축어 이름')&&text.includes('프롬프트 본문');
    if(!named)return null;
    let name=readLabeled(dialog,'단축어 이름'),desc=readLabeled(dialog,'설명'),prompt=readLabeled(dialog,'프롬프트 본문');
    const inputs=[...dialog.querySelectorAll('input:not([type="hidden"])')];
    if(inputs.length===2){name=name??rawValue(inputs[0]);desc=desc??rawValue(inputs[1]);}
    const areas=[...dialog.querySelectorAll('textarea,[contenteditable="true"],pre')];if(prompt===null&&areas.length===1)prompt=rawValue(areas[0]);
    const titleOK=typeof name==='string'&&norm(name)===norm(source.title),descOK=typeof desc==='string'&&norm(desc)===norm(source.description);
    trace('info-fields',{titleFound:name!==null,titleMatch:titleOK,descriptionFound:desc!==null,descriptionMatch:descOK,promptLength:typeof prompt==='string'?prompt.length:0,controls:{inputs:inputs.length,areas:areas.length}});
    if(!titleOK||!descOK)return null;
    const raw=typeof prompt==='string'&&norm(prompt)!==norm(name)&&norm(prompt)!==norm(desc)?prompt:'';
    return {dialog,text:raw};
  }
  function closeInfo(dialog){
    const buttons=[...dialog.querySelectorAll('button,[role="button"]')];
    const close=buttons.find(b=>{
      const labels=[b.textContent,b.getAttribute('aria-label'),b.getAttribute('title')].map(labelText);
      if(labels.some(x=>/^(담기|저장|수정|삭제)$/.test(x)))return false;
      return labels.some(x=>/^(닫기|close|단축어 정보 닫기|×|✕)$/i.test(x))||b.hasAttribute('data-radix-dialog-close')||!!b.querySelector('svg.lucide-x,svg[data-lucide="x"]');
    });
    if(!close){trace('close-control-not-found');return false;}
    close.click();trace('close-requested');return true;
  }
  function stopPreview(){const p=pendingPreview;pendingPreview=null;activeSelection=null;if(p){clearTimeout(p.timer);clearTimeout(p.timeout);p.observer?.disconnect();}return p;}
  function saveVerified(source){
    const item=findRecord(source)||source;
    if(!item.sourceId||!item.text||!item.text.trim())return 'missing';
    const handled=saveHub(item);
    if(!handled)return 'missing';
    if(storageOK&&state.some(x=>!x.room&&x.sourceId===item.sourceId))return 'saved';
    return 'blocked'; // no automatic close after a storage failure or an over-limit original
  }
  function pocketImport(ui){
    const source=ui.source;
    if(pendingPreview)return;
    activeSelection=source;
    trace('selected',{titleKnown:!!source.title,descriptionKnown:!!source.description,authorKnown:!!source.author,idKnown:!!source.sourceId,cachedPrompt:!!findRecord(source),metadataCount:metadata.size,cacheCount:cache.size});
    const direct=saveVerified(source);
    if(direct!=='missing'){activeSelection=null;return;}
    if(!source.title){activeSelection=null;toast('선택한 단축어를 확인하지 못했어요.');return;}
    const p={source,room:room(),before:new Set(infoCandidates()),at:Date.now(),saved:false,requested:false,checking:false};
    pendingPreview=p;toast('프롬프트 원문 확인 중…');
    // v0.0.5's original read-only view.click() path. No native save click.
    p.timer=setTimeout(()=>{
      if(pendingPreview!==p||room()!==p.room)return;
      const view=ui.view,menu=ui.menu;
      if(!view?.isConnected||view.closest('[role="menu"]')!==menu||view.textContent.trim()!=='프롬프트 보기'){
        trace('preview-menu-unavailable');stopPreview();toast('원문 보기 메뉴를 열지 못했어요.');return;
      }
      p.requested=true;trace('opening-read-only-preview');
      p.observer=new MutationObserver(()=>{if(p.scanQueued)return;p.scanQueued=true;requestAnimationFrame(()=>{p.scanQueued=false;if(pendingPreview===p)checkPreview();});});
      p.observer.observe(document.body||document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['data-state','value','aria-hidden']});
      p.timeout=setTimeout(()=>checkPreview(true),8500);
      try{view.click();}catch{trace('preview-click-error');stopPreview();toast('원문 보기 실행에 실패했어요.');return;}
      checkPreview();
    },120);
  }
  function checkPreview(expired=false){
    const p=pendingPreview;if(!p||!p.requested||p.checking)return;p.checking=true;
    try{
      if(p.room!==room()){stopPreview();return;}
      const resolved=findRecord(p.source);
      if(!p.saved&&resolved){const result=saveVerified(resolved);if(result==='saved')p.saved=true;else if(result==='blocked'){stopPreview();return;}}
      const source=p.source.sourceId?p.source:findRecord(p.source,metadata)||resolved||p.source;
      if(source.sourceId&&!activeSelection?.sourceId)activeSelection=source;
      const dialogs=infoCandidates().filter(d=>!p.before.has(d)&&visible(d));
      if(dialogs.length&&!p.sawDialog){p.sawDialog=true;trace('new-dialog',{count:dialogs.length});}
      for(const d of dialogs){
        const result=infoDialog(d,source);if(!result)continue;
        if(!p.saved&&source.sourceId&&result.text.trim()){
          trace('matched-info-original',{length:result.text.length});const status=saveVerified({...source,text:result.text});
          if(status==='saved')p.saved=true;else if(status==='blocked'){stopPreview();return;}
        }
        if(p.saved){const closed=closeInfo(d);stopPreview();if(!closed)toast('포켓OOC에 담았어요. 정보창은 직접 닫아 주세요.');return;}
      }
      if(expired||Date.now()-p.at>8500){trace('finished',{saved:p.saved,newDialogs:dialogs.length,idKnown:!!source.sourceId,cacheMatched:!!resolved});stopPreview();if(!p.saved)toast('원문을 자동으로 확인하지 못했어요.');}
    }finally{p.checking=false;}
  }
  onObserved=()=>checkPreview();
  function scan(){
    if(lastRoom!==room()){lastRoom=room();queueChatColor(true);stopPreview();removeImportUI();close();scope='all';category='';search='';menuSource=null;}
    launcher.hidden=!room()||!prefs.float;
    if(currentRoot&&!currentRoot.host.isConnected)close();
    for(const pop of document.querySelectorAll(POP)){
      const tabs=pop.querySelector('[role="tablist"]');if(!tabs)continue;const existing=tabs.querySelector('[data-pocket-ooc-tab]');if(existing){existing.hidden=!prefs.tab;styleTab(existing,tabs);continue;}if(!prefs.tab)continue;
      const b=btn('포켓OOC',e=>{e.stopPropagation();if(currentRoot&&mode==='inline'&&pop.contains(currentRoot.host))close();else open('inline',pop);});b.dataset.pocketOocTab='1';b.setAttribute('aria-pressed','false');tabs.style.overflowX='auto';b.style.cssText='flex:none;white-space:nowrap;background:transparent;border:0;padding:0 8px 8px;font-size:14px;';tabs.append(b);styleTab(b,tabs);
    }
    syncImportUI();
    for(const menu of document.querySelectorAll('[role="menu"][data-state="open"],[role="menu"]')){
      if(!visible(menu)||menu.getAttribute('data-state')==='closed'||importUI||!menuSource||Date.now()-menuSource.at>10000)continue;
      const opts=[...menu.querySelectorAll('[role="menuitem"],button')].filter(e=>e.closest('[role="menu"]')===menu);
      const view=opts.find(e=>e.textContent.trim()==='프롬프트 보기'),report=opts.find(e=>e.textContent.trim()==='신고'),mine=opts.find(e=>e.textContent.trim()==='내 단축어에 담기');
      if(!view||!mine||!report)continue;
      const anchor=report.closest('[role="menuitem"]')||report;
      if(anchor.parentElement?.closest('[role="menuitem"],button'))continue;
      const triggerId=menu.getAttribute('aria-labelledby');if(triggerId&&menuSource.triggerId&&triggerId!==menuSource.triggerId)continue;
      const source={...menuSource};
      const slot=el('div');slot.dataset.pocketOocImport='1';slot.setAttribute('aria-hidden','true');slot.style.cssText='display:block;width:100%;height:38px;min-height:38px;flex-shrink:0;pointer-events:none;';
      const b=el('button','포켓OOC에 담기','import-action');b.type='button';b.setAttribute('aria-label','포켓OOC에 담기');
      const nativeStyle=getComputedStyle(view);
      b.style.color=nativeStyle.color;b.style.fontFamily=nativeStyle.fontFamily;b.style.fontSize=nativeStyle.fontSize;b.style.fontWeight=nativeStyle.fontWeight;b.style.lineHeight=nativeStyle.lineHeight;b.style.paddingLeft=nativeStyle.paddingLeft;b.style.paddingRight=nativeStyle.paddingRight;

      // Reserve the gap and render the active button outside the native menu.
      anchor.before(slot);shadow.append(b);
      importUI={menu,slot,button:b,source,view,room:room()};syncImportUI();break;
    }
    checkPreview();
  }
  function captureSource(e){
    const a=e.composedPath().find(n=>n instanceof Element&&n.matches(ACTION));
    if(a&&a.closest(POP)){const next=sourceFrom(a);next.triggerId=a.querySelector('button[aria-label="더보기"]')?.id||'';if(importUI&&(norm(importUI.source.title)!==norm(next.title)||importUI.source.triggerId!==next.triggerId))removeImportUI();if(pendingPreview&&norm(next.title)!==norm(pendingPreview.source.title))stopPreview();menuSource=next;queue();}
  }
  window.addEventListener('pointerdown',captureSource,true);
  window.addEventListener('click',captureSource,true);
  document.addEventListener('click',e=>{const t=e.target;if(t instanceof Element&&t.closest(POP+' [role="tab"]')&&!t.closest('[data-pocket-ooc-tab]')&&mode==='inline')close();},true);
  let pending=false;function queue(){if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;scan();});}
  const observer=new MutationObserver(ms=>{if(ms.some(m=>[...m.addedNodes,...m.removedNodes].some(n=>n.nodeType===1&&!n.matches?.('[data-pocket-ooc-tab],[data-pocket-ooc-import],[data-pocket-ooc-panel]'))||m.type==='attributes'))queue();});
  observer.observe(document.body||document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['data-state','aria-selected']});
  addEventListener('popstate',queue);addEventListener('storage',e=>{if(e.key===KEY){load();queueChatColor(true);if(!editing)render();}});document.addEventListener('visibilitychange',queue);setInterval(()=>{if(!document.hidden&&(lastRoom!==room()||pendingPreview))queue();},750);
  // Presentation only: color a complete known !alias on a rendered user
  // message. Never modify its text, its hidden OOC, the editor, or a native
  // slash command. A recognized local alias must match an item in Pocket.
  const CHAT_GROUP='[data-message-group-id]';
  const CHAT_USER='.rounded-lg.break-all,[data-role="user"],[data-message-role="user"],[data-author-role="user"]';
  const CHAT_ASSIST='[data-role="assistant"],[data-message-role="assistant"],[data-author-role="assistant"]';
  const COLOR_EXCLUDE='[contenteditable],textarea,pre,code,button,[role="dialog"],[data-scene-hidden],[data-pocket-ooc-panel]';
  const chatColorStyle=el('style',`
    [data-pocket-chat-color="dark"]{color:#e69ab3!important;font-weight:600!important}
    [data-pocket-chat-color="light"]{color:#a64c72!important;font-weight:600!important}
  `);
  (document.head||document.documentElement).append(chatColorStyle);
  const colorDirty=new Set();let colorFrame=0,colorAll=true;
  function userMessageGroup(g,n){
    if(!g||!n||n.closest(COLOR_EXCLUDE)||n.closest(CHAT_ASSIST)||g.matches(CHAT_ASSIST))return false;
    const badge=g.querySelector('.memo-turn-badge');
    if(badge&&/답변/.test(badge.textContent))return false;
    return !!(n.closest(CHAT_USER)||g.matches(CHAT_USER)||badge&&/턴/.test(badge.textContent));
  }
  function colorTheme(n){
    // The site's actual current text tone is more reliable than system
    // color scheme when a separate theme extension is enabled.
    // Prefer the actual nontransparent background of this message.
    for(let e=n,i=0;e&&i<9;e=e.parentElement,i++){
      const bg=getComputedStyle(e).backgroundColor.match(/[\d.]+/g);
      if(bg&&bg.length>=3&&(bg.length<4||Number(bg[3])>=.8)){
        const lum=.2126*Number(bg[0])+.7152*Number(bg[1])+.0722*Number(bg[2]);return lum<128?'dark':'light';
      }
    }
    const rgb=getComputedStyle(n.parentElement||n).color.match(/[\d.]+/g);
    if(rgb&&rgb.length>=3){
      const lum=.2126*Number(rgb[0])+.7152*Number(rgb[1])+.0722*Number(rgb[2]);return lum>=128?'dark':'light';
    }
    return document.documentElement.classList.contains('dark')||matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light';
  }
  function colorGroup(g,aliases){
    if(!g?.isConnected)return;
    const marked=[...g.querySelectorAll('[data-pocket-chat-color]')];
    if(!marked.length&&!String(g.textContent||'').includes('!'))return;
    const desired=new Set();
    // Prefer the actual rendered markdown body; if a theme uses a different
    // container, safely fall back to the innermost complete matching element.
    const badge=g.querySelector('.memo-turn-badge');
    if(badge&&/답변/.test(badge.textContent)||g.matches(CHAT_ASSIST)){
      marked.forEach(n=>n.removeAttribute('data-pocket-chat-color'));return;
    }
    const candidates=[...g.querySelectorAll('.wrtn-markdown p,.wrtn-markdown, p, span, div')].filter(n=>{
      if(n.closest(CHAT_GROUP)!==g||!userMessageGroup(g,n)||n.querySelector(COLOR_EXCLUDE))return false;
      const t=String(n.textContent||'').trim();
      return t.startsWith('!')&&aliases.has(t);
    });
    for(const n of candidates){
      // If both a parent and its child match, color the innermost element
      // and leave controls/containers unchanged.
      if(candidates.some(other=>other!==n&&n.contains(other)))continue;
      desired.add(n);
      const tone=colorTheme(n);
      if(n.getAttribute('data-pocket-chat-color')!==tone)n.setAttribute('data-pocket-chat-color',tone);
    }
    for(const n of marked)if(!desired.has(n))n.removeAttribute('data-pocket-chat-color');
  }
  function queueChatColor(all=false){
    if(all)colorAll=true;if(colorFrame||document.hidden)return;
    colorFrame=requestAnimationFrame(()=>{
      colorFrame=0;
      const r=room(),aliases=new Set(state.filter(x=>!x.room||x.room===r).map(x=>localAlias(x.title)));
      const groups=colorAll?[...document.querySelectorAll(CHAT_GROUP)]:[...colorDirty];colorAll=false;colorDirty.clear();
      for(const g of groups)try{colorGroup(g,aliases);}catch{}
    });
  }
  const chatColorObserver=new MutationObserver(ms=>{
    let changed=false;
    for(const m of ms){
      const t=m.target.nodeType===1?m.target:m.target.parentElement;
      if(!t||t.closest(COLOR_EXCLUDE))continue;
      const g=t.closest(CHAT_GROUP);
      if(g){
        if(g.querySelector('[data-pocket-chat-color]')||!g.matches(CHAT_ASSIST)&&!/답변/.test(g.querySelector('.memo-turn-badge')?.textContent||'')){
          colorDirty.add(g);changed=true;
        }
        continue;
      }
      if(m.type==='childList')for(const n of m.addedNodes)if(n.nodeType===1&&!n.closest(COLOR_EXCLUDE)){
        if(n.matches(CHAT_GROUP)){colorDirty.add(n);changed=true;}
        for(const nested of n.querySelectorAll(CHAT_GROUP)){colorDirty.add(nested);changed=true;}
      }
    }
    if(changed)queueChatColor();
  });
  chatColorObserver.observe(document.body||document.documentElement,{subtree:true,childList:true,characterData:true});
  document.addEventListener('visibilitychange',()=>queueChatColor(true));
  queueChatColor(true);
  scan();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
