/* 导航页：按分类分组展示链接卡片 */
(function () {
  const { esc, linkIcon, bootstrap } = window.Blog;
  const host = document.getElementById('links-host');
  const searchEl = document.getElementById('search');
  let links = [];
  const iconCache = new Map();

  function card(l) {
    let hostname = '';
    try { hostname = new URL(l.url).hostname.replace(/^www\./, ''); } catch {}
    return `
      <a class="card link-card" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">
        ${linkIcon(l)}
        <div class="info">
          <div class="name" data-no-translate>${esc(l.name)}<span class="ext">↗</span></div>
          ${l.description ? `<div class="desc">${esc(l.description)}</div>` : ''}
          ${hostname ? `<div class="host">${esc(hostname)}</div>` : ''}
        </div>
      </a>`;
  }

  function render() {
    const q = (searchEl.value || '').trim().toLowerCase();
    const filtered = links.filter(
      (l) =>
        !q ||
        l.name.toLowerCase().includes(q) ||
        (l.description || '').toLowerCase().includes(q) ||
        l.url.toLowerCase().includes(q)
    );

    if (!filtered.length) {
      host.innerHTML = links.length
        ? `<div class="card empty-state"><div class="big">—</div><p>没有匹配的站点。</p></div>`
        : `<div class="card empty-state"><div class="big">—</div><p>还没有添加任何站点。<br />去 <a href="/admin/#nav">管理后台</a> 添加第一个吧。</p></div>`;
      return;
    }

    // 按分类分组（无分类的放最后）
    const groups = new Map();
    for (const l of filtered) {
      const key = (l.category || '').trim() || '其他';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(l);
    }
    const ordered = [...groups.entries()].sort((a, b) => (a[0] === '其他' ? 1 : b[0] === '其他' ? -1 : 0));

    host.innerHTML = ordered
      .map(
        ([name, items]) => `
        <section class="links-group">
          <h2>${esc(name)}</h2>
          <div class="link-grid">${items.map(card).join('')}</div>
        </section>`
      )
      .join('');
    window.Blog.reveal(host.querySelectorAll('.link-card'));
    host.querySelectorAll('[data-link-icon]').forEach((box) => {
      const id=box.dataset.linkIcon;
      const fetchIcons=async()=>{
        if(!iconCache.has(id))iconCache.set(id,fetch(`/api/link-icon/${encodeURIComponent(id)}`,{credentials:'same-origin'}).then(r=>r.ok?r.json():{}).catch(()=>({})));
        const result=await iconCache.get(id);if(!box.isConnected)return;
        const urls=[...new Set((Array.isArray(result.icons)?result.icons:[result.icon]).filter(x=>typeof x==='string'&&x.startsWith('https://')))];
        const attempt=(i)=>{
          if(!box.isConnected||i>=urls.length)return;
          const img=document.createElement('img');img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';
          img.onload=()=>box.classList.add('has-icon');
          img.onerror=()=>{img.remove();attempt(i+1)};img.src=urls[i];box.append(img);
        };
        attempt(0);
      };
      const custom=box.querySelector('img');
      if(!custom)fetchIcons();else{
        custom.addEventListener('load',()=>box.classList.add('has-icon'),{once:true});
        custom.addEventListener('error',()=>{custom.remove();fetchIcons()},{once:true});
        if(custom.complete){if(custom.naturalWidth)box.classList.add('has-icon');else{custom.remove();fetchIcons()}}
      }
    });
  }

  let timer;
  searchEl.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(render, 150);
  });

  (async () => {
    host.innerHTML.constructor;
    try {
      const data = await bootstrap();
      links = data.links || [];
      document.title = `导航 · ${data.site?.title || '我的博客'}`;
      render();
    } catch (err) {
      host.innerHTML = `<div class="card empty-state"><div class="big">—</div><p>${esc(err.message)}</p></div>`;
    }
  })();
})();
