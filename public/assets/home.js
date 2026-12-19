/* 首页：把站点设置与最新文章填进 hero */
(async function () {
  const { api, esc, postCard, fillSiteMeta, bootstrap } = window.Blog;

  try {
    if(getComputedStyle(document.documentElement).getPropertyValue('--home-profile-layout').trim()==='1') {
      document.getElementById('hero-title').after(document.getElementById('avatar-ring'));
    }
    const configured=Number.parseInt(getComputedStyle(document.documentElement).getPropertyValue('--home-recent-limit'),10);
    const limit=Number.isInteger(configured)?Math.min(9,Math.max(3,configured)):3;
    const [data, postData] = await Promise.all([bootstrap(), api('/posts?limit='+limit)]);
    const site = data.site || {};

    document.title = `首页 · ${site.title || '我的博客'}`;
    const desc = document.querySelector('meta[name="description"]');
    if (desc && site.tagline) desc.content = site.tagline;

    document.getElementById('hero-name').textContent = site.name || '朋友';
    document.getElementById('hero-bio').textContent = site.bio || '';
    document.getElementById('brand-name') && (document.getElementById('brand-name').textContent = site.title || '我的博客');

    // 头像
    const avatar = document.getElementById('avatar');
    if (site.avatar) {
      document.getElementById('avatar-ring').hidden = false;
      avatar.innerHTML = `<img src="${esc(site.avatar)}" alt="${esc(site.name || '')}" />`;
    }

    // 小徽章：位置 / 邮箱 / 社交
    const badges = [];
    if (site.location) badges.push(`${esc(site.location)}`);
    if (site.email) badges.push(`<a href="mailto:${esc(site.email)}">${esc(site.email)}</a>`);
    (site.socials || []).forEach((s) => {
      if (s && s.url) badges.push(`<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label || '链接')} ↗</a>`);
    });
    document.getElementById('hero-badges').innerHTML = badges.map((b) => `<span class="tag">${b}</span>`).join('');

    // 数据统计
    const stats = [
      { n: data.stats?.posts ?? 0, label: '篇文章' },
      { n: data.stats?.tags ?? 0, label: '个标签' },
      { n: (data.links || []).length, label: '个站点' },
    ];
    document.getElementById('hero-stats').innerHTML = stats
      .map((s) => `<div><strong>${s.n}</strong><span>${s.label}</span></div>`)
      .join('');

    // 标签云
    const tags = data.tags || [];
    document.getElementById('hero-tags').innerHTML = tags.length
      ? tags
          .slice(0, 8)
          .map((t) => `<a class="tag" href="/blog?tag=${encodeURIComponent(t.tag)}">#${esc(t.tag)} <span class="muted">${t.count}</span></a>`)
          .join('') + (tags.length > 8 ? '<a class="tag" href="/blog">查看全部话题 →</a>' : '')
      : '<span class="muted">还没有标签，去后台发布第一篇文章吧。</span>';

    // 最新文章
    const { posts } = postData;
    const index = document.getElementById('home-index-list');
    index.innerHTML = posts.length ? posts.map((p, i) => `<a class="index-item" href="/post?slug=${encodeURIComponent(p.slug)}"><span class="index-number">0${i + 1}</span><span class="index-title">${esc(p.title)}</span><span class="index-arrow" aria-hidden="true">↗</span></a>`).join('') : '<span class="index-loading">新文章正在准备中。</span>';
    const host = document.getElementById('recent-posts');
    const signature = JSON.stringify(posts.map(p => [p.slug, p.updatedAt]));
    const alreadyRendered = posts.length > 0 && host.dataset.snapshot === signature;
    delete host.dataset.snapshot;
    if (!alreadyRendered) host.innerHTML = posts.length
      ? posts.map(postCard).join('')
      : `<div class="card empty-state" style="grid-column:1/-1">
           
           <p>还没有文章。<br />进入 <a href="/admin/">管理后台</a> 输入内容即可发布第一篇。</p>
         </div>`;

    window.Blog.reveal(host.querySelectorAll('.post-card'));
    fillSiteMeta();
  } catch (err) {
    console.error(err);
    document.getElementById('hero-bio').textContent = '加载失败：' + err.message + '（请检查 D1 绑定和数据库初始化）';
  }
})();
