/* 博客列表：标签筛选 + 搜索 */
(function () {
  const { api, esc, postCard, bootstrap } = window.Blog;

  const params = new URLSearchParams(location.search);
  let activeTag = params.get('tag') || '';
  let query = params.get('q') || '';
  let showAllTags = false;

  const listEl = document.getElementById('post-list');
  const countEl = document.getElementById('result-count');
  const tagEl = document.getElementById('tag-cloud');
  const searchEl = document.getElementById('search');
  searchEl.value = query;

  let requestId = 0;

  async function load() {
    const currentRequest = ++requestId;
    listEl.setAttribute('aria-busy', 'true');
    const qs = new URLSearchParams({ limit: '200' });
    if (activeTag) qs.set('tag', activeTag);
    if (query) qs.set('q', query);
    try {
      const { posts } = await api(`/posts?${qs}`);
      if (currentRequest !== requestId) return;
      listEl.removeAttribute('aria-busy');
      const signature = JSON.stringify(posts.map(p => [p.slug, p.updatedAt]));
      const alreadyRendered = posts.length > 0 && listEl.dataset.snapshot === signature;
      delete listEl.dataset.snapshot;
      if (!alreadyRendered) {
        if (posts.length) {
          const groups = new Map();
          posts.forEach((post) => {
            const year = new Date(post.createdAt).getFullYear();
            if (!groups.has(year)) groups.set(year, []);
            groups.get(year).push(post);
          });
          listEl.innerHTML = Array.from(groups.entries()).map(([year, items]) =>
            `<section class="year-group"><h2>${year}年</h2>${items.map(postCard).join('')}</section>`
          ).join('');
          listEl.dataset.snapshot = signature;
        } else {
          listEl.innerHTML = `<div class="card empty-state" style="grid-column:1/-1">
             <div class="big">—</div>
             <p>没有找到匹配的文章${activeTag ? `（标签：${esc(activeTag)}）` : ''}。</p>
             <button class="btn btn-sm" id="reset-filter">清除筛选</button>
           </div>`;
        }
      }
      window.Blog.reveal(listEl.querySelectorAll('.post-card'));
      countEl.textContent = posts.length ? `共 ${posts.length} 篇` : '';
      const reset = document.getElementById('reset-filter');
      if (reset)
        reset.onclick = () => {
          activeTag = '';
          query = '';
          searchEl.value = '';
          history.replaceState(null, '', '/blog');
          renderTags();
          load();
        };
    } catch (err) {
      if (currentRequest !== requestId) return;
      listEl.removeAttribute('aria-busy');
      listEl.innerHTML = `<div class="card empty-state" style="grid-column:1/-1"><div class="big">—</div><p>${esc(err.message)}</p></div>`;
    }
  }

  async function renderTags() {
    try {
      const data = await bootstrap();
      const tags = data.tags || [];
      const limit = matchMedia('(max-width: 720px)').matches ? 5 : 8;
      const visible = showAllTags ? tags : tags.filter((t, i) => i < limit || t.tag === activeTag);
      tagEl.innerHTML = [
        `<button class="tag ${activeTag ? '' : 'active'}" data-tag="">全部</button>`,
        ...visible.map((t) => `<button class="tag ${activeTag === t.tag ? 'active' : ''}" data-tag="${esc(t.tag)}">#${esc(t.tag)} <span>${t.count}</span></button>`),
        ...(tags.length > limit ? [`<button class="tag tag-toggle" data-toggle-tags aria-expanded="${showAllTags}">${showAllTags ? '收起 −' : `更多标签 +${tags.length - visible.length}`}</button>`] : []),
      ].join('');
      if (data.site?.tagline) document.getElementById('blog-sub').textContent = data.site.tagline;
      document.title = `博客 · ${data.site?.title || '我的博客'}`;
    } catch (err) {
      tagEl.innerHTML = '';
    }
  }

  tagEl.addEventListener('click', (e) => {
    if (e.target.closest('[data-toggle-tags]')) { showAllTags = !showAllTags; renderTags(); return; }
    const btn = e.target.closest('[data-tag]');
    if (!btn) return;
    activeTag = btn.dataset.tag;
    const qs = new URLSearchParams();
    if (activeTag) qs.set('tag', activeTag);
    if (query) qs.set('q', query);
    history.replaceState(null, '', `/blog${qs.toString() ? `?${qs}` : ''}`);
    renderTags();
    load();
  });

  let timer;
  searchEl.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      query = searchEl.value.trim();
      load();
    }, 260);
  });

  const compact = matchMedia('(max-width: 720px)');
  if (compact.addEventListener) compact.addEventListener('change', renderTags);
  renderTags();
  load();
})();
