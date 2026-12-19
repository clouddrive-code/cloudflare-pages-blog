/* 公共前端脚本：主题、导航、页脚、请求封装、小工具 */
(function () {
  const NAV = [
    { href: '/', label: '首页', key: 'home' },
    { href: '/blog', label: '博客', key: 'blog' },
    { href: '/nav', label: '导航', key: 'nav' },
    { href: '/sponsor', label: '赞助', key: 'sponsor' },
    { href: '/guestbook', label: '留言', key: 'guestbook' },
  ];

  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  async function api(path, opts = {}) {
    const res = await fetch(`/api${path}`, {
      credentials: 'same-origin',
      headers: opts.body instanceof FormData ? {} : { 'content-type': 'application/json' },
      ...opts,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
    return data;
  }

  let bootstrapPromise = null;
  function bootstrap() {
    if (!bootstrapPromise) {
      bootstrapPromise = api('/bootstrap').catch((err) => {
        bootstrapPromise = null;
        throw err;
      });
    }
    return bootstrapPromise;
  }

  function fmtDate(iso, withTime = false) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    const pad = (n) => String(n).padStart(2, '0');
    const base = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return withTime ? `${base} ${pad(d.getHours())}:${pad(d.getMinutes())}` : base;
  }

  function timeAgo(iso) {
    const t = new Date(iso).getTime();
    if (!t) return '';
    const diff = (Date.now() - t) / 1000;
    if (diff < 3600) return `${Math.max(1, Math.round(diff / 60))} 分钟前`;
    if (diff < 86400) return `${Math.round(diff / 3600)} 小时前`;
    if (diff < 86400 * 30) return `${Math.round(diff / 86400)} 天前`;
    return fmtDate(iso);
  }

  /* ---------- 主题 ---------- */
  const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>';
  const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.6 6.6 0 0 0 9.8 9.8z"/></svg>';
  const MENU = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>';

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('theme', theme); } catch {}
    const btn = document.getElementById('theme-toggle');
    if (btn) btn.innerHTML = theme === 'dark' ? SUN : MOON;
  }

  function toggleTheme() {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  }

  /* ---------- 头部 / 页脚 ---------- */
  function renderHeader(active = '') {
    const host = document.getElementById('site-header');
    if (!host) return;
    const theme = document.documentElement.dataset.theme;
    host.innerHTML = `
      <a class="brand" href="/" id="brand">
        <span class="dot" aria-hidden="true">✳</span><span id="brand-name">我的博客</span>
      </a>
      <nav class="nav" id="nav">
        ${NAV.map((n) => `<a href="${n.href}" class="${n.key === active ? 'active' : ''}">${n.label}</a>`).join('')}
      </nav>
      <div class="header-actions">
        <button class="icon-btn" id="theme-toggle" aria-label="切换深色模式">${theme === 'dark' ? SUN : MOON}</button>
        <button class="icon-btn menu-btn" id="menu-toggle" aria-label="菜单" aria-expanded="false" aria-controls="nav">${MENU}</button>
      </div>`;
    document.getElementById('theme-toggle').onclick = toggleTheme;
    const nav = document.getElementById('nav');
    const menu = document.getElementById('menu-toggle');
    function setMenu(open) { nav.classList.toggle('open', open); menu.setAttribute('aria-expanded', String(open)); }
    menu.onclick = () => setMenu(!nav.classList.contains('open'));
    nav.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && nav.classList.contains('open')) { setMenu(false); menu.focus(); } });
  }

  function renderFooter(site) {
    const host = document.getElementById('site-footer');
    if (!host) return;
    const year = new Date().getFullYear();
    const footer = (site?.footer || '© {year} {name}').replace('{year}', year).replace('{name}', site?.name || '');
    const socials = (site?.socials || [])
      .filter((s) => s && s.url)
      .map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.label || s.url)}</a>`)
      .join('');
    host.innerHTML = `
      <div class="container inner">
        <div>${esc(footer)}</div>
        <div class="socials">
          ${socials}
          <a href="/rss.xml" title="RSS">RSS</a>
          <a href="/admin/" class="footer-admin">管理</a>
        </div>
      </div>`;
  }

  async function fillSiteMeta() {
    try {
      const data = await bootstrap();
      const site = data.site || {};
      if(!document.body.classList.contains('admin-body') && site.backgroundUrl){
        try {const u=new URL(site.backgroundUrl,location.origin); if((u.origin===location.origin&&/^\/media\/[0-9a-f-]{36}$/.test(u.pathname))||u.protocol==='https:') {let layer=document.querySelector('.custom-background');if(!layer){layer=document.createElement('div');layer.className='custom-background';layer.setAttribute('aria-hidden','true');document.body.prepend(layer)}layer.style.setProperty('--background-photo',`url(${JSON.stringify(u.href)})`);layer.style.setProperty('--background-opacity',String(Math.max(0,Math.min(100,Number(site.backgroundOpacity ?? 20)))/100));const blur=Math.max(0,Math.min(20,Number(site.backgroundBlur)||0));layer.style.setProperty('--background-blur',blur+'px');layer.style.setProperty('--background-inset',(-3*blur)+'px');document.body.classList.add('has-custom-background');}}catch{}
      }
      const nameEl = document.getElementById('brand-name');
      if (nameEl && site.title) nameEl.textContent = site.title;
      if (site.title) document.title = document.title.replace('{site}', site.title);
      if (site.title) document.title = document.title.replace('我的博客', site.title);
      renderFooter(site);
      return data;
    } catch (err) {
      console.warn(err);
      return { site: {}, posts: [] };
    }
  }

  /* ---------- 组件 ---------- */
  // Deterministic, lightweight typographic covers: no remote image or random layout shift.
  function postArtwork(post) {
    let hash = 0; for (const c of String(post.slug || post.title || '')) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
    const n = hash % 4;
    const forms = [
      '<circle cx="150" cy="90" r="54" fill="none" stroke="currentColor" stroke-width="1"/><circle cx="150" cy="90" r="31" fill="none" stroke="currentColor" stroke-width="1"/><circle cx="201" cy="71" r="9" fill="currentColor"/>',
      '<path d="M68 128 144 46 226 128Z" fill="none" stroke="currentColor" stroke-width="1"/><path d="M91 128 144 71 202 128" fill="none" stroke="currentColor" stroke-width="1"/><circle cx="144" cy="46" r="8" fill="currentColor"/>',
      '<path d="M61 88c34-67 66 67 99 0s63 66 98 0" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M61 108c34-67 66 67 99 0s63 66 98 0" fill="none" stroke="currentColor" stroke-width="1"/><circle cx="160" cy="88" r="8" fill="currentColor"/>',
      '<rect x="99" y="41" width="100" height="100" rx="50" fill="none" stroke="currentColor" stroke-width="1"/><rect x="99" y="41" width="100" height="100" transform="rotate(45 149 91)" fill="none" stroke="currentColor" stroke-width="1"/><circle cx="149" cy="91" r="9" fill="currentColor"/>'
    ];
    const topic = esc((post.tags && post.tags[0]) || 'NOTES');
    return `<div class="generated-cover cover-${n}" aria-hidden="true"><span class="cover-index">FIELD NOTE / ${String(n+1).padStart(2,'0')}</span><svg viewBox="0 0 300 180" focusable="false">${forms[n]}</svg><span class="cover-topic">${topic}</span><span class="cover-symbol">↗</span></div>`;
  }
  function postCard(post) {
    const art = postArtwork(post);
    const cover = post.cover
      ? `${art}<img src="${esc(post.cover)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`
      : art;
    return `
      <a class="card post-card ${post.cover ? 'has-cover' : 'no-cover'}" href="/post?slug=${encodeURIComponent(post.slug)}">
        ${post.draft ? '<span class="badge-draft">草稿</span>' : ''}
        <div class="thumb">${cover}</div>
        <div class="body">
          <div class="post-meta"><span>${fmtDate(post.createdAt)}</span><span class="sep">/</span><span>${post.minutes} 分钟阅读</span></div>
          <h3>${esc(post.title)}</h3>
          ${post.summary ? `<p class="summary">${esc(post.summary)}</p>` : ''}
          <div class="post-tags">${(post.tags || []).slice(0, 3).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
          <span class="card-more">阅读文章 <span>↗</span></span>
        </div>
      </a>`;
  }

  // 首次到访仅做轻量入场，不拦截页面跳转或延迟请求。
  if (document.documentElement.classList.contains('first-arrival')) {
    window.addEventListener('pageshow', () => setTimeout(() => document.documentElement.classList.remove('first-arrival'), 700), {once:true});
  }

  // No scroll listeners; content remains visible when JavaScript or motion is disabled.
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const observer = 'IntersectionObserver' in window && !reduced.matches ? new IntersectionObserver((entries) => {
    entries.forEach(entry => { if (entry.isIntersecting) { entry.target.classList.add('is-visible'); observer.unobserve(entry.target); } });
  }, {threshold: 0.06, rootMargin: '0px 0px -24px 0px'}) : null;
  function reveal(elements) {
    if (!observer || reduced.matches) return;
    for (const el of elements) {
      // Keep already visible content immediately available.
      if (el.getBoundingClientRect().top < window.innerHeight) continue;
      el.classList.add('will-reveal'); observer.observe(el);
    }
  }

  function toast(message, type = '') {
    let host = document.querySelector('.toast-host');
    if (!host) {
      host = document.createElement('div');
      host.className = 'toast-host';
      document.body.appendChild(host);
    }
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    host.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity .25s, transform .25s';
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      setTimeout(() => el.remove(), 260);
    }, 2200);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast('已复制到剪贴板');
  }

  /** 优先自定义；其他图标由网站 HTML 的 link rel 提取，失败显示站名字母。 */
  function linkIcon(link) {
    const initial = esc((link.name || '?').trim().charAt(0).toUpperCase());
    let custom = '';
    try { const u=new URL(link.icon); if (u.protocol==='https:') custom=u.href; } catch {}
    return `<span class="link-icon" data-no-translate data-link-icon="${esc(link.id)}"><span>${initial}</span>${custom ? `<img src="${esc(custom)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</span>`;
  }

  window.Blog = {
    NAV, esc, api, bootstrap, fmtDate, timeAgo, toast, copyText, linkIcon, postCard,
    renderHeader, renderFooter, fillSiteMeta, applyTheme, reveal,
  };

  document.addEventListener('DOMContentLoaded', () => {
    const active = document.body.dataset.page || '';
    renderHeader(active);
    // 每个页面都补齐站点标题 / 页脚（bootstrap 有缓存，不会重复请求）
    fillSiteMeta();
    reveal(document.querySelectorAll('main .section, main .page-head, main .links-group, main .coin-card'));
  });
})();
