// ==UserScript==
// @name         포켓 아카이브 · 턴 이동 테스트
// @namespace    local.crack.pocket-archive
// @version      0.1.3
// @updateURL    https://raw.githubusercontent.com/qwerty1816/-1/main/pocket-archive-test.user.js
// @downloadURL  https://raw.githubusercontent.com/qwerty1816/-1/main/pocket-archive-test.user.js
// @description  현재 방에서 대화를 저장하고 이전 로그를 불러와 원래 답변으로 이동합니다. 이 브라우저에만 저장됩니다.
// @match        https://crack.wrtn.ai/*
// @match        https://crack.wrtn.com/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==
(() => {
  'use strict';
  const hostId = 'pocket-archive-turn-test';
  if (window !== window.top || document.getElementById(hostId)) return;
  const G = '[data-message-group-id]';
  const room = () => location.pathname.match(/\/(?:episodes|chats?|c)\/([^/]+)/)?.[1] || '';
  const key = id => 'pocket-archive:turns:v1:' + id;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const clean = s => String(s || '').replace(/[\s\u200B\uFEFF]+/gu,' ').trim();
  const groupId = g => g.getAttribute('data-message-group-id');
  const list = () => Array.from(document.querySelectorAll(G)).filter(g =>
    groupId(g) && !g.closest('aside,[role="dialog"],[aria-hidden="true"]') && !g.parentElement?.closest(G));
  function scroller(g) {
    for (let n=g.parentElement; n && n!==document.body; n=n.parentElement) {
      if (n.clientHeight>40 && /auto|scroll|overlay/.test(getComputedStyle(n).overflowY) &&
          n.scrollHeight>n.clientHeight+1) return n;
    }
    return document.scrollingElement || document.documentElement;
  }
  function bounds(sc) {
    const v = window.visualViewport;
    const top = v?.offsetTop || 0, bottom = top + (v?.height || innerHeight);
    if (sc===document.scrollingElement) return {top,bottom};
    const r=sc.getBoundingClientRect();
    return {top:Math.max(top,r.top),bottom:Math.min(bottom,r.bottom)};
  }
  function edge(sc,old,offset=0) {
    const reverse = getComputedStyle(sc).flexDirection==='column-reverse';
    const span = Math.max(0,sc.scrollHeight-sc.clientHeight);
    const y = old ? Math.min(span,offset) : span;
    sc.scrollTop = reverse ? y-span : y;
  }
  // Read only the displayed variant. A group ID can describe several rerolls.
  // React metadata is optional; no store mutations, network hooks or API requests.
  function metadata(g,md) {
    const compare = [...g.querySelectorAll('button')].find(b => /답변\s*비교\s*\d+\s*\//.test(b.textContent));
    const index = compare?.textContent.match(/답변\s*비교\s*(\d+)\s*\//)?.[1] || '';
    let mid = md.closest('[data-message-id]')?.dataset.messageId || '';
    let ids, chosen, store, raw, foreign=false;
    try {
      for (const node of [md,compare,g]) {
        if (!node) continue;
        const k = Object.keys(node).find(s => s.startsWith('__reactFiber$'));
        let f=node[k], root=f;
        for(let i=0; root?.return && i<500; i++) root=root.return;
        if (root?.stateNode?.current && root.stateNode.current!==root) f=f?.alternate;
        for(let i=0; f && i<180; i++,f=f.return) {
          const p=f.memoizedProps;
          if (!p) continue;
          if (typeof p.content==='string' && 'isUserMessage' in p) raw ??= p.content;
          if (Array.isArray(p.messageIds)) {
            ids ??= p.messageIds;
            if (p.messageIds.includes(p.selectedMessageId)) chosen=p.selectedMessageId;
          }
          const v=p.value;
          if (typeof v?.chatId==='string' && v.chatId && 'selectedMessageId' in v) {
            if (v.chatId!==room()) foreign=true;
            chosen ??= v.selectedMessageId;
          }
          if (!store && typeof v?.getState==='function' && typeof v.subscribe==='function') {
            const state=v.getState();
            if (typeof state?.messages?.get==='function') store=state;
          }
        }
      }
      if (!ids && store?.messageGroups) {
        for(const part of store.messageGroups) {
          if (Array.isArray(part) && part[0]===groupId(g)) { ids=part; break; }
        }
      }
      if (!mid && ids?.length) {
        const matches=raw==null?[]:ids.filter(id=>store?.messages.get(id)?.content===raw);
        if (matches.length===1) mid=matches[0];
        else if (ids.includes(chosen)) mid=chosen;
        else if (ids.length===1) mid=ids[0];
      }
    } catch { /* isolated script context: verify group and rendered text */ }
    return {mid:typeof mid==='string'?mid:'',index,foreign};
  }
  function readGroup(g) {
    if (!g?.isConnected || g.querySelector('textarea,[contenteditable="true"]')) return null;
    const nodes = [...g.querySelectorAll('.wrtn-markdown,.markdown-body')].filter(n =>
      !n.parentElement.closest('.wrtn-markdown,.markdown-body') && !n.closest('[aria-hidden="true"],[hidden]') &&
      n.getClientRects().length && getComputedStyle(n).visibility!=='hidden');
    if (!nodes.length) return null;
    const text = nodes.map(n=>n.innerText.trim()).filter(Boolean).join('\n\n');
    if (!clean(text)) return null;
    const meta=metadata(g,nodes[0]);
    if (meta.foreign) return null;
    return {gid:groupId(g),mid:meta.mid,index:meta.index,text};
  }
  function compareMark(mark,live) {
    if (!live || live.gid!==mark.gid) return 'unknown';
    if (live.mid && mark.mid && live.mid!==mark.mid) return 'variant';
    if (clean(live.text)!==clean(mark.text)) return 'changed';
    if (live.mid && mark.mid) return 'exact';
    if (live.index!==mark.index) return 'variant';
    return 'text';
  }
  const host=document.createElement('div');
  host.id=hostId;
  host.style.cssText='all:initial;position:fixed;right:8px;top:35%;z-index:2147483646;display:block';
  const ui=host.attachShadow({mode:'open'});
  ui.innerHTML=`<style>
    *{box-sizing:border-box} [hidden]{display:none!important}
    :host{color-scheme:light} div,button,article,p{font:14px/1.45 system-ui,sans-serif;color:#35284c}
    button{font-weight:600;cursor:pointer;padding:8px 10px;border:1px solid #c5bad9;background:#f4effc;border-radius:10px;touch-action:manipulation;min-height:40px}
    #open{background:#5f4787;color:white;font-size:19px;width:42px;height:42px;padding:0;border-radius:50%}
    #box,#bar{background:#fffdff;padding:12px;border-radius:14px;box-shadow:0 3px 22px #23173840;border:1px solid #c7bcdb}
    #box{position:fixed;right:8px;top:14%;width:min(335px,95vw);max-height:70vh;max-height:70dvh;overflow:auto;overscroll-behavior:contain}
    #bar{position:fixed;bottom:calc(14px + env(safe-area-inset-bottom));right:8px;max-width:94vw;display:flex;align-items:center;gap:8px}
    #bar button{flex:none}.row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
    b{flex:1} p{margin:8px 0;white-space:pre-wrap;overflow-wrap:anywhere}
    article{border-top:1px solid #dad2e6;margin-top:10px;padding-top:8px} small{color:#655573}
    #lines{display:flex;gap:3px;align-items:center}
    #lines button{font-size:13px;padding:6px 8px;min-height:34px;flex:1}
    .sub{display:flex;align-items:center;gap:8px;margin:10px 0}
    .sub #lines{flex:1}
    button[aria-pressed=true],.primary{background:#604786;color:white;border-color:#604786}
    button:disabled{opacity:.5}
    button.quote{font-size:12px;color:#604786;padding:4px 7px;min-height:33px}
    .meta{justify-content:space-between}
    .preview,.original{line-height:1.6}
    #box:not(.allLines) .preview{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:var(--lines);overflow:hidden}
    #box:not(.allLines) .preview>span{display:none}
    mark{background:#eee5ff;color:#472971;border-radius:3px}
    #editor{position:fixed;right:8px;top:10%;width:min(380px,96vw);height:76vh;height:76dvh;
      background:#fffdff;padding:12px;display:flex;flex-direction:column;gap:9px;
      border:1px solid #c7bcdb;border-radius:14px;box-shadow:0 3px 22px #23173840;overflow:auto;overscroll-behavior:contain}
    .options{position:relative;flex:1;min-height:100px;overflow:auto;overscroll-behavior:contain}
    .options .passage{margin:0 0 10px;line-height:1.8;white-space:pre-line;text-align:left}
    .options .passage button{display:inline;appearance:none;-webkit-appearance:none;color:inherit;background:transparent;
      border:0;padding:0;min-height:0;border-radius:3px;font:inherit;text-align:left;overflow-wrap:anywhere;white-space:inherit;
      -webkit-box-decoration-break:clone;box-decoration-break:clone}
    .options .passage button[aria-pressed=true]{background:#e1d3ff;color:#412168}
    .options .passage button:focus-visible{outline:2px solid #8766ba}
    #lastMove:not([hidden]){display:block;line-height:1.5;padding:6px 0;font-weight:600;color:#594070}
    .options textarea{box-sizing:border-box;width:100%;height:100%;resize:none;font:16px/1.55 system-ui,sans-serif;
      padding:8px;color:#35284c;background:white;border:1px solid #c7bcdb;border-radius:8px;-webkit-user-select:text;user-select:text}
    .feedback{font-size:13px;line-height:1.45;overflow-wrap:anywhere;max-height:4.35em;overflow:auto;flex:none}
    .primary{flex:1}
    #pick{background:#604786;color:white}#note{color:#653087;font-weight:600}
  </style>
  <button id="open" title="북마크" aria-label="북마크">🔖</button>
  <div id="box" hidden>
    <div class="row"><b>북마크 · 현재 방</b><button id="close">닫기</button></div>
    <div class="row"><button id="pick">답변 선택</button><button id="latest">최신 대화로</button></div>
    <div class="sub"><small>미리보기</small><div id="lines" role="group" aria-label="미리보기 길이"><button data-count="3">3줄</button><button data-count="5">5줄</button><button data-count="10">10줄</button><button data-count="all">전체</button></div></div>
    <small id="lastMove" hidden></small>
    <p id="note" role="status"></p>
    <small>이 브라우저에만 본문을 저장해요. 사이트 데이터 삭제 시 사라져요.</small>
    <div id="marks"></div>
  </div>
  <div id="editor" hidden role="dialog" aria-label="대표 문장 선택"></div>
  <div id="bar" hidden><span id="msg" role="status"></span><button id="cancel">취소</button></div>`;
  document.documentElement.appendChild(host);
  const $=id=>ui.getElementById(id);
  let rid=room(), mode='idle', task=null, timer, clearFlash=()=>{};
  function show(next,message='') {
    clearTimeout(timer);
    mode=next;
    host.style.display=rid?'block':'none';
    $('open').hidden=next!=='idle';
    $('box').hidden=next!=='panel';
    $('editor').hidden=next!=='edit';
    if (next!=='edit') $('editor').replaceChildren();
    $('bar').hidden=!['pick','jump','notice'].includes(next);
    $('msg').textContent=message;
    $('cancel').textContent=next==='notice'?'닫기':'취소';
    if(next==='notice') timer=setTimeout(()=>show('idle'),4200);
  }
  function sync() {
    const id=room();
    if (id===rid) return;
    rid=id; task=null; head=null; clearFlash();
    $('lastMove').hidden=true; $('lastMove').textContent='';
    $('marks').replaceChildren(); $('note').textContent='';
    show('idle');
  }
  function load() {
    const items=JSON.parse(localStorage.getItem(key(rid))||'[]');
    if (!Array.isArray(items) || !items.every(m=>m?.room===rid && typeof m.text==='string' && m.gid && m.uid)) throw Error();
    return items;
  }
  function persist(items) {
    if (items.length) localStorage.setItem(key(rid),JSON.stringify(items));
    else localStorage.removeItem(key(rid));
  }
  function action(label,fn) {
    const b=document.createElement('button');
    b.textContent=label; b.onclick=fn; return b;
  }
  const linesKey='pocket-archive:preview-lines:v1';
  function applyLines(value) {
    const length=['3','5','10','all'].includes(value)?value:'5';
    $('box').style.setProperty('--lines',length==='all'?'unset':length);
    $('box').classList.toggle('allLines',length==='all');
    for(const b of $('lines').children) b.setAttribute('aria-pressed',String(b.dataset.count===length));
  }
  function readLines() {
    try { applyLines(localStorage.getItem(linesKey)); } catch { applyLines('5'); }
  }
  for(const b of $('lines').children) b.onclick=()=>{
    const count=b.dataset.count;
    applyLines(count);
    try { localStorage.setItem(linesKey,count); }
    catch { $('note').textContent='이번 화면에만 길이를 적용했어요. 저장 공간을 확인해 주세요.'; }
  };
  function quoteRange(mark) {
    const part=mark.quote;
    return Array.isArray(part) && part.length===2 && part.every(Number.isInteger) &&
      part[0]>=0 && part[1]>part[0] && part[1]<=mark.text.length ? part : null;
  }
  // Treat the original snapshot as immutable. Store only UTF-16 offsets in it.
  function renderBody(body,mark,full) {
    body.className=full?'original':'preview';
    const range=quoteRange(mark);
    if(!range) {
      body.textContent=full?mark.text:mark.text.replace(/\n[ \t]*\n+/g,'\n');
      return;
    }
    const [a,b]=range;
    const selected=document.createElement('mark');
    selected.textContent=mark.text.slice(a,b);
    const before=document.createElement('span'), after=document.createElement('span');
    before.textContent=mark.text.slice(0,a); after.textContent=mark.text.slice(b);
    body.replaceChildren(before,selected,after);
  }
  // Use line boundaries except inside paired dialogue quotes. Preserve offsets in the snapshot.
  function passageRanges(text) {
    const ranges=[];
    let start=0;
    const emit=end=>{
      const part=text.slice(start,end), value=part.trim();
      if(value) {
        const a=start+part.indexOf(value);
        ranges.push([a,a+value.length]);
      }
      start=end+1;
    };
    for (const m of text.matchAll(/“[^“”]*”|"[^"]*"|「[^「」]*」|『[^『』]*』|\n/gu)) {
      if(m[0]==='\n') emit(m.index);
    }
    emit(text.length);
    return ranges;
  }
  function editQuote(mark,card,trigger) {
    sync(); if(mark.room!==rid) return;
    const box=$('box'), oldTop=box.scrollTop;
    const original=mark.text;
    let choice=quoteRange(mark), exact=false;
    show('edit');
    const root=$('editor'), header=document.createElement('div'), footer=document.createElement('div');
    const area=document.createElement('div'), hint=document.createElement('small'), feedback=document.createElement('div');
    const title=document.createElement('b'); title.textContent='대표 문장 선택';
    header.className=footer.className='row'; area.className='options';
    feedback.className='feedback'; feedback.setAttribute('role','status');
    function back(updated=false) {
      sync(); if(mode!=='edit'||mark.room!==rid) return;
      show('panel'); box.scrollTop=oldTop;
      if(updated) {
        const delta=card.getBoundingClientRect().top-box.getBoundingClientRect().top;
        if(delta<0 || delta>box.clientHeight-110) box.scrollTop+=delta-12;
      }
      trigger.focus({preventScroll:true});
    }
    function saveQuote(range) {
      sync(); if(mode!=='edit'||mark.room!==rid) return;
      try {
        const items=load(), current=items.find(x=>x.uid===mark.uid);
        if(!current || current.text!==original || JSON.stringify(current.quote)!==JSON.stringify(mark.quote)) {
          panel('다른 창에서 북마크가 바뀌었어요. 다시 확인해 주세요.'); return;
        }
        if(range) current.quote=range.slice();
        else delete current.quote;
        persist(items);
        if(range) mark.quote=range.slice();
        else delete mark.quote;
        card.refresh(); back(true);
      } catch { feedback.textContent='저장하지 못했어요. 저장 공간을 확인해 주세요.'; }
    }
    const reset=action('지정 해제',()=>saveQuote(null)), save=action('저장',()=>{if(choice) saveQuote(choice);});
    save.className='primary'; reset.hidden=!choice;
    function choose(range) {
      choice=range;
      save.disabled=!range;
      feedback.textContent=range?'선택한 부분  ·  '+clean(original.slice(...range)):'목록에 표시할 부분을 골라 주세요.';
    }
    function redraw() {
      area.replaceChildren(); area.scrollTop=0;
      toggle.textContent=exact?'문단 선택':'직접 선택';
      if(exact) {
        hint.textContent='원문에서 원하는 부분을 길게 누르거나 드래그해 선택한 뒤 저장해 주세요.';
        const raw=document.createElement('textarea');
        raw.readOnly=true; raw.value=original; raw.setAttribute('aria-label','저장한 원문');
        area.append(raw);
        if(choice) raw.setSelectionRange(...choice);
        function selection() {
          if (!raw.isConnected || !exact || raw.selectionStart===raw.selectionEnd) return;
          const selected=raw.value.slice(raw.selectionStart,raw.selectionEnd);
          const trimmed=selected.trim();
          if(!trimmed) return;
          const a=raw.selectionStart+selected.indexOf(trimmed);
          choose([a,a+trimmed.length]);
        }
        for(const name of ['select','selectionchange','keyup','mouseup','touchend','blur']) raw.addEventListener(name,selection);
        save.onpointerdown=selection;
      } else {
        save.onpointerdown=null;
        hint.textContent='원하는 문단을 누르세요. 이어서 마지막 문단을 누르면 그 사이까지 선택돼요. 같은 문단을 다시 누르면 선택이 풀려요.';
        const ranges=passageRanges(original), buttons=[];
        let anchor=-1;
        function paint() {
          buttons.forEach((button,i)=>{
            const [a,b]=ranges[i];
            button.setAttribute('aria-pressed',String(!!choice && choice[0]<b && choice[1]>a));
          });
        }
        ranges.forEach(([a,b],i)=>{
          const line=document.createElement('p'); line.className='passage';
          const button=action(original.slice(a,b),()=>{
            if(anchor===i || (anchor<0 && choice && choice[0]===a && choice[1]===b)) {
              anchor=-1; choose(null);
            } else if(anchor<0) {
              anchor=i; choose([a,b]);
            } else {
              choose([ranges[Math.min(i,anchor)][0],ranges[Math.max(i,anchor)][1]]);
              anchor=-1;
            }
            paint();
          });
          buttons.push(button); line.append(button); area.append(line);
        });
        paint();
        const active=buttons.find(b=>b.getAttribute('aria-pressed')==='true');
        if(active) area.scrollTop=Math.max(0,active.offsetTop-24);

      }
    }
    const toggle=action('직접 선택',()=>{exact=!exact;redraw();});
    header.append(title,toggle,action('취소',()=>back()));
    footer.append(reset,save);
    root.replaceChildren(header,hint,area,feedback,footer);
    choose(choice);redraw();
  }
  function panel(note='') {
    sync(); if(!rid) return;
    show('panel'); readLines();
    $('note').textContent=note;
    const root=$('marks'); root.replaceChildren();
    try {
      const items=load();
      if (!items.length) root.textContent='아직 저장한 대화가 없어요.';
      for (const mark of items) {
        const card=document.createElement('article'), when=document.createElement('small');
        when.textContent=new Date(mark.at).toLocaleString('ko-KR')+' 저장';
        const body=document.createElement('p'), row=document.createElement('div');
        row.className='row';
        const meta=document.createElement('div'); meta.className='row meta';
        const quote=action('대표 문장 지정',()=>editQuote(mark,card,quote));
        quote.className='quote'; meta.append(when,quote);
        let full=false;
        const view=action('저장본',()=>{
          full=!full; renderBody(body,mark,full); view.textContent=full?'접기':'저장본';
          const box=$('box'), delta=meta.getBoundingClientRect().top-box.getBoundingClientRect().top;
          if(delta<0 || delta>box.clientHeight*0.45) box.scrollTop+=delta-10;
        });
        card.refresh=()=>{
          full=false; view.textContent='저장본';
          quote.textContent=quoteRange(mark)?'대표 문장 변경':'대표 문장 지정';
          renderBody(body,mark,false);
        };
        card.refresh();
        row.append(action('이 턴으로 가기',()=>jump(mark)),view,action('삭제',()=>{
          if (!confirm('이 북마크만 삭제할까요? 채팅 원문은 그대로 남아요.')) return;
          sync(); if (rid!==mark.room) return;
          try { persist(load().filter(m=>m.uid!==mark.uid)); panel('북마크를 삭제했어요.'); }
          catch { panel('저장 공간을 확인해 주세요. 삭제하지 못했어요.'); }
        }));
        card.append(meta,body,row); root.append(card);
      }
    } catch { root.textContent='북마크를 읽을 수 없어요. 브라우저의 사이트 저장 권한을 확인해 주세요.'; }
    $('box').scrollTop=0;
  }
  function capture(e) {
    if (mode!=='pick'||e.composedPath().includes(host)) return;
    sync(); if(mode!=='pick') return;
    const g=e.target.closest?.(G);
    if(!g) {
      $('msg').textContent='메시지를 찾지 못했어요. 대화 본문 안의 글자를 눌러 주세요.';
      return;
    }
    if(e.target.closest('button,a,input,textarea,select,[role="button"],[contenteditable="true"]')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const info=readGroup(g);
    if(!info) { $('msg').textContent='본문을 읽지 못했어요. 답변이 끝난 뒤 글자를 눌러 주세요.'; return; }
    try {
      const items=load();
      if(items.some(m=>['exact','text'].includes(compareMark(m,info)))) return panel('이미 저장한 답변이에요.');
      const at=Date.now();
      items.unshift({...info,room:rid,at,uid:at+'-'+Math.random().toString(36).slice(2)});
      persist(items);
      panel('저장했어요 · '+(info.mid?'메시지 ID와 본문 확인':'그룹과 본문으로 확인'));
    } catch { panel('저장하지 못했어요. 브라우저의 저장 권한과 남은 공간을 확인해 주세요.'); }
  }
  function flash(g) {
    clearFlash();
    const old=g.style.getPropertyValue('box-shadow'), priority=g.style.getPropertyPriority('box-shadow');
    g.style.setProperty('box-shadow','inset 0 0 0 3px #9871d6, inset 0 0 0 200vmax #a57ae52b','important');
    const value=g.style.getPropertyValue('box-shadow');
    const done=setTimeout(()=>clearFlash(),2600);
    clearFlash=()=>{
      clearTimeout(done);
      if(g.style.getPropertyValue('box-shadow')===value) g.style.setProperty('box-shadow',old,priority);
      clearFlash=()=>{};
    };
  }
  function valid(t) { return task===t && room()===t.room && !document.hidden; }
  function finish(t,msg) {
    if(task!==t) return;
    task=null; sync();
    if(t.room!==rid) return;
    const elapsed=((performance.now()-t.started)/1000).toFixed(1)+'초';
    // Keep only a content-free summary on screen until the room changes or reloads.
    const report=elapsed+' · '+t.route+' · 목록 '+t.count+'개 · '+msg;
    $('lastMove').textContent='최근 탐색 · '+report;
    $('lastMove').hidden=false;
    show('notice',report);
  }
  function find(groups,mark) {
    const matches=groups.filter(g=>groupId(g)===mark.gid);
    return matches.find(g=>g.getClientRects().length) || matches[0];
  }
  async function land(t,mark,node) {
    let result, steady=0, pos=-1;
    for(let i=0;i<18 && valid(t);i++) {
      const g=node.isConnected && groupId(node)===mark.gid ? node : find(list(),mark);
      if (!g) return finish(t,'대화가 다시 그려졌어요. 한 번 더 시도해 주세요.');
      if(g.hasAttribute('data-cpb-fold')) return finish(t,'다른 유틸에서 이 턴을 접었어요. 대화를 펼친 뒤 다시 시도해 주세요.');
      const sc=scroller(g), {top,bottom}=bounds(sc);
      const y=top+Math.min(120,Math.max(20,(bottom-top)*0.23));
      const before=g.getBoundingClientRect();
      if (before.height && Math.abs(before.top-y)>3) sc.scrollTop+=before.top-y;
      await sleep(150);
      if(!valid(t)) return;
      if (!g.isConnected || groupId(g)!==mark.gid) {steady=0;continue;}
      result=compareMark(mark,readGroup(g));
      const r=g.getBoundingClientRect(), view=bounds(sc);
      const visible=r.bottom>view.top+8 && r.top<view.bottom-8 && r.height>0;
      if(visible && (result==='exact'||result==='text')) {
        steady=Math.abs(r.top-pos)<4?steady+1:1; pos=r.top;
        if(steady>=5) {
          flash(g);
          return finish(t,result==='exact'?'도착했어요 · 메시지 ID와 본문 일치':'그룹과 본문 일치 · 개별 ID 미확인');
        }
      } else steady=0;
    }
    if (!valid(t)) return;
    if(result==='variant'||result==='changed') return finish(t,'같은 턴에 다른 답변이 보여요. 답변 비교나 저장본을 확인해 주세요.');
    finish(t,'턴은 찾았지만 화면에서 본문을 확인하지 못했어요.');
  }
  // Only use the chat's own directional controls. Do not manipulate its cache,
  // answer selector, composer, history requests or "send" controls.
  const navIcons={up:'m12 6.87 8.09 8.08',down:'M20.09 8.3 12 16.4'};
  const navNames={
    up:/^(?:맨 위(?:로)?|첫 (?:메시지|대화)(?:로)?|처음으로|scroll to top)$/i,
    down:/^(?:맨 아래(?:로)?|최신 (?:메시지|대화)(?:로)?|마지막 메시지로|scroll to bottom)$/i
  };
  function matchesNav(button,dir) {
    if (!button?.isConnected || button.disabled || button.form || !button.closest('main') ||
        button.closest('[data-message-group-id],form,aside,[role="dialog"],[role="menu"],[aria-disabled="true"],[hidden],[inert]')) return false;
    const name=clean(button.getAttribute('aria-label')||button.title);
    const icon=button.querySelector('svg path')?.getAttribute('d')?.replace(/\s+/g,' ').trim()||'';
    if (!navNames[dir].test(name) && !icon.startsWith(navIcons[dir])) return false;
    if (/전송|답변|삭제|보내기|send|delete|regenerate/i.test(name+' '+button.textContent)) return false;
    const r=button.getBoundingClientRect(), style=getComputedStyle(button);
    return r.width>0 && r.height>0 && style.visibility==='visible' && style.pointerEvents!=='none';
  }
  function control(dir) {
    const buttons=[...document.querySelectorAll('main button:not([data-message-group-id] button)')].filter(b=>matchesNav(b,dir));
    return buttons.length===1?buttons[0]:null;
  }
  // Oldest to newest, including when the list is a reversed flex column.
  function ordered(groups) {
    if (groups.length<2) return groups;
    const a=groups[0], b=groups[groups.length-1];
    const reversed=getComputedStyle(a.parentElement).flexDirection==='column-reverse';
    return reversed || (a.getClientRects().length && b.getClientRects().length &&
      a.getBoundingClientRect().top>b.getBoundingClientRect().top) ? groups.slice().reverse():groups;
  }
  let head=null;
  function rememberHead(groups) {
    if(!groups.length) return;
    // Some builds keep both segments in the same list. Others replace the
    // recent segment with the beginning. Remember the boundary before ^.
    head={room:rid,join:groupId(groups[0]),tail:groupId(groups[groups.length-1]),since:performance.now()};
  }
  window.addEventListener('click',e=>{
    if(!e.isTrusted || !room() || e.composedPath().includes(host)) return;
    const b=e.target.closest?.('button');
    if(!b) return;
    sync();
    if(matchesNav(b,'up') && !head) rememberHead(ordered(list()));
    else if(matchesNav(b,'down')) head=null;
  },true);
  function seam(groups) {
    if(!head || head.room!==rid) return null;
    const at=groups.findIndex(g=>groupId(g)===head.join);
    if(at===0) return null;
    return {boundary:at<0?null:groups[at],front:groups[at<0?groups.length-1:at-1]};
  }
  function moveFront(sc,split,nudge=0) {
    const node=split.boundary;
    if(!node?.getClientRects().length) {
      edge(sc,true,sc.scrollHeight-sc.clientHeight-nudge);
      return;
    }
    // Show the junction between the oldest page and the recent segment.
    const view=bounds(sc);
    sc.scrollTop+=node.getBoundingClientRect().top-(view.bottom-Math.min(sc.clientHeight*0.24,150)+nudge);
  }
  function navTask(route) {
    clearFlash();
    const t={room:rid,started:performance.now(),route,count:0,steps:0};
    task=t;return t;
  }
  async function revealButton(t,dir,sc) {
    let btn=control(dir);
    if(btn) return btn;
    if(sc.scrollHeight-sc.clientHeight<160) return null;
    // The native arrows may appear only after leaving the edge.
    const span=sc.scrollHeight-sc.clientHeight;
    const offset=Math.min(span*0.5,Math.max(900,sc.clientHeight*1.6));
    const rev=getComputedStyle(sc).flexDirection==='column-reverse';
    const y=rev ? span+sc.scrollTop : sc.scrollTop;
    if(y<offset || y>span-offset) edge(sc,true,y<offset?offset:span-offset);
    for(let i=0;i<5 && valid(t);i++) {
      await sleep(140);
      if(!valid(t)) return null;
      btn=control(dir);
      if(btn) return btn;
    }
    return null;
  }
  async function startFromTop(t,mark,sc) {
    const b=await revealButton(t,'up',sc);
    if(!valid(t)||!b||!matchesNav(b,'up')) return false;
    const groups=ordered(list());
    if(!groups.length||find(groups,mark)) return false;
    rememberHead(groups);
    t.route='처음 이동'; $('msg').textContent='처음 대화를 여는 중…';
    b.click();
    // Give the native view time to change and finish smooth scrolling.
    for(let i=0;i<24 && valid(t);i++) {
      await sleep(180);
      if(!valid(t)) return false;
      const now=ordered(list());
      if(find(now,mark)) return true;
      if(now.length && seam(now)) {await sleep(320);return true;}
    }
    if(valid(t)) {head=null;t.route='위로 탐색';}
    return false;
  }
  async function unFold(t,mark,g) {
    if(!g.matches('[data-cpb-fold],[data-cmu-fold]')) return g;
    const sc=scroller(g);
    $('msg').textContent='접힌 대화가 펼쳐지길 기다리는 중…';
    edge(sc,true);
    for(let i=0;i<10 && valid(t);i++){
      await sleep(180); if(!valid(t)) return null;
      const hit=find(list(),mark);
      if(hit && !hit.matches('[data-cpb-fold],[data-cmu-fold]')) return hit;
    }
    return null;
  }
  async function jump(mark) {
    sync(); if(!rid || mark.room!==rid || task) return;
    const t=navTask('현재 목록');
    show('jump','저장한 턴 찾는 중…');
    let stamp='',changed=t.started,retry=0,tried=false,firstCount=0,emptySince=0;
    try {
      while(valid(t)) {
        const groups=ordered(list()), now=performance.now();
        t.count=groups.length;
        const hit=find(groups,mark);
        if(hit) {
          const target=await unFold(t,mark,hit);
          if(!valid(t)) return;
          if(!target) return finish(t,'다른 확프에서 대화를 접어 두었어요. 펼친 뒤 다시 시도해 주세요.');
          await land(t,mark,target);return;
        }
        if(now-t.started>180000 || t.steps>=180) return finish(t,'탐색 한도에 도달했어요. 다시 누르면 이어서 찾아요.');
        if(!groups.length) {
          emptySince ||= now;
          if(now-emptySince>7500) return finish(t,'채팅 목록을 읽지 못했어요. 방이 열린 뒤 다시 눌러 주세요.');
          await sleep(300);continue;
        }
        emptySince=0;
        const sc=scroller(groups[0]);
        if(!firstCount) firstCount=groups.length;
        const split=seam(groups);
        if(head && !split && now-head.since>6000) head=null;
        const sig=[groups.length,groupId(groups[0]),groupId(groups[groups.length-1]),split&&groupId(split.front)].join('|');
        const fresh=sig!==stamp;
        if(fresh) {stamp=sig; changed=now; retry=0; t.steps++;}
        const still=now-changed;
        // Check the nearby pages first (e.g. 1163 in a room at 1183).
        // For distant bookmarks try the opposite end once, or when paging stalls.
        if(!tried && !head && (groups.length-firstCount>=60 || t.steps>=5 || still>3500)) {
          tried=true;
          const opened=await startFromTop(t,mark,sc);
          if(!valid(t))return;
          if(opened) {stamp='';continue;}
          if(find(list(),mark)) continue;
          stamp='';continue;
        }
        t.route=split?'처음부터':'위로 탐색';
        if(fresh || retry) $('msg').textContent=t.route+' · 목록 '+groups.length+'개 · '+Math.floor((now-t.started)/1000)+'초';
        if(fresh) {
          if(split) moveFront(sc,split); else edge(sc,true);
        } else if(still>16000) {
          return finish(t,'16초 동안 대화가 더 로딩되지 않았어요. 저장본은 남아 있어요.');
        } else if(retry<4 && still>[1500,4000,7800,12000][retry]) {
          const distance=Math.min(sc.clientHeight*(1.2+retry*0.45),sc.scrollHeight*0.48);
          retry++;
          if(split) moveFront(sc,split,distance); else edge(sc,true,distance);
          await sleep(310);
          if(!valid(t)) return;
          if(sc.isConnected && !find(list(),mark)) {
            if(split) moveFront(sc,split); else edge(sc,true);
          }
        }
        await sleep(390);
      }
    } catch { finish(t,'탐색 중 화면이 바뀌었어요. 다시 시도해 주세요.'); }
    finally { if(task===t) {task=null;sync();show('idle');} }
  }
  async function latest() {
    sync();if(!rid || task) return;
    const initial=ordered(list());
    if(!initial.length) return panel('채팅 본문이 보일 때 다시 눌러 주세요.');
    const t=navTask('최신 복귀');
    show('jump','최신 대화로 이동 중…');
    try {
      const sc=scroller(initial[initial.length-1]);
      const button=await revealButton(t,'down',sc);
      if(!valid(t)) return;
      const used=!!button && matchesNav(button,'down');
      const knownTail=head?.tail;
      if(used) {button.click();await sleep(550);}
      let lastId='',stable=0,changes=0,lastHeight=0;
      while(valid(t) && performance.now()-t.started<12000) {
        const groups=ordered(list()), end=groups[groups.length-1];
        if(!end) {await sleep(240);continue;}
        t.count=groups.length;
        const parent=scroller(end), id=groupId(end);
        if(lastId && id!==lastId) changes++;
        edge(parent,false);
        await sleep(260);
        if(!valid(t))return;
        const height=parent.scrollHeight;
        const dist=getComputedStyle(parent).flexDirection==='column-reverse' ?
          Math.abs(parent.scrollTop):Math.abs(height-parent.clientHeight-parent.scrollTop);
        if(id===lastId && lastHeight===height && dist<5 && end.isConnected && end.getClientRects().length) stable++;
        else stable=0;
        lastId=id;lastHeight=height;
        if(stable>=4) {
          const check=ordered(list());
          if(!check.length || groupId(check[check.length-1])!==id) {stable=0;continue;}
          if(knownTail && !check.some(g=>groupId(g)===knownTail)) {
            if(!changes && performance.now()-t.started>5200) break;
            continue;
          }
          head=null;
          return finish(t,used?'크랙 아래 버튼으로 이동했어요.':'불러온 대화의 끝에 도착했어요. 최신 여부는 확인해 주세요.');
        }
        if(changes>=12)break;
      }
      if(valid(t))finish(t,'최신 대화를 확인하지 못했어요. 크랙의 아래 화살표를 직접 눌러 주세요.');
    } catch { finish(t,'최신 이동이 멈췄어요. 크랙의 아래 화살표를 직접 눌러 주세요.'); }
    finally { if(task===t){task=null;sync();show('idle');} }
  }
  function cancel() {
    if(task && rid===room()) {
      $('lastMove').textContent='최근 탐색 · '+((performance.now()-task.started)/1000).toFixed(1)+'초 · '+task.route+' · 목록 '+task.count+'개 · 취소';
      $('lastMove').hidden=false;
    }
    task=null; show('idle');
  }
  $('open').onclick=()=>panel();
  $('close').onclick=$('cancel').onclick=cancel;
  $('pick').onclick=()=>{sync();
    if(!rid) return;
    if(!list().length) return panel('이 방의 메시지 목록을 찾지 못했어요. 대화가 표시된 뒤 다시 눌러 주세요.');
    show('pick','저장할 답변의 본문을 눌러 주세요.');};
  $('latest').onclick=latest;
  window.addEventListener('click',capture,true);
  window.addEventListener('keydown',e=>{if(e.key==='Escape' && mode!=='idle') cancel();},true);
  window.addEventListener('popstate',sync);
  window.addEventListener('pagehide',cancel);
  document.addEventListener('visibilitychange',()=>{if(document.hidden && task) cancel();});
  window.addEventListener('storage',e=>{if(e.key===linesKey) readLines(); if(mode==='panel' && e.key===key(rid)) panel();});
  setInterval(sync,450);
  show('idle');
})();
