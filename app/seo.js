// SEO: pages return useful HTML before JavaScript runs. Never expose drafts to anonymous visitors.
import { ensureSchema, getSettings } from './db.js';
import { isAuthed } from './auth.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function siteOrigin(request, site) {
  try { const u = new URL(site?.canonicalOrigin); if (u.protocol === 'https:' && !u.username && !u.password && u.pathname === '/' && !u.search && !u.hash) return u.origin; } catch {}
  return new URL(request.url).origin;
}
const meta = (property, content) => `<meta property="${esc(property)}" content="${esc(content)}">`;
function jsonLd(data) { return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026')}</script>`; }
function fmtDate(iso) {
  const d=new Date(iso); if (Number.isNaN(d.getTime())) return String(iso || '');
  const pad=n=>String(n).padStart(2,'0'); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
}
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


async function asset(env, request, file) {
  const u = new URL(request.url); u.pathname = file; u.search = '';
  return env.ASSETS.fetch(new Request(u.toString(), {method:'GET'}));
}
function response(html, base, status=200, extra={}) {
  const headers = new Headers(base.headers); headers.set('content-type','text/html; charset=utf-8'); headers.set('cache-control','no-cache'); headers.delete('content-length'); headers.delete('etag');
  for (const [k,v] of Object.entries(extra)) headers.set(k,v);
  return new Response(html,{status,headers});
}
function addHead(html, {title,desc,canonical,type='website',schema='',noindex=false}) {
  html = html.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${esc(title)}</title>`)
    .replace(/<meta\s+name="description"[^>]*>/i, () => `<meta name="description" content="${esc(desc)}" />`);
  const additions = `${canonical?`<link rel="canonical" href="${esc(canonical)}">`:''}${noindex?'<meta name="robots" content="noindex,follow">':''}${meta('og:type',type)}${meta('og:title',title)}${meta('og:description',desc)}${canonical?meta('og:url',canonical):''}<meta name="twitter:card" content="summary">${schema}`;
  return html.replace('</head>', () => `${additions}\n</head>`);
}
export async function renderSeoPage(request, env) {
  await ensureSchema(env.DB);
  const u = new URL(request.url); const site = await getSettings(env.DB,'site'); const origin = siteOrigin(request,site);
  const isPost = u.pathname === '/post' || u.pathname === '/post.html';
  const shell = await asset(env,request, isPost ? '/post.html' : u.pathname === '/blog' ? '/blog.html' : u.pathname === '/nav' ? '/nav.html' : u.pathname === '/sponsor' ? '/sponsor.html' : u.pathname === '/guestbook' ? '/guestbook.html' : u.pathname === '/' ? '/index.html' : u.pathname);
  if (!shell.ok) return shell;
  let html = await shell.text();
  if (isPost) {
    const slug = u.searchParams.get('slug');
    const row = slug && await env.DB.prepare('SELECT * FROM posts WHERE slug=?').bind(slug).first();
    const draftAllowed = row?.draft && await isAuthed(request,env);
    if (!row || (row.draft && !draftAllowed)) {
      const missing = await asset(env,request,'/404.html');
      let notFound = await missing.text();
      notFound = notFound.replace('</head>','<meta name="robots" content="noindex">\n</head>');
      return response(notFound,missing,404,{'x-robots-tag':'noindex'});
    }
    const canonical = `${origin}/post?slug=${encodeURIComponent(row.slug)}`;
    const title = `${row.title} · ${site.title || '我的博客'}`; const desc = String(row.summary || row.title).slice(0,200);
    const ld = {'@context':'https://schema.org','@type':'BlogPosting','headline':row.title,'description':desc,'mainEntityOfPage':canonical,'datePublished':row.created_at,'dateModified':row.updated_at};
    if (site.name && site.name !== '你的名字') ld.author={'@type':'Person','name':site.name};
    if (row.cover) { try { const cover = new URL(row.cover,origin); if (['https:','http:'].includes(cover.protocol)) ld.image=cover.href; } catch {} }
    html=addHead(html,{title,desc,canonical:row.draft?'':canonical,type:'article',schema:row.draft?'':jsonLd(ld),noindex:!!row.draft});
    html=html.replace(/<div class="post-header" id="post-header">[\s\S]*?<\/div>\s*<\/div>/, () => `<div class="post-header" id="post-header"><h1>${esc(row.title)}</h1><div class="post-meta"><time datetime="${esc(row.created_at)}">${esc(String(row.created_at).slice(0,10))}</time><span>·</span><span>${Number(row.minutes)||1} 分钟阅读</span></div></div>`);
    html=html.replace('<div class="prose" id="post-content"></div>', () => `<div class="prose" id="post-content">${row.content_html || ''}</div>`);
    return response(html,shell,200,row.draft?{'x-robots-tag':'noindex, nofollow','cache-control':'private, no-store'}:{});
  }
  const paths={'/':'首页','/index.html':'首页','/blog':'博客','/blog.html':'博客','/nav':'导航','/nav.html':'导航','/sponsor':'赞助','/sponsor.html':'赞助','/guestbook':'留言','/guestbook.html':'留言'};
  const display=paths[u.pathname]; if (!display) return shell;
  const path = ({'/index.html':'/','/blog.html':'/blog','/nav.html':'/nav','/sponsor.html':'/sponsor','/guestbook.html':'/guestbook'})[u.pathname] || u.pathname;
  const canonical=origin+path; const desc = (path==='/' ? site.bio || site.tagline : path==='/blog' ? site.tagline : path==='/nav' ? '网站导航与项目作品' : path==='/guestbook' ? '欢迎留下想法，留言经审核后公开。' : '支持这个个人网站') || '个人博客与技术笔记';
  const filtered=path==='/blog' && (u.searchParams.has('q') || u.searchParams.has('tag'));
  html=addHead(html,{title:`${display} · ${site.title || '我的博客'}`,desc:String(desc).replace(/\s+/g,' ').slice(0,200),canonical,noindex:filtered});
  if ((path==='/' || path==='/blog') && !filtered) {
    const {results}=await env.DB.prepare(`SELECT slug,title,summary,tags,cover,minutes,created_at,updated_at FROM posts WHERE draft=0 ORDER BY created_at DESC LIMIT ${path==='/'?3:200}`).all();
    const posts=(results||[]).map(p=>{ let tags=[];try{const t=JSON.parse(p.tags);if(Array.isArray(t))tags=t;}catch{} return {...p,tags,createdAt:p.created_at,updatedAt:p.updated_at}; });
    const links=posts.map(postCard).join('');
    const signature=esc(JSON.stringify(posts.map(p=>[p.slug,p.updatedAt])));
    if (path==='/blog') html=html.replace('<div class="post-grid" id="post-list"></div>',()=>`<div class="post-grid" id="post-list" data-snapshot="${signature}">${links}</div>`);
    else html=html.replace(/<div class="post-grid" id="recent-posts">[\s\S]*?\n        <\/div>/, () => `<div class="post-grid" id="recent-posts" data-snapshot="${signature}">${links}</div>`);
  }
  return response(html,shell);
}
