(async function(){
  const {api,esc,fmtDate}=window.Blog;
  const form=document.getElementById('guest-form'), status=document.getElementById('guest-status'), list=document.getElementById('guest-list'), button=form.querySelector('button');
  let token='', widget;
  try {
    const data=await api('/guestbook');
    list.innerHTML=data.messages.length ? data.messages.map(m=>`<article class="guest-message"><div><strong>${esc(m.name)}</strong><time>${fmtDate(m.created_ms)}</time></div><p>${esc(m.body)}</p></article>`).join('') : '<p class="muted">这里还没有公开留言，欢迎留下第一句话。</p>';
    if(!data.siteKey){status.textContent='留言功能尚未配置，请联系站长。';return;}
    const script=document.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.async=true;script.defer=true;
    script.onload=()=>{ try {widget=window.turnstile.render('#turnstile-widget',{sitekey:data.siteKey,callback:t=>{token=t;button.disabled=false;status.textContent='';},'expired-callback':()=>{token='';button.disabled=true;},'error-callback':()=>{token='';button.disabled=true;status.textContent='验证暂时不可用，请检查网络后重试。';}})} catch {status.textContent='验证暂时不可用，请稍后再试。';} };
    script.onerror=()=>{status.textContent='验证服务加载失败，请检查网络后重试。';};document.head.append(script);
  } catch(e){list.textContent='暂时无法加载留言，请稍后再试。';status.textContent=e.message;return;}
  form.addEventListener('submit',async e=>{
    e.preventDefault(); if(!token)return;
    button.disabled=true;status.textContent='正在发送…';
    try {await api('/guestbook',{method:'POST',body:JSON.stringify({name:form.elements.name.value,body:form.elements.body.value,website:form.elements.website.value,token})});form.reset();status.textContent='留言已收到，审核通过后会显示。';}
    catch(err){status.textContent=err.message;}
    finally {token='';if(window.turnstile && widget!==undefined)window.turnstile.reset(widget);}
  });
})();
