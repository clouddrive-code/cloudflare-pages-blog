/* Progressive same-origin navigation. The current page remains visible while
   cached translations are prepared; actual navigation remains a normal MPA load. */
(function(){
  if(document.body.classList.contains('admin-body'))return;
  const routes=new Map([['/','home'],['/index.html','home'],['/blog','blog'],['/blog.html','blog'],['/post','post'],['/post.html','post'],['/nav','nav'],['/nav.html','nav'],['/sponsor','sponsor'],['/sponsor.html','sponsor'],['/guestbook','guestbook'],['/guestbook.html','guestbook']]);
  const lang=document.documentElement.lang.startsWith('zh')?'zh':'en';
  const cacheKey=u=>'nav-translation:'+lang+':'+u.pathname+u.search;
  let job=null,seq=0,showTimer,bar,announce;
  function target(a,e){
    if(!a || e?.defaultPrevented || (e && (e.button!==0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) || a.hasAttribute('download') || (a.target && a.target.toLowerCase()!=='_self') || a.closest('[contenteditable="true"]'))return null;
    let u;try{u=new URL(a.href,location.href)}catch{return null}
    if(u.origin!==location.origin || !routes.has(u.pathname) || (u.pathname==='/post'&&!u.searchParams.get('slug')) || (u.pathname==='/post.html'&&!u.searchParams.get('slug')))return null;
    if(u.pathname===location.pathname&&u.search===location.search)return null; // same-page anchors and current page retain native behaviour
    return u;
  }
  function read(u){try{const v=JSON.parse(sessionStorage.getItem(cacheKey(u))||'null');return v&&Date.now()-v.at<30000?v.data:null}catch{return null}}
  function save(u,data){try{const payload=JSON.stringify({at:Date.now(),data});if(payload.length>=500000)return;for(let i=sessionStorage.length-1;i>=0;i--){const k=sessionStorage.key(i);if(k?.startsWith('nav-translation:')&&k!==cacheKey(u))sessionStorage.removeItem(k)}sessionStorage.setItem(cacheKey(u),payload)}catch{}}
  function begin(){
    if(!bar){bar=document.createElement('div');bar.className='navigation-progress';bar.setAttribute('aria-hidden','true');bar.append(document.createElement('span'));document.body.append(bar);
      announce=document.createElement('div');announce.className='navigation-status';announce.setAttribute('role','status');announce.setAttribute('aria-live','polite');document.body.append(announce)}
    clearTimeout(showTimer);bar.classList.remove('is-loading','is-complete');
    // Flush the zero-width start state so the progress transition actually runs.
    void bar.offsetWidth;bar.classList.add('is-loading');
    showTimer=setTimeout(()=>{if(bar?.classList.contains('is-loading')){bar.classList.add('is-visible');announce.textContent=lang==='en'?'Loading page…':'正在加载页面…'}},120);
  }
  function stop(){clearTimeout(showTimer);if(bar){bar.classList.remove('is-loading','is-visible','is-complete');announce.textContent=''}}
  function paramsFor(u){const scope=routes.get(u.pathname),p=new URLSearchParams({scope,lang,cached:'1'});if(scope==='post')p.set('slug',u.searchParams.get('slug')||'');if(scope==='home'){const n=parseInt(getComputedStyle(document.documentElement).getPropertyValue('--home-recent-limit'),10);if(Number.isInteger(n))p.set('limit',String(Math.min(9,Math.max(3,n))))}return p}
  async function prepare(u,signal){
    const existing=read(u);if(existing)return existing;
    try{const response=await fetch('/api/translation?'+paramsFor(u),{credentials:'same-origin',signal});if(!response.ok)throw Error('translation cache unavailable');const data=await response.json();if(!Array.isArray(data.translations)||data.error)throw Error('invalid translation response');save(u,data);return data}catch{return null}
  }
  function prefetch(u){
    if(navigator.connection?.saveData || read(u) || job?.url===u.href)return;
    if(job)job.controller.abort();const controller=new AbortController();const j={url:u.href,controller};job=j;
    j.promise=prepare(u,controller.signal).finally(()=>{if(job===j)job=null});
  }
  let hoverTimer;
  document.addEventListener('pointerover',e=>{if(e.pointerType==='touch')return;const u=target(e.target.closest('a'));clearTimeout(hoverTimer);if(u)hoverTimer=setTimeout(()=>prefetch(u),160)},{passive:true});
  document.addEventListener('pointerout',()=>clearTimeout(hoverTimer),{passive:true});
  document.addEventListener('touchstart',e=>{const u=target(e.target.closest('a'));if(u)prefetch(u)},{passive:true});
  document.addEventListener('click',async e=>{
    const u=target(e.target.closest('a'),e);if(!u)return;
    // Translation cache lookup is bounded; the page itself is still loaded normally.
    e.preventDefault();const current=++seq;begin();let j=job;
    if(!j||j.url!==u.href){if(j)j.controller.abort();const controller=new AbortController();j={url:u.href,controller};job=j;j.promise=prepare(u,controller.signal).finally(()=>{if(job===j)job=null});}
    const data=await Promise.race([j.promise,new Promise(resolve=>setTimeout(()=>resolve(null),800))]);
    if(current!==seq)return;
    if(!data){j.controller.abort();save(u,{translations:[],missing:1,next:null});}
    if(bar)bar.classList.add('is-complete');
    location.assign(u.href);
  });
  window.addEventListener('pagehide',()=>{seq++;if(job)job.controller.abort();stop()});
  window.addEventListener('pageshow',()=>{seq++;stop()});
  window.addEventListener('popstate',()=>{seq++;if(job)job.controller.abort();stop()});
})();
