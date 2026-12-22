// /api/* 路由入口（Cloudflare Pages Functions）
import { ensureSchema, getSettings, putSettings, rowToPost, safeJson, DEFAULT_SETTINGS } from './db.js';
import { isAuthed, createSession, sessionCookie, safeEqual } from './auth.js';
import { importZip, importWxr, importMarkdownFiles } from './importer.js';
import { generateSummary } from './summary.js';
import { renderMarkdown, guessCover } from './markdown.js';
import { slugify } from './zip.js';
import { storeImage, storageAvailable } from './media.js';
import { translatePublicPage, warmPublishedPost } from './translation.js';
import { exportData, restoreData } from './backup.js';
import { installTheme } from './themes.js';
import {safeWebsite, faviconCandidates} from './favicon.js';

const json = (data, init = {}) =>
  new Response(JSON.stringify(data), {
    ...init,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(init.headers || {}) },
  });

const fail = (message, status = 400) => json({ error: message }, { status });

export async function handleApi({ request, env, waitUntil }) {
  const warm=(slugs)=>{if(!env.AI||!waitUntil)return;waitUntil((async()=>{for(const slug of slugs)await warmPublishedPost(env,slug)})().catch(e=>console.error('translation warmup failed',e)))};
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/, '').replace(/\/+$/, '');
  const seg = path ? path.split('/') : [];
  const method = request.method.toUpperCase();

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && request.headers.get('origin') !== url.origin) return fail('请求来源不正确', 403);
  if (method === 'OPTIONS') return new Response(null, { status: 204 });
  if (!env.DB) return fail('没有绑定 D1 数据库（变量名 DB），请检查 Cloudflare Pages 控制台绑定', 500);

  await ensureSchema(env.DB);

  try {
    if (seg[0] === 'theme.css' && method === 'GET') {
      const setting=await getSettings(env.DB,'appearance');
      const theme=setting?.themeId ? await env.DB.prepare('SELECT css FROM themes WHERE id=?').bind(setting.themeId).first():null;
      return new Response(theme?.css||'',{headers:{'content-type':'text/css; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
    }
    if (seg[0] === 'translation' && seg.length === 1 && method === 'GET') {
      const result = await translatePublicPage(env, url.searchParams);
      return json(result);
    }

    // 留言板：必须配置 Turnstile，写入使用 D1 单条语句与触发器原子限流。
    if (seg[0] === 'guestbook' && seg.length === 1 && method === 'GET') {
      const {results} = await env.DB.prepare('SELECT id,name,body,created_ms FROM guest_messages WHERE approved=1 ORDER BY created_ms DESC LIMIT 50').all();
      return json({ messages: results || [], siteKey: env.TURNSTILE_SITE_KEY || '' });
    }
    if (seg[0] === 'guestbook' && seg.length === 1 && method === 'POST') {
      if (!env.TURNSTILE_SITE_KEY || !env.TURNSTILE_SECRET_KEY || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return fail('留言功能尚未配置，请联系站长。', 503);
      const ip = request.headers.get('CF-Connecting-IP');
      if (!ip) return fail('目前正忙，请稍后再发。', 429);
      if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return fail('请求格式不正确', 415);
      let body; try { body = JSON.parse(await readLimited(request, 4096)); } catch { return fail('请求内容过大或格式不正确', 400); }
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const text = typeof body.body === 'string' ? body.body.trim() : '';
      const token = typeof body.token === 'string' ? body.token : '';
      if (body.website || !name || Array.from(name).length > 30 || !text || Array.from(text).length > 500 || !token || token.length > 2048) return fail('请填写昵称、留言并完成验证。');
      const form = new URLSearchParams({secret:env.TURNSTILE_SECRET_KEY,response:token,remoteip:ip});
      let verified;
      try {
        const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {method:'POST',body:form,signal:AbortSignal.timeout(5000)});
        verified = await r.json();
      } catch { return fail('验证暂时不可用，请稍后再试。', 503); }
      if (!verified.success || verified.hostname !== url.hostname) return fail('验证未通过，请重新验证。', 403);
      const key = await crypto.subtle.importKey('raw',new TextEncoder().encode(env.SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
      const hash = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('guestbook:'+ip)))).map(x=>x.toString(16).padStart(2,'0')).join('');
      try { await env.DB.prepare('INSERT INTO guest_messages(id,name,body,created_ms,ip_hash) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(),name,text,Date.now(),hash).run(); }
      catch(e) { if (String(e).includes('guest_busy')) return fail('目前正忙，请稍后再发。', 429); throw e; }
      return json({ok:true});
    }
    if (seg[0] === 'link-icon' && seg.length === 2 && method === 'GET') return await resolveLinkIcon(env, seg[1]);

    // ---------- 登录 ----------
    if (seg[0] === 'login' && method === 'POST') {
      let body; try { body=JSON.parse(await readLimited(request,4096)); } catch { return fail('登录请求格式错误或过大',400); }
      const expected = env.ADMIN_PASSWORD;
      if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return fail('请设置至少 32 位的 SESSION_SECRET', 500);
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      const now = Date.now();
      await env.DB.prepare(`INSERT INTO login_attempts (ip,attempts,until_ms) VALUES (?,1,?) ON CONFLICT(ip) DO UPDATE SET attempts=CASE WHEN until_ms < ? THEN 1 ELSE attempts+1 END, until_ms=CASE WHEN until_ms < ? THEN excluded.until_ms ELSE until_ms END`).bind(ip,now+900000,now,now).run();
      const attempt = await env.DB.prepare('SELECT attempts,until_ms FROM login_attempts WHERE ip=?').bind(ip).first();
      if (attempt.attempts > 8 && attempt.until_ms > now) return fail('尝试次数过多，请 15 分钟后再试', 429);
      if (!expected || expected.length < 16) return fail('请设置至少 16 位的 ADMIN_PASSWORD', 500);
      if (!safeEqual(body.password, expected)) return fail('密码不正确', 401);
      await env.DB.prepare('DELETE FROM login_attempts WHERE ip=?').bind(ip).run();
      const secret = env.SESSION_SECRET;
      const token = await createSession(secret, { admin: true });
      return json({ ok: true }, { headers: { 'set-cookie': sessionCookie(token) } });
    }

    if (seg[0] === 'logout' && method === 'POST') {
      return json({ ok: true }, { headers: { 'set-cookie': sessionCookie('', { clear: true }) } });
    }

    if (seg[0] === 'me') {
      return json({ admin: await isAuthed(request, env) });
    }

    // ---------- 站点初始化数据 ----------
    if (seg[0] === 'bootstrap') {
      const [site, sponsor] = await Promise.all([getSettings(env.DB, 'site'), getSettings(env.DB, 'sponsor')]);
      const tags = await tagStats(env.DB);
      const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM posts WHERE draft = 0').first();
      const links = await env.DB.prepare('SELECT * FROM links ORDER BY sort ASC, id ASC').all();
      return json({
        site,
        sponsor,
        tags,
        stats: { posts: count?.n || 0, tags: tags.length },
        links: (links.results || []).map(rowToLink),
      });
    }

    // ---------- 文章列表 ----------
    if (seg[0] === 'posts' && seg.length === 1 && method === 'GET') {
      const authed = await isAuthed(request, env);
      const tag = url.searchParams.get('tag');
      const q = url.searchParams.get('q');
      const includeDrafts = authed && url.searchParams.get('drafts') === '1';
      const limit = Math.min(Number(url.searchParams.get('limit') || 100), 200);

      let sql = 'SELECT slug,title,summary,tags,cover,draft,words,minutes,views,created_at,updated_at FROM posts WHERE 1=1';
      const params = [];
      if (!includeDrafts) sql += ' AND draft = 0';
      if (tag) {
        sql += ' AND EXISTS (SELECT 1 FROM json_each(posts.tags) WHERE value = ?)';
        params.push(tag);
      }
      if (q && new TextEncoder().encode(q).length > 48) return fail('搜索词过长，请缩短到 48 字节以内');
      if (q) {
        sql += ' AND (lower(title) LIKE ? OR lower(summary) LIKE ? OR lower(content_md) LIKE ?)';
        const like = `%${q.toLowerCase()}%`;
        params.push(like, like, like);
      }
      sql += ' ORDER BY created_at DESC LIMIT ?';
      params.push(limit);

      const { results } = await env.DB.prepare(sql).bind(...params).all();
      return json({ posts: (results || []).map((r) => rowToPost(r)) });
    }

    // ---------- 文章详情 ----------
    if (seg[0] === 'posts' && seg.length === 2 && method === 'GET') {
      const slug = decodeURIComponent(seg[1]);
      const row = await env.DB.prepare('SELECT * FROM posts WHERE slug = ?').bind(slug).first();
      if (!row) return fail('文章不存在', 404);
      const authed = await isAuthed(request, env);
      if (row.draft && !authed) return fail('文章不存在', 404);

      const post = rowToPost(row, { withContent: true });
      const prev = await env.DB.prepare(
        'SELECT slug,title FROM posts WHERE draft = 0 AND created_at < ? ORDER BY created_at DESC LIMIT 1'
      ).bind(row.created_at).first();
      const next = await env.DB.prepare(
        'SELECT slug,title FROM posts WHERE draft = 0 AND created_at > ? ORDER BY created_at ASC LIMIT 1'
      ).bind(row.created_at).first();
      return json({ post, prev, next });
    }

    // ---------- 浏览量 ----------
    if (seg[0] === 'posts' && seg.length === 3 && seg[2] === 'view' && method === 'POST') {
      await env.DB.prepare('UPDATE posts SET views = views + 1 WHERE slug = ?').bind(decodeURIComponent(seg[1])).run();
      return json({ ok: true });
    }

    // ---------- 以下都要登录 ----------
    if (!(await isAuthed(request, env))) return fail('未登录', 401);

    if(seg[0]==='storage' && method==='GET'){const setting=await getSettings(env.DB,'storage');return json({provider:setting?.provider||'d1',available:{d1:true,r2:storageAvailable(env,'r2'),github:storageAvailable(env,'github')}})}
    if(seg[0]==='storage' && method==='PUT'){const body=await request.json().catch(()=>({}));if(!['d1','r2','github'].includes(body.provider)||!storageAvailable(env,body.provider))return fail('所选存储未配置，请检查绑定、仓库及 Secret');await putSettings(env.DB,'storage',{provider:body.provider});return json({ok:true})}
    if(seg[0]==='export' && method==='GET') { try{return await exportData(env,url.searchParams.get('format'));}catch(e){return fail(e.message,400)} }
    if(seg[0]==='restore' && method==='POST') {
      if(Number(request.headers.get('content-length')||0)>42*1024*1024)return fail('备份超过上限',413);
      const form=await request.formData().catch(()=>null), file=form?.get('file');if(!file||typeof file==='string')return fail('请选择备份 ZIP');
      try{return json(await restoreData(env,file))}catch(e){console.error('restore failed',e);return fail(e.message||'恢复失败',400)}
    }
    if(seg[0]==='themes' && seg.length===1 && method==='GET'){
      const list=await env.DB.prepare('SELECT id,name,created_ms FROM themes ORDER BY created_ms DESC').all();const active=await getSettings(env.DB,'appearance');return json({themes:list.results||[],active:active?.themeId||''});
    }
    if(seg[0]==='themes' && seg.length===1 && method==='POST'){
      const form=await request.formData().catch(()=>null),file=form?.get('file');if(!file||typeof file==='string')return fail('请选择主题 ZIP');try{return json(await installTheme(env.DB,file))}catch(e){return fail(e.message||'主题格式不正确')}
    }
    if(seg[0]==='themes' && seg.length===2 && seg[1]==='activate' && method==='POST'){
      const body=await request.json().catch(()=>({}));const id=body.id||'';
      if(id && (!/^[0-9a-f-]{36}$/.test(id)||!await env.DB.prepare('SELECT id FROM themes WHERE id=?').bind(id).first()))return fail('主题不存在');
      await putSettings(env.DB,'appearance',{themeId:id});return json({ok:true});
    }
    if(seg[0]==='themes' && seg.length===2 && method==='DELETE'){
      const id=seg[1];if(!/^[0-9a-f-]{36}$/.test(id))return fail('无效主题');
      const active=await getSettings(env.DB,'appearance');if(active?.themeId===id)return fail('请先切换到其他主题');
      await env.DB.prepare('DELETE FROM themes WHERE id=?').bind(id).run();return json({ok:true});
    }

    // 管理员批量删帖（限 100 个，单条参数化语句，需再次确认）
    if (seg[0] === 'posts-bulk-delete' && method === 'POST') {
      const b = await request.json().catch(()=>({}));
      if (!Array.isArray(b.slugs) || !b.slugs.length || b.slugs.length > 100 || b.slugs.some(x=>typeof x !== 'string' || x.length > 200)) return fail('请选择 1 至 100 篇文章');
      const slugs = [...new Set(b.slugs)];
      const result = await env.DB.prepare(`DELETE FROM posts WHERE slug IN (${slugs.map(()=>'?').join(',')})`).bind(...slugs).run();
      return json({deleted: result.meta.changes || 0});
    }
    if (seg[0] === 'guestbook-admin' && seg.length === 1 && method === 'GET') {
      const {results}=await env.DB.prepare('SELECT id,name,body,created_ms,approved FROM guest_messages ORDER BY created_ms DESC LIMIT 200').all();
      return json({messages:results || []});
    }
    if (seg[0] === 'guestbook-admin' && seg.length === 2 && /^[a-f0-9-]{36}$/.test(seg[1])) {
      if (method === 'DELETE') { await env.DB.prepare('DELETE FROM guest_messages WHERE id=?').bind(seg[1]).run(); return json({ok:true}); }
      if (method === 'POST') { await env.DB.prepare('UPDATE guest_messages SET approved=1 WHERE id=?').bind(seg[1]).run(); return json({ok:true}); }
    }

    // 导入：ZIP（Markdown+图片）/ WordPress WXR XML / Hexo·Markdown 文件（可多选）
    if (seg[0] === 'import' && method === 'POST') {
      const form = await request.formData().catch(() => null);
      const files = (form?.getAll('file') || []).filter((f) => typeof f !== 'string');
      if (!files.length) return fail('没有收到文件（字段名应为 file）');
      const opts = { skipExisting: form.get('skipExisting') === '1' };
      let result;
      try {
        if (files.length === 1 && /\.zip$/i.test(files[0].name || '')) {
          if (files[0].size > 5 * 1024 * 1024) return fail('压缩包太大了（上限 5 MB）', 413);
          result = await importZip(env, files[0], opts);
        } else if (files.length === 1 && /\.xml$/i.test(files[0].name || '')) {
          if (files[0].size > 20 * 1024 * 1024) return fail('XML 太大了（上限 20 MB）', 413);
          result = await importWxr(env, files[0], opts);
        } else if (files.every((f) => /\.(md|markdown)$/i.test(f.name || ''))) {
          if (files.some((f) => f.size > 2 * 1024 * 1024)) return fail('单个 Markdown 文件上限 2 MB', 413);
          result = await importMarkdownFiles(env, files, opts);
        } else {
          return fail('请上传 .zip 压缩包、WordPress 导出的 .xml，或 .md 文件（可多选）');
        }
      } catch (err) { return fail(err.message || '导入失败'); }
      warm(result.imported.filter(p=>!p.draft).map(p=>p.slug));
      return json({...result,translation:env.AI?'pending':'unavailable'});
    }

    // AI 生成摘要（管理员；无 AI 绑定时回退正文截取）
    if (seg[0] === 'ai-summary' && method === 'POST') {
      let body; try { body = JSON.parse(await readLimited(request, 262144)); } catch { return fail('请求内容过大或格式不正确'); }
      const markdown = String(body.markdown ?? body.content ?? '');
      if (!markdown.trim()) return fail('正文为空，无法生成摘要');
      return json(await generateSummary(env, { title: String(body.title || ''), markdown }));
    }

    // 上传单张图片（编辑器用）
    if (seg[0] === 'media' && method === 'POST') {
      const form = await request.formData().catch(() => null);
      if (!form) return fail('请用 multipart/form-data 上传');
      const files = form.getAll('file').filter((f) => typeof f !== 'string');
      if (!files.length) return fail('没有收到文件');
      const out = [];
      for (const f of files) {
        if (f.size > 500 * 1024) return fail('单张图片不能超过 500 KB', 413);
        try { out.push({url: await storeImage(env, await f.arrayBuffer()), name: f.name, size: f.size}); }
        catch (err) { return fail(err.message); }
      }
      return json({ files: out });
    }

    if (seg[0] === 'media' && method === 'DELETE') {
      const id = (url.searchParams.get('url') || '').replace(/^\/media\//, '');
      if (!/^[0-9a-f-]{36}$/.test(id)) return fail('无效图片地址');
      const external=await env.DB.prepare('SELECT id FROM media_locations WHERE id=?').bind(id).first();
      if(external)return fail('外部存储图片请在对应存储服务中管理，避免误删引用',409);
      await env.DB.prepare('DELETE FROM media WHERE id=?').bind(id).run();
      return json({ ok: true });
    }

    // 新建 / 覆盖文章
    if (seg[0] === 'posts' && seg.length === 1 && method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const saved = await savePost(env, body);
      if(!saved.draft)warm([saved.slug]);
      return json({ post: saved, translation: saved.draft ? null : (env.AI && waitUntil ? 'pending' : 'unavailable') });
    }

    // 修改
    if (seg[0] === 'posts' && seg.length === 2 && (method === 'PUT' || method === 'PATCH')) {
      const slug = decodeURIComponent(seg[1]);
      const exists = await env.DB.prepare('SELECT slug FROM posts WHERE slug = ?').bind(slug).first();
      if (!exists) return fail('文章不存在', 404);
      const body = await request.json().catch(() => ({}));
      const saved = await savePost(env, { ...body, slug, isNew: false });
      if(!saved.draft)warm([saved.slug]);
      return json({ post: saved, translation: saved.draft ? null : (env.AI && waitUntil ? 'pending' : 'unavailable') });
    }

    // 删除
    if (seg[0] === 'posts' && seg.length === 2 && method === 'DELETE') {
      const slug = decodeURIComponent(seg[1]);
      await env.DB.prepare('DELETE FROM posts WHERE slug = ?').bind(slug).run();
      return json({ ok: true });
    }

    // Validate every line before making any writes; D1 batch is transactional.
    if (seg[0] === 'links-bulk' && method === 'POST') {
      let data; try { data=JSON.parse(await readLimited(request, 65536)); } catch { return fail('批量数据过大或格式不正确'); }
      if (!Array.isArray(data.links) || !data.links.length || data.links.length>100) return fail('每次请提交 1 至 100 个站点');
      const seen=new Set(); const normalized=[];
      for (const item of data.links) {
        if(!item || typeof item.url!=='string' || typeof item.name!=='string' || typeof item.category!=='string' || typeof item.description!=='string') return fail('字段格式不正确');
        let u; try {u=new URL(item.url);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error();} catch{return fail('请检查网址，只支持 http / https');}
        const name=item.name.trim()||u.hostname;
        if(name.length>120||item.url.length>2048||item.category.length>100||item.description.length>500) return fail('字段过长');
        if(seen.has(u.href)) return fail('本次提交中存在重复网址：'+u.href);
        seen.add(u.href);normalized.push([name,u.href,item.description.trim(),item.category.trim()]);
      }
      const existing=await env.DB.prepare('SELECT url FROM links').all();
      const urls=new Set((existing.results||[]).map(x=>{try{return new URL(x.url).href}catch{return x.url}}));
      const fresh=normalized.filter(x=>!urls.has(x[1]));
      if(fresh.length) await env.DB.batch(fresh.map(x=>env.DB.prepare('INSERT INTO links (name,url,description,icon,category,sort,created_at) VALUES (?,?,?,?,?,?,?)').bind(x[0],x[1],x[2],'',x[3],0,new Date().toISOString())));
      return json({added:fresh.length,skipped:normalized.length-fresh.length});
    }

    // ---------- 导航链接 ----------
    if (seg[0] === 'links' && seg.length === 1 && method === 'GET') {
      const { results } = await env.DB.prepare('SELECT * FROM links ORDER BY sort ASC, id ASC').all();
      return json({ links: (results || []).map(rowToLink) });
    }
    if (seg[0] === 'links' && seg.length === 1 && method === 'POST') {
      const b = await request.json().catch(() => ({}));
      if (!b.name || !b.url) return fail('名称和网址必填');
      const { meta } = await env.DB.prepare(
        'INSERT INTO links (name,url,description,icon,category,sort,created_at) VALUES (?,?,?,?,?,?,?)'
      )
        .bind(b.name, b.url, b.description || '', b.icon || '', b.category || '', Number(b.sort) || 0, new Date().toISOString())
        .run();
      const row = await env.DB.prepare('SELECT * FROM links WHERE id = ?').bind(meta.last_row_id).first();
      return json({ link: rowToLink(row) });
    }
    if (seg[0] === 'links' && seg.length === 2 && (method === 'PUT' || method === 'PATCH')) {
      const id = Number(seg[1]);
      const b = await request.json().catch(() => ({}));
      await env.DB.prepare('UPDATE links SET name=?,url=?,description=?,icon=?,category=?,sort=? WHERE id=?')
        .bind(b.name, b.url, b.description || '', b.icon || '', b.category || '', Number(b.sort) || 0, id)
        .run();
      const row = await env.DB.prepare('SELECT * FROM links WHERE id = ?').bind(id).first();
      return json({ link: rowToLink(row) });
    }
    if (seg[0] === 'links' && seg.length === 2 && method === 'DELETE') {
      await env.DB.prepare('DELETE FROM links WHERE id = ?').bind(Number(seg[1])).run();
      return json({ ok: true });
    }

    // ---------- 设置 ----------
    if (seg[0] === 'settings' && seg.length === 2) {
      const key = seg[1];
      if (!['site', 'sponsor'].includes(key)) return fail('未知设置项');
      if (method === 'GET') return json({ value: await getSettings(env.DB, key) });
      if (method === 'PUT') {
        const body = await request.json().catch(() => ({}));
        // 用「已有值」做合并，保证只传部分字段时不会把其他字段重置成默认
        const current = await getSettings(env.DB, key);
        const merged = { ...(DEFAULT_SETTINGS[key] || {}), ...current, ...body };
        return json({ value: await putSettings(env.DB, key, merged) });
      }
    }

    return fail(`未知接口: ${request.method} /api/${path}`, 404);
  } catch (err) {
    console.error('[api error]', err && err.stack ? err.stack : err);
    return fail('服务器暂时不可用，请稍后再试。', 500);
  }
}

function mediaUrl(key) {
  return `/media/${key.split('/').map(encodeURIComponent).join('/')}`;
}

function rowToLink(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    description: row.description,
    icon: row.icon,
    category: row.category,
    sort: row.sort,
  };
}

async function tagStats(db) {
  const { results } = await db
    .prepare(
      `SELECT value AS tag, COUNT(*) AS count
       FROM posts, json_each(posts.tags)
       WHERE posts.draft = 0
       GROUP BY value ORDER BY count DESC, value ASC`
    )
    .all();
  return (results || []).map((r) => ({ tag: r.tag, count: r.count }));
}

async function savePost(env, body) {
  const now = new Date().toISOString();
  const markdown = String(body.markdown ?? body.content ?? '');
  if (!body.title) throw new Error('标题必填');
  const slug = slugify(body.slug || `${body.title}-${crypto.randomUUID().slice(0,8)}`, 'post');
  const rendered = renderMarkdown(markdown);
  const tags = Array.isArray(body.tags)
    ? body.tags
    : String(body.tags || '')
        .split(/[,，、;；]/)
        .map((t) => t.trim())
        .filter(Boolean);

  const existing = await env.DB.prepare('SELECT created_at FROM posts WHERE slug = ?').bind(slug).first();
  const createdAt = body.createdAt || existing?.created_at || now;
  const cover = body.cover || guessCover(markdown);
  let summary = body.summary || '';
  if (!summary && (body.autoSummary || env.AI_SUMMARY_AUTO === '1')) {
    summary = (await generateSummary(env, { title: body.title, markdown })).summary;
  }
  if (!summary) summary = autoSummary(markdown);
  const draft = body.draft ? 1 : 0;

  await env.DB.prepare(
    `INSERT INTO posts (slug,title,summary,tags,cover,content_md,content_html,toc,draft,words,minutes,views,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,0,?,?)
     ON CONFLICT(slug) DO UPDATE SET
       title=excluded.title, summary=excluded.summary, tags=excluded.tags, cover=excluded.cover,
       content_md=excluded.content_md, content_html=excluded.content_html, toc=excluded.toc,
       draft=excluded.draft, words=excluded.words, minutes=excluded.minutes, created_at=excluded.created_at,
       updated_at=excluded.updated_at`
  )
    .bind(slug, body.title, summary, JSON.stringify(tags), cover, markdown, rendered.html,
      JSON.stringify(rendered.toc), draft, rendered.words, rendered.minutes, createdAt, now)
    .run();

  const row = await env.DB.prepare('SELECT * FROM posts WHERE slug = ?').bind(slug).first();
  return rowToPost(row, { withContent: true });
}

function autoSummary(markdown) {
  const plain = String(markdown)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/[#>*_`~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > 140 ? `${plain.slice(0, 140)}…` : plain;
}

export { safeJson };

async function readLimited(request, max) {
  const reader=request.body?.getReader(); if (!reader) throw new Error('empty');
  const chunks=[]; let length=0;
  while (true) { const {done,value}=await reader.read(); if(done)break; length+=value.byteLength; if(length>max){await reader.cancel();throw new Error('large');} chunks.push(value); }
  const all=new Uint8Array(length); let offset=0; for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.length;} return new TextDecoder().decode(all);
}

// 只抓取管理员已保存的网站 HTML，不允许访客提供 URL；仅 HTTPS 域名和同主机跳转。
async function resolveLinkIcon(env, id) {
  if (!/^\d{1,10}$/.test(id)) return fail('无效站点',400);
  const row=await env.DB.prepare('SELECT url FROM links WHERE id=?').bind(Number(id)).first();
  let raw=row?.url||'';try{const u=new URL(raw);if(u.protocol==='http:'){u.protocol='https:';u.port='';raw=u.href}}catch{}
  const original=safeWebsite(raw);
  if (!original) return json({icon:''});
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(original.href)))).map(x=>x.toString(16).padStart(2,'0')).join('');
  const cache=globalThis.caches?.default;
  const cacheKey=new Request(`https://icon-cache.invalid/v2/${id}/${digest}`);
  if(cache) { const hit=await cache.match(cacheKey); if(hit)return hit; }
  let icons=[`${original.origin}/favicon.ico`];
  try {
    let current=original;
    for(let i=0;i<3;i++) {
      const res=await fetch(current.href,{redirect:'manual',signal:AbortSignal.timeout(4000),headers:{'accept':'text/html'}});
      if(res.status>=300 && res.status<400) { const next=safeWebsite(new URL(res.headers.get('location')||'',current).href); if(!next || next.hostname.replace(/^www\./,'')!==original.hostname.replace(/^www\./,'')) break; current=next; continue; }
      if(!res.ok || !res.headers.get('content-type')?.toLowerCase().includes('text/html')) break;
      const reader=res.body?.getReader(); const decoder=new TextDecoder(); let html='', size=0;
      if(!reader)break;
      while(size<131072) { const {done,value}=await reader.read(); if(done)break; size+=value.length; html+=decoder.decode(value,{stream:true}); if(/<\/head\s*>/i.test(html)) break; }
      await reader.cancel().catch(()=>{});
      icons=faviconCandidates(html,current,original);break;
    }
  } catch(e) { console.log('icon fetch failed'); }
  const result=new Response(JSON.stringify({icon:icons[0]||'',icons}),{headers:{'content-type':'application/json; charset=utf-8','cache-control':'public, max-age=21600'}});
  if(cache) { try {await cache.put(cacheKey,result.clone());} catch {} }
  return result;
}
