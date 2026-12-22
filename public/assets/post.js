/* 文章详情：渲染、目录、阅读进度、代码高亮、上一篇/下一篇 */
(function () {
  const { api, esc, fmtDate, toast, fillSiteMeta } = window.Blog;
  const slug = new URLSearchParams(location.search).get('slug');
  const headerH = 62;

  const barEl = document.getElementById('reading-bar');
  const tocWrap = document.getElementById('toc-wrap');
  const tocEl = document.getElementById('toc');
  let headings = [];

  /* ---- 代码高亮主题跟随深浅色 ---- */
  function syncHljsTheme() {
    const dark = document.documentElement.dataset.theme === 'dark';
    document.getElementById('hljs-theme').href = `/assets/vendor/hljs-${dark ? 'dark' : 'light'}.css`;
    if (window.hljs) document.body.classList.toggle('hljs-on', true);
  }
  syncHljsTheme();
  new MutationObserver(syncHljsTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  function highlight() {
    if (!window.hljs) return;
    document.querySelectorAll('#post-content pre code').forEach((el) => {
      try { window.hljs.highlightElement(el); } catch {}
      const pre = el.parentElement;
      if (pre.querySelector('.copy-code')) return;
      const btn = document.createElement('button');
      btn.className = 'copy-code';
      btn.textContent = '复制';
      btn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(el.innerText);
          btn.textContent = '已复制';
          setTimeout(() => (btn.textContent = '复制'), 1500);
        } catch {
          toast('复制失败，请手动选择', 'err');
        }
      };
      pre.appendChild(btn);
    });
  }

  /* ---- 阅读进度 & 目录高亮 ---- */
  function updateProgress() {
    const doc = document.documentElement;
    const max = doc.scrollHeight - window.innerHeight;
    const pct = max > 0 ? Math.min(100, Math.max(0, (window.scrollY / max) * 100)) : 0;
    barEl.style.width = `${pct}%`;
    const label = document.getElementById('toc-pct');
    if (label) label.textContent = `${Math.round(pct)}%`;

    // 当前所在章节
    let current = headings[0];
    for (const h of headings) {
      if (h.el.getBoundingClientRect().top <= headerH + 40) current = h;
      else break;
    }
    tocEl.querySelectorAll('a').forEach((a) => a.classList.toggle('active', current && a.getAttribute('href') === `#${current.id}`));
  }

  function buildToc(toc) {
    if (!toc || !toc.length) return;
    tocWrap.hidden = false;
    tocEl.innerHTML = `
      <h4>目录</h4>
      <ul>${toc
        .map((t) => `<li class="l${t.level}"><a href="#${esc(t.id)}" data-id="${esc(t.id)}">${esc(t.text)}</a></li>`)
        .join('')}</ul>
      <div class="toc-progress">阅读进度 <span class="pct" id="toc-pct">0%</span></div>`;
    headings = toc
      .map((t) => ({ id: t.id, el: document.getElementById(t.id) }))
      .filter((h) => h.el);

    tocEl.addEventListener('click', (e) => {
      const a = e.target.closest('a');
      if (!a) return;
      e.preventDefault();
      const el = document.getElementById(a.dataset.id);
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - headerH - 18, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  }

  function renderPost(post, prev, next) {
    document.title = `${post.title} · ${document.getElementById('brand-name')?.textContent || '我的博客'}`;
    const desc = document.querySelector('meta[name="description"]');
    if (desc) desc.content = post.summary || post.title;

    document.getElementById('post-header').innerHTML = `
      ${post.draft ? '<span class="tag" style="background:#f59e0b;color:#fff;border:none">草稿（仅自己可见）</span>' : ''}
      <h1>${esc(post.title)}</h1>
      <div class="post-meta">
        <span>${fmtDate(post.createdAt)}</span><span class="sep">·</span>
        <span>${post.minutes} 分钟阅读</span><span class="sep">·</span>
        <span>${post.words} 字</span>
        ${post.views ? `<span class="sep">·</span><span>${post.views} 次浏览</span>` : ''}
      </div>
      ${post.summary ? `<p class="post-summary">${esc(post.summary)}</p>` : ''}
      <div class="post-tags" style="margin-top:14px">
        ${(post.tags || []).map((t) => `<a class="tag" href="/blog?tag=${encodeURIComponent(t)}">#${esc(t)}</a>`).join('')}
      </div>`;

    if (post.cover) {
      document.getElementById('post-cover').innerHTML = `<div class="post-cover"><img src="${esc(post.cover)}" alt="" /></div>`;
    }

    const content = document.getElementById('post-content');
    content.innerHTML = post.html || `<p class="muted">这篇文章还没有正文。</p>`;
    content.querySelectorAll('img').forEach((img) => { img.loading = 'lazy'; img.decoding = 'async'; });

    // 如果正文第一张图就是封面，去掉它（避免同一张图出现两次）
    if (post.cover) {
      const firstImg = content.querySelector('img');
      const same = firstImg && (firstImg.getAttribute('src') || '') === post.cover;
      if (same) {
        const parent = firstImg.parentElement;
        firstImg.remove();
        if (parent && parent.tagName === 'P' && !parent.textContent.trim() && !parent.querySelector('img')) parent.remove();
      }
    }

    document.getElementById('post-footer').innerHTML = `
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between">
        <a class="btn btn-sm" href="/blog">← 返回列表</a>
        <button class="btn btn-sm" id="copy-link">复制本文链接</button>
      </div>
      <div class="post-nav">
        ${prev ? `<a href="/post?slug=${encodeURIComponent(prev.slug)}"><span class="label">上一篇</span><span class="title">${esc(prev.title)}</span></a>` : '<span></span>'}
        ${next ? `<a class="next" href="/post?slug=${encodeURIComponent(next.slug)}"><span class="label">下一篇</span><span class="title">${esc(next.title)}</span></a>` : '<span></span>'}
      </div>`;

    document.getElementById('copy-link').onclick = () => window.Blog.copyText(location.href);

    buildToc(post.toc);
    highlight();
    updateProgress();
  }

  async function init() {
    fillSiteMeta();
    if (!slug) {
      document.getElementById('post-content').innerHTML = '<div class="empty-state"><div class="big">🤔</div><p>缺少参数：没有指定要看的文章。</p><a class="btn" href="/blog">去博客列表</a></div>';
      return;
    }
    try {
      const { post, prev, next } = await api(`/posts/${encodeURIComponent(slug)}`);
      renderPost(post, prev, next);
      // 浏览量：同一标签页只记一次
      const key = `viewed:${slug}`;
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1');
        api(`/posts/${encodeURIComponent(slug)}/view`, { method: 'POST' }).catch(() => {});
      }
    } catch (err) {
      document.getElementById('post-content').innerHTML = `<div class="empty-state"><div class="big">😕</div><p>${esc(err.message)}</p><a class="btn" href="/blog">返回列表</a></div>`;
      document.getElementById('post-header').innerHTML = '';
    }
  }

  window.addEventListener('scroll', updateProgress, { passive: true });
  window.addEventListener('resize', updateProgress);
  init();
})();
