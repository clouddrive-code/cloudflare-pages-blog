/* 管理后台逻辑：登录、文章（含 ZIP 导入）、导航、设置 */
(function () {
  const { api, esc, fmtDate } = window.Blog;
  const $ = (id) => document.getElementById(id);

  const loginView = $('login-view');
  const appView = $('app-view');
  const loading = $('uploading');
  const loadingText = $('uploading-text');

  function setLoading(on, text = '正在处理…') {
    loading.hidden = !on;
    loadingText.textContent = text;
  }

  /* ---------- 主题 ---------- */
  $('theme-toggle').onclick = () => {
    window.Blog.applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  };
  window.Blog.applyTheme(document.documentElement.dataset.theme || 'light');

  /* ---------- 登录 ---------- */
  async function checkAuth() {
    try {
      const { admin } = await api('/me');
      if (admin) showApp();
      else showLogin();
    } catch (err) {
      showLogin();
      $('login-error').textContent = err.message;
    }
  }

  function showLogin() {
    loginView.hidden = false;
    appView.hidden = true;
    $('password').focus();
  }

  function showApp() {
    loginView.hidden = true;
    appView.hidden = false;
    const hash = (location.hash || '#posts').replace('#', '');
    switchTab(['posts', 'nav', 'guestbook', 'settings', 'appearance'].includes(hash) ? hash : 'posts');
  }

  $('login-form').onsubmit = async (e) => {
    e.preventDefault();
    $('login-error').textContent = '';
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    btn.textContent = '登录中…';
    try {
      await api('/login', { method: 'POST', body: JSON.stringify({ password: $('password').value }) });
      $('password').value = '';
      showApp();
    } catch (err) {
      $('login-error').textContent = err.message;
    } finally {
      btn.disabled = false;
      btn.textContent = '登录';
    }
  };

  $('logout').onclick = async () => {
    await api('/logout', { method: 'POST' }).catch(() => {});
    location.reload();
  };

  /* ---------- Tab ---------- */
  function switchTab(name) {
    document.querySelectorAll('.admin-tabs .tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    ['posts', 'nav', 'guestbook', 'settings', 'appearance'].forEach((n) => ($(`panel-${n}`).hidden = n !== name));
    history.replaceState(null, '', `#${name}`);
    if (name === 'nav') loadLinks();
    if (name === 'guestbook') loadGuestbook();
    if (name === 'settings') { loadSettings(); loadStorage(); }
    if (name === 'appearance') { loadSettings(); loadThemes(); }
  }
  $('admin-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab');
    if (btn) switchTab(btn.dataset.tab);
  });

  // 外链只保存 URL，不经过服务端抓取或存储；限制协议以避免插入脚本地址。
  function insertImageUrl(textarea) {
    const raw = window.prompt('请输入完整图片链接（https:// 或 http://）：');
    if (raw === null) return;
    try {
      const url = new URL(raw.trim());
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error();
      const safe = url.href.replace(/\(/g, '%28').replace(/\)/g, '%29');
      const pos = textarea.selectionStart ?? textarea.value.length;
      const snippet = `\n![图片](${safe})\n`;
      textarea.setRangeText(snippet, pos, textarea.selectionEnd ?? pos, 'end');
      textarea.focus();
    } catch { window.Blog.toast('请输入有效的 http 或 https 图片链接', 'err'); }
  }
  $('quick-image-url').onclick = () => insertImageUrl($('quick-text'));
  $('ed-image-url').onclick = () => insertImageUrl($('ed-markdown'));

  // 像发送消息一样发布，正文首行作为标题，自动生成独立网址。
  $('quick-image').onclick = () => $('quick-image-input').click();
  $('quick-image-input').onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    setLoading(true, '正在上传图片…');
    try {
      const form = new FormData(); form.append('file', file);
      const result = await api('/media', {method:'POST', body: form});
      $('quick-text').value += `\n\n![图片](${result.files[0].url})\n`;
    } catch (err) { window.Blog.toast(err.message, 'err'); }
    finally { setLoading(false); }
  };
  $('quick-form').onsubmit = async (e) => {
    e.preventDefault();
    const text = $('quick-text').value.trim(); if (!text) return;
    const first = text.split('\n').map(x=>x.trim()).find(x=>x && !x.startsWith('!['));
    if (!first) return window.Blog.toast('请写一行文字作为标题', 'err');
    const title = first.replace(/^#+\s*/, '').slice(0,80);
    const button = e.target.querySelector('[type=submit]'); button.disabled = true;
    try {
      const result=await api('/posts',{method:'POST',body:JSON.stringify({title, markdown:text, tags:$('quick-tags').value})});
      $('quick-text').value=''; $('quick-tags').value='';
      window.Blog.toast(result.translation==='unavailable'?'文章已发布，但未配置 AI 翻译；请检查 AI 绑定。':'发布成功，译文正在后台生成'); await loadPosts();
    } catch(err) { window.Blog.toast(err.message, 'err'); }
    finally { button.disabled=false; }
  };

  /* ================= 文章 ================= */
  let allPosts = [];
  const selectedPosts = new Set();

  async function loadPosts() {
    const host = $('post-list');
    host.innerHTML = '<div class="row-card"><div class="main"><div class="skeleton" style="height:16px;width:40%"></div></div></div>';
    try {
      const qs = new URLSearchParams({ limit: '200' });
      if ($('show-drafts').checked) qs.set('drafts', '1');
      const { posts } = await api(`/posts?${qs}`);
      allPosts = posts;
      const available = new Set(posts.map(p=>p.slug)); for (const slug of selectedPosts) if (!available.has(slug)) selectedPosts.delete(slug);
      renderPosts();
    } catch (err) {
      host.innerHTML = `<div class="row-card"><div class="main">${esc(err.message)}</div></div>`;
    }
  }

  function renderPosts() {
    const host = $('post-list');
    const q = ($('post-search').value || '').trim().toLowerCase();
    const posts = allPosts.filter((p) => !q || p.title.toLowerCase().includes(q) || (p.tags || []).join(',').toLowerCase().includes(q));
    if (!posts.length) {
      host.innerHTML = `<div class="row-card"><div class="main muted">没有匹配的文章。</div></div>`;
      syncSelection(); return;
    }
    host.innerHTML = posts
      .map(
        (p) => `
      <div class="row-card" data-slug="${esc(p.slug)}">
        <input type="checkbox" class="post-select" aria-label="选择 ${esc(p.title)}" ${selectedPosts.has(p.slug) ? 'checked' : ''}>
        ${p.cover ? `<img class="thumb-mini" src="${esc(p.cover)}" alt="" onerror="this.remove()" />` : ''}
        <div class="main">
          <div class="title">
            <a href="/post?slug=${encodeURIComponent(p.slug)}" target="_blank">${esc(p.title)}</a>
            ${p.draft ? '<span class="pill warn">草稿</span>' : ''}
          </div>
          <div class="meta">
            <span>${fmtDate(p.createdAt, true)}</span>
            <span>${p.minutes} 分钟 · ${p.words} 字</span>
            <span>${p.views || 0} 浏览</span>
            ${(p.tags || []).map((t) => `<span class="pill">#${esc(t)}</span>`).join('')}
          </div>
        </div>
        <div class="acts">
          <button class="btn btn-sm" data-act="edit">编辑</button>
          <a class="btn btn-sm btn-ghost" href="/post?slug=${encodeURIComponent(p.slug)}" target="_blank">查看</a>
          <button class="btn btn-sm btn-danger" data-act="del">删除</button>
        </div>
      </div>`
      )
      .join('');
    syncSelection();
  }

  $('post-list').addEventListener('click', async (e) => {
    const row = e.target.closest('[data-slug]');
    if (!row) return;
    const slug = row.dataset.slug;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'edit') {
      const { post } = await api(`/posts/${encodeURIComponent(slug)}`);
      openEditor(post);
    } else if (act === 'del') {
      if (!confirm(`确定删除《${slug}》？此操作不可恢复。`)) return;
      await api(`/posts/${encodeURIComponent(slug)}`, { method: 'DELETE' });
      window.Blog.toast('已删除');
      loadPosts();
    }
  });

  function syncSelection() {
    const checks = [...document.querySelectorAll('#post-list .post-select')];
    $('post-select-all').disabled = checks.length === 0;
    $('post-select-all').checked = checks.length > 0 && checks.every(x => x.checked);
    $('post-select-all').indeterminate = checks.some(x=>x.checked) && !checks.every(x=>x.checked);
    $('post-bulk-delete').disabled = selectedPosts.size === 0;
    $('post-bulk-delete').textContent = `删除已选（${selectedPosts.size}）`;
  }
  $('post-list').addEventListener('change', (e) => {
    if (!e.target.matches('.post-select')) return;
    const slug=e.target.closest('[data-slug]').dataset.slug;
    e.target.checked ? selectedPosts.add(slug) : selectedPosts.delete(slug); syncSelection();
  });
  $('post-select-all').onchange = (e) => {
    document.querySelectorAll('#post-list .post-select').forEach(x=>{x.checked=e.target.checked; const slug=x.closest('[data-slug]').dataset.slug; x.checked ? selectedPosts.add(slug) : selectedPosts.delete(slug);}); syncSelection();
  };
  $('post-bulk-delete').onclick = async () => {
    const slugs=[...selectedPosts]; if (!slugs.length) return;
    if (slugs.length > 100) return window.Blog.toast('一次最多删除 100 篇', 'err');
    if (!confirm(`确定永久删除选中的 ${slugs.length} 篇文章？无法撤销，请先备份。`)) return;
    const btn=$('post-bulk-delete');btn.disabled=true;
    try {const result=await api('/posts-bulk-delete',{method:'POST',body:JSON.stringify({slugs})}); selectedPosts.clear();window.Blog.toast(`已删除 ${result.deleted} 篇`);await loadPosts();syncSelection();}
    catch(err){window.Blog.toast(err.message,'err');syncSelection();}
  };
  async function loadGuestbook() {
    const host=$('guest-admin-list');host.textContent='正在加载…';
    try {const {messages}=await api('/guestbook-admin'); host.innerHTML=messages.length ? messages.map(m=>`<div class="row-card" data-message-id="${esc(m.id)}"><div class="main"><div class="title">${esc(m.name)} <span class="pill ${m.approved?'':'warn'}">${m.approved?'已公开':'待审核'}</span></div><p class="guest-body">${esc(m.body)}</p><div class="meta">${fmtDate(m.created_ms,true)}</div></div><div class="acts">${m.approved?'':'<button class="btn btn-sm" data-guest-action="approve">通过</button>'}<button class="btn btn-sm btn-danger" data-guest-action="delete">删除</button></div></div>`).join(''):'<p class="muted">还没有留言。</p>';}
    catch(err){host.textContent=err.message;}
  }
  $('guest-refresh').onclick=loadGuestbook;
  $('guest-admin-list').onclick=async e=>{const btn=e.target.closest('[data-guest-action]');if(!btn)return;const id=btn.closest('[data-message-id]').dataset.messageId;const del=btn.dataset.guestAction==='delete';if(del&&!confirm('删除这条留言？'))return;btn.disabled=true;try{await api(`/guestbook-admin/${encodeURIComponent(id)}`,{method:del?'DELETE':'POST'});await loadGuestbook();}catch(err){window.Blog.toast(err.message,'err');btn.disabled=false;}};

  $('post-search').addEventListener('input', renderPosts);
  $('show-drafts').addEventListener('change', loadPosts);

  /* ---------- ZIP 导入 ---------- */
  $('btn-pick-zip').onclick = () => $('zip-input').click();
  $('zip-input').onchange = (e) => {
    if (e.target.files.length) uploadImport([...e.target.files]);
    e.target.value = '';
  };
  const dz = $('dropzone');
  dz.onclick = () => $('zip-input').click();
  ['dragenter', 'dragover'].forEach((ev) =>
    dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drag'); })
  );
  ['dragleave', 'drop'].forEach((ev) =>
    dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drag'); })
  );
  dz.addEventListener('drop', (e) => {
    const file = e.dataTransfer.files[0];
    if (file) uploadImport([file]);
  });

  async function uploadImport(files) {
    const ok = files.every((f) => /\.(zip|xml|md|markdown)$/i.test(f.name));
    if (!ok) return window.Blog.toast('请上传 .zip、WordPress .xml 或 .md 文件', 'err');
    setLoading(true, `正在导入 ${files.length} 个文件…`);
    try {
      const fd = new FormData();
      files.forEach((f) => fd.append('file', f));
      const res = await api('/import', { method: 'POST', body: fd });
      const titles = res.imported.map((p) => p.title).join('、');
      window.Blog.toast(`导入成功：${res.imported.length} 篇（${titles}）${res.skipped?.length ? `，跳过 ${res.skipped.length} 篇` : ''}${res.images ? `，${res.images} 张图片` : ''}`);
      await loadPosts();
    } catch (err) {
      window.Blog.toast(`导入失败：${err.message}`, 'err');
    } finally {
      setLoading(false);
    }
  }

  /* ---------- 编辑器 ---------- */
  let editing = null;

  function openEditor(post = null) {
    editing = post;
    $('drawer-title').textContent = post ? '编辑文章' : '新建文章';
    $('ed-title').value = post?.title || '';
    $('ed-slug').value = post?.slug || '';
    $('ed-slug').disabled = Boolean(post);
    $('ed-tags').value = (post?.tags || []).join(', ');
    $('ed-summary').value = post?.summary || '';
    $('ed-cover').value = post?.cover || '';
    $('ed-markdown').value = post?.markdown || '# 新文章\n\n';
    $('ed-draft').checked = Boolean(post?.draft);
    $('ed-delete').hidden = !post;
    $('ed-preview').hidden = true;
    $('ed-markdown').hidden = false;
    $('ed-preview-toggle').textContent = '预览';
    $('drawer').hidden = false;
    $('drawer-mask').hidden = false;
    setTimeout(() => $('ed-title').focus(), 60);
  }

  function closeEditor() {
    $('drawer').hidden = true;
    $('drawer-mask').hidden = true;
    editing = null;
  }

  $('btn-new').onclick = () => openEditor(null);
  $('drawer-close').onclick = closeEditor;
  $('ed-cancel').onclick = closeEditor;
  $('drawer-mask').onclick = closeEditor;
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('drawer').hidden) closeEditor();
  });

  $('ed-preview-toggle').onclick = () => {
    const prev = $('ed-preview');
    if (prev.hidden) {
      prev.innerHTML = window.marked ? window.marked.parse($('ed-markdown').value) : '<p>预览需要 marked</p>';
      prev.hidden = false;
      $('ed-markdown').hidden = true;
      $('ed-preview-toggle').textContent = '写';
    } else {
      prev.hidden = true;
      $('ed-markdown').hidden = false;
      $('ed-preview-toggle').textContent = '预览';
    }
  };

  $('ed-upload').onclick = () => $('ed-image-input').click();
  $('ed-image-input').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setLoading(true, '正在上传图片…');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', $('ed-slug').value || 'uploads');
      const { files } = await api('/media', { method: 'POST', body: fd });
      const url = files[0].url;
      const ta = $('ed-markdown');
      const snippet = `\n![${file.name.replace(/\.[^.]+$/, '')}](${url})\n`;
      const pos = ta.selectionStart ?? ta.value.length;
      ta.value = ta.value.slice(0, pos) + snippet + ta.value.slice(pos);
      ta.focus();
      ta.selectionStart = ta.selectionEnd = pos + snippet.length;
      window.Blog.toast('图片已插入');
    } catch (err) {
      window.Blog.toast(err.message, 'err');
    } finally {
      setLoading(false);
    }
  };

  $('ed-save').onclick = async () => {
    const payload = {
      title: $('ed-title').value.trim(),
      slug: $('ed-slug').value.trim(),
      tags: $('ed-tags').value,
      summary: $('ed-summary').value.trim(),
      cover: $('ed-cover').value.trim(),
      markdown: $('ed-markdown').value,
      draft: $('ed-draft').checked,
      autoSummary: $('ed-auto-summary').checked,
    };
    if (!payload.title) return window.Blog.toast('标题不能为空', 'err');
    try {
      const result=editing ? await api(`/posts/${encodeURIComponent(editing.slug)}`, { method: 'PUT', body: JSON.stringify(payload) }) : await api('/posts', { method: 'POST', body: JSON.stringify(payload) });
      window.Blog.toast(result.translation==='unavailable'?'文章已发布，但未配置 AI 翻译；请检查 AI 绑定。':result.translation==='pending'?'已保存，译文正在后台生成':'已保存');
      closeEditor();
      loadPosts();
    } catch (err) {
      window.Blog.toast(err.message, 'err');
    }
  };

  $('ed-ai-summary').onclick = async () => {
    const markdown = $('ed-markdown').value;
    if (!markdown.trim()) return window.Blog.toast('先写点正文再生成摘要', 'err');
    const btn = $('ed-ai-summary'); btn.disabled = true; btn.textContent = '生成中…';
    try {
      const res = await api('/ai-summary', { method: 'POST', body: JSON.stringify({ title: $('ed-title').value.trim(), markdown }) });
      $('ed-summary').value = res.summary || '';
      window.Blog.toast(res.source === 'ai' ? 'AI 摘要已生成' : '未配置 AI 绑定，已用正文截取生成摘要');
    } catch (err) { window.Blog.toast(err.message, 'err'); }
    finally { btn.disabled = false; btn.textContent = '✨ AI 生成摘要'; }
  };

  $('ed-delete').onclick = async () => {
    if (!editing || !confirm('确定删除这篇文章？')) return;
    await api(`/posts/${encodeURIComponent(editing.slug)}`, { method: 'DELETE' });
    window.Blog.toast('已删除');
    closeEditor();
    loadPosts();
  };

  $('export-backup').onclick=()=>{window.location.href='/api/export?format=backup'};
  $('export-markdown').onclick=()=>{window.location.href='/api/export?format=markdown'};
  $('restore-pick').onclick=()=>$('restore-file').click();
  $('restore-file').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;if(!confirm('恢复将跳过同 slug 文章，添加备份中的图片和译文。请确认已备份当前数据库，仅使用可信备份。继续？'))return;setLoading(true,'正在恢复备份…');try{const fd=new FormData();fd.append('file',file);const r=await api('/restore',{method:'POST',body:fd});window.Blog.toast(`恢复 ${r.inserted} 篇，跳过 ${r.skipped} 篇`);loadPosts();}catch(err){window.Blog.toast(err.message,'err')}finally{setLoading(false)}};

  /* ================= 导航 ================= */
  let links = [];

  async function loadLinks() {
    const host = $('link-list');
    try {
      const data = await api('/links');
      links = data.links;
      const cats = [...new Set(links.map((l) => l.category).filter(Boolean))];
      $('cat-list').innerHTML = cats.map((c) => `<option value="${esc(c)}"></option>`).join('');
      host.innerHTML = links.length
        ? links
            .map(
              (l) => `
          <div class="row-card" data-id="${l.id}">
            <div class="main">
              <div class="title">${esc(l.name)} ${l.category ? `<span class="pill">${esc(l.category)}</span>` : ''}</div>
              <div class="meta"><span>${esc(l.url)}</span>${l.description ? `<span>${esc(l.description)}</span>` : ''}<span>排序 ${l.sort}</span></div>
            </div>
            <div class="acts">
              <button class="btn btn-sm" data-act="edit">编辑</button>
              <a class="btn btn-sm btn-ghost" href="${esc(l.url)}" target="_blank" rel="noopener">打开</a>
              <button class="btn btn-sm btn-danger" data-act="del">删除</button>
            </div>
          </div>`
            )
            .join('')
        : '<div class="row-card"><div class="main muted">还没有站点，用上面的表单添加第一个。</div></div>';
    } catch (err) {
      host.innerHTML = `<div class="row-card"><div class="main">${esc(err.message)}</div></div>`;
    }
  }

  $('links-bulk-save').onclick = async () => {
    const lines=$('links-bulk').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    if(!lines.length || lines.length>100) return window.Blog.toast('每次请提交 1 至 100 个站点','err');
    const list=lines.map(line=>{const p=line.split('|').map(x=>x.trim());return p.length===1?{name:'',url:p[0],category:'',description:''}:{name:p[0],url:p[1]||'',category:p[2]||'',description:p.slice(3).join(' | ')};});
    const btn=$('links-bulk-save');btn.disabled=true;
    try { const result=await api('/links-bulk',{method:'POST',body:JSON.stringify({links:list})});$('links-bulk').value='';window.Blog.toast(`添加 ${result.added} 个，跳过已有 ${result.skipped} 个`);await loadLinks(); }
    catch(err){window.Blog.toast(err.message,'err');} finally {btn.disabled=false;}
  };

  function resetLinkForm() {
    $('link-id').value = '';
    ['link-name', 'link-url', 'link-desc', 'link-icon', 'link-category'].forEach((id) => ($(id).value = ''));
    $('link-sort').value = '0';
    $('link-form-title').textContent = '添加站点';
  }

  $('link-reset').onclick = resetLinkForm;

  $('link-save').onclick = async () => {
    const payload = {
      name: $('link-name').value.trim(),
      url: $('link-url').value.trim(),
      description: $('link-desc').value.trim(),
      icon: $('link-icon').value.trim(),
      category: $('link-category').value.trim(),
      sort: Number($('link-sort').value) || 0,
    };
    if (!payload.name || !payload.url) return window.Blog.toast('名称和网址必填', 'err');
    if (!/^https?:\/\//i.test(payload.url)) return window.Blog.toast('网址要以 http:// 或 https:// 开头', 'err');
    try {
      const id = $('link-id').value;
      if (id) await api(`/links/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      else await api('/links', { method: 'POST', body: JSON.stringify(payload) });
      window.Blog.toast('已保存');
      resetLinkForm();
      loadLinks();
    } catch (err) {
      window.Blog.toast(err.message, 'err');
    }
  };

  $('link-list').addEventListener('click', async (e) => {
    const row = e.target.closest('[data-id]');
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!row || !act) return;
    const link = links.find((l) => String(l.id) === row.dataset.id);
    if (act === 'edit') {
      $('link-id').value = link.id;
      $('link-name').value = link.name;
      $('link-url').value = link.url;
      $('link-desc').value = link.description || '';
      $('link-icon').value = link.icon || '';
      $('link-category').value = link.category || '';
      $('link-sort').value = link.sort ?? 0;
      $('link-form-title').textContent = `编辑：${link.name}`;
      $('link-name').focus();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (act === 'del') {
      if (!confirm(`删除站点「${link.name}」？`)) return;
      await api(`/links/${link.id}`, { method: 'DELETE' });
      window.Blog.toast('已删除');
      loadLinks();
    }
  });

  /* ================= 设置 ================= */
  async function loadStorage(){try{const d=await api('/storage');$('storage-provider').value=d.provider;$('storage-availability').textContent=`D1: ✓  ·  R2: ${d.available.r2?'✓':'未配置'}  ·  GitHub: ${d.available.github?'✓':'未配置'}`;}catch(err){window.Blog.toast(err.message,'err')}}
  $('storage-save').onclick=async()=>{try{await api('/storage',{method:'PUT',body:JSON.stringify({provider:$('storage-provider').value})});window.Blog.toast('存储方式已保存');await loadStorage()}catch(err){window.Blog.toast(err.message,'err')}};

  async function loadThemes(){
    try{const d=await api('/themes');const items=[{id:'',name:'默认主题'},...d.themes];$('theme-list').innerHTML=items.map(t=>`<div class="row-card" data-theme-id="${esc(t.id)}"><div class="main"><div class="title">${esc(t.name)} ${t.id===d.active?'（使用中）':''}</div></div><div class="acts"><button class="btn btn-sm" data-theme-act="use" ${t.id===d.active?'disabled':''}>启用</button>${t.id?'<button class="btn btn-sm btn-danger" data-theme-act="delete">删除</button>':''}</div></div>`).join('');}catch(err){window.Blog.toast(err.message,'err')}
  }
  const bundledThemes=[['01-cartoon','动漫卡通 / Playful Cartoon · 2'],['02-minimal','简约设计 / Design Minimal · 2'],['03-paper','纸张简约 / Paper Minimal · 2'],['04-geek','黑白极客 / Monochrome Geek · 2'],['05-cyber','赛博霓虹 / Cyber Neon · 2'],['06-terminal','开发者终端 / Developer Terminal · 2'],['07-editorial','开发杂志编辑 / Developer Editorial · 2'],['08-warm','温暖纸页 / Warm Pages · 2'],['09-contrast','高对比黑白 / High Contrast · 2'],['10-quiet-journal','留白手记 / Quiet Journal']];
  $('theme-catalog').innerHTML=bundledThemes.map(([id,name])=>`<div class="theme-option"><span>${esc(name)}</span><button class="btn btn-sm" data-bundled-theme="${id}">安装并启用</button></div>`).join('');
  async function installTheme(file,activate=false){const fd=new FormData();fd.append('file',file);const t=await api('/themes',{method:'POST',body:fd});if(activate)await api('/themes/activate',{method:'POST',body:JSON.stringify({id:t.id})});await loadThemes();window.Blog.toast(activate?'主题已启用':'主题已安装，请选择启用');}
  $('theme-catalog').onclick=async e=>{const button=e.target.closest('[data-bundled-theme]');if(!button)return;const id=button.dataset.bundledTheme;if(!bundledThemes.some(x=>x[0]===id))return;button.disabled=true;try{const existing=await api('/themes');const name=bundledThemes.find(x=>x[0]===id)[1];const installed=existing.themes.find(x=>x.name===name);if(installed){await api('/themes/activate',{method:'POST',body:JSON.stringify({id:installed.id})});await loadThemes();window.Blog.toast('主题已启用');}else{const r=await fetch('/assets/themes/'+id+'.zip');if(!r.ok)throw Error('主题文件加载失败');await installTheme(new File([await r.blob()],id+'.zip',{type:'application/zip'}),true);}}catch(err){window.Blog.toast(err.message,'err')}finally{button.disabled=false}};
  $('theme-upload').onclick=()=>$('theme-file').click();
  $('theme-file').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{await installTheme(f)}catch(err){window.Blog.toast(err.message,'err')}};
  $('theme-list').onclick=async e=>{const act=e.target.closest('[data-theme-act]'),row=e.target.closest('[data-theme-id]');if(!act||!row)return;const id=row.dataset.themeId;try{if(act.dataset.themeAct==='use')await api('/themes/activate',{method:'POST',body:JSON.stringify({id})});else{if(!confirm('删除这个主题？文章不会被删除。'))return;await api('/themes/'+id,{method:'DELETE'});}await loadThemes();window.Blog.toast('已保存');}catch(err){window.Blog.toast(err.message,'err')}};

  async function loadSettings() {
    try {
      const [{ value: site }, { value: sponsor }] = await Promise.all([api('/settings/site'), api('/settings/sponsor')]);
      $('background-url').value = site.backgroundUrl || '';
      $('background-opacity').value = site.backgroundOpacity ?? 20;
      $('background-blur').value = Math.max(0,Math.min(20,Number(site.backgroundBlur)||0));
      $('background-blur-value').textContent = $('background-blur').value+' px';
      $('site-title').value = site.title || '';
      $('site-name').value = site.name || '';
      $('site-tagline').value = site.tagline || '';
      $('site-bio').value = site.bio || '';
      $('site-avatar').value = site.avatar || '';
      $('site-canonical').value = site.canonicalOrigin || '';
      $('site-location').value = site.location || '';
      $('site-email').value = site.email || '';
      $('site-footer').value = site.footer || '';
      $('socials-rows').innerHTML = '';
      (site.socials || []).forEach((s) => addSocialRow(s));

      $('coin-rows').innerHTML = '';
      (sponsor.methods || []).forEach((m) => addCoinRow(m));
    } catch (err) {
      window.Blog.toast(err.message, 'err');
    }
  }

  function addSocialRow(s = {}) {
    const div = document.createElement('div');
    div.className = 'row-item social';
    div.innerHTML = `
      <label>名称<input class="input" data-k="label" value="${esc(s.label || '')}" placeholder="GitHub" /></label>
      <label>链接<input class="input" data-k="url" value="${esc(s.url || '')}" placeholder="https://github.com/you" /></label>
      <button class="btn btn-sm btn-danger" data-remove>删除</button>`;
    div.querySelector('[data-remove]').onclick = () => div.remove();
    $('socials-rows').appendChild(div);
  }

  function addCoinRow(m = {}) {
    const div = document.createElement('div');
    div.className = 'row-item coin';
    div.originalMethod = {...m}; // Preserve legacy metadata even though only chain and address are editable.
    div.innerHTML = `
      <label>链 / 网络<input class="input" data-k="chain" value="${esc(m.chain || m.name || '')}" placeholder="Bitcoin / BTC, Ethereum / ERC-20" /></label>
      <label>收款地址<input class="input" data-k="address" value="${esc(m.address || '')}" placeholder="0x… / bc1…" /></label>
      <button class="btn btn-sm btn-danger" data-remove>删除</button>`;
    div.querySelector('[data-remove]').onclick = () => div.remove();
    $('coin-rows').appendChild(div);
  }

  $('add-social').onclick = () => addSocialRow();
  $('add-coin').onclick = () => addCoinRow();

  $('upload-avatar').onclick = () => $('avatar-input').click();
  $('avatar-input').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setLoading(true, '正在上传头像…');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', 'avatar');
      const { files } = await api('/media', { method: 'POST', body: fd });
      $('site-avatar').value = files[0].url;
      window.Blog.toast('头像已上传，记得保存');
    } catch (err) {
      window.Blog.toast(err.message, 'err');
    } finally {
      setLoading(false);
    }
  };

  function collectRows(hostId, keys) {
    return [...$(hostId).children].map((row) => {
      const obj = {};
      keys.forEach((k) => {
        const el = row.querySelector(`[data-k="${k}"]`);
        obj[k] = el ? el.value.trim() : '';
      });
      return obj;
    }).filter((o) => Object.values(o).some(Boolean));
  }

  $('background-blur').oninput=()=>{$('background-blur-value').textContent=$('background-blur').value+' px'};
  $('background-upload').onclick=()=>$('background-file').click();
  $('background-file').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;try{const fd=new FormData();fd.append('file',file);const {files}=await api('/media',{method:'POST',body:fd});$('background-url').value=files[0].url;window.Blog.toast('图片已上传，记得保存');}catch(err){window.Blog.toast(err.message,'err');}};
  $('background-save').onclick=async()=>{const value=$('background-url').value.trim(),n=Number($('background-opacity').value),blur=Number($('background-blur').value);if(value&&!/^\/media\/[0-9a-f-]{36}$/.test(value)){try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)throw Error()}catch{return window.Blog.toast('请使用 HTTPS 或本站上传的图片','err')}}if(!Number.isFinite(n)||n<0||n>100)return window.Blog.toast('透明度必须在 0 至 100 之间','err');if(!Number.isFinite(blur)||blur<0||blur>20)return window.Blog.toast('模糊度必须在 0 至 20 之间','err');try{await api('/settings/site',{method:'PUT',body:JSON.stringify({backgroundUrl:value,backgroundOpacity:n,backgroundBlur:blur})});window.Blog.toast('背景已保存');}catch(err){window.Blog.toast(err.message,'err')}};

  $('save-site').onclick = async () => {
    const payload = {
      title: $('site-title').value.trim(),
      name: $('site-name').value.trim(),
      tagline: $('site-tagline').value.trim(),
      bio: $('site-bio').value.trim(),
      avatar: $('site-avatar').value.trim(),
      canonicalOrigin: $('site-canonical').value.trim(),
      location: $('site-location').value.trim(),
      email: $('site-email').value.trim(),
      footer: $('site-footer').value.trim(),
      socials: collectRows('socials-rows', ['label', 'url']).filter((s) => s.url),
    };
    if (payload.canonicalOrigin) {
      try { const u = new URL(payload.canonicalOrigin); if (u.protocol !== 'https:' || u.username || u.password || u.pathname !== '/' || u.search || u.hash) throw new Error(); payload.canonicalOrigin = u.origin; }
      catch { return window.Blog.toast('规范域名须为 HTTPS 网站根域名，例如 https://example.com', 'err'); }
    }
    try {
      await api('/settings/site', { method: 'PUT', body: JSON.stringify(payload) });
      window.Blog.toast('站点设置已保存');
    } catch (err) {
      window.Blog.toast(err.message, 'err');
    }
  };

  $('save-sponsor').onclick = async () => {
    const rows = [...$('coin-rows').children];
    const methods = rows.map(row => ({...row.originalMethod, chain: row.querySelector('[data-k="chain"]').value.trim(), address: row.querySelector('[data-k="address"]').value.trim()}));
    if (methods.some(m => !m.chain || !m.address)) return window.Blog.toast('请填写链和地址','err');
    try {
      // Partial PUT preserves earlier intro, thanks, and any legacy data.
      await api('/settings/sponsor', { method: 'PUT', body: JSON.stringify({methods}) });
      window.Blog.toast('赞助设置已保存');
    } catch (err) { window.Blog.toast(err.message, 'err'); }
  };

  /* ---------- 启动 ---------- */
  checkAuth();
  loadPosts();
})();
