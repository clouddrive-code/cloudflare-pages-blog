// 压缩包 → 文章：解包、保存图片到 D1、改写图片路径、渲染 HTML、写入 D1
import { storeImage } from './media.js';
import { unzip, isImage, isMarkdown, resolveRelative, slugify, extOf } from './zip.js';
import { parseFrontmatter, renderMarkdown, rewriteAssetPaths, guessCover } from './markdown.js';

const decoder = new TextDecoder('utf-8');

export async function importZip(env, file, opts = {}) {
  const buffer = await file.arrayBuffer();
  const entries = await unzip(buffer);
  const allPaths = new Set(entries.map((e) => e.path));

  const imageEntries = entries.filter((e) => isImage(e.path));
  const mdEntries = entries.filter((e) => isMarkdown(e.path));
  if (!mdEntries.length) throw new Error('压缩包里没有找到 .md 或 .markdown 文件');

  // 先验证图片，避免静默丢图；每次导入使用独立图片 ID。
  const imageMap = new Map();
  for (const img of imageEntries) {
    if (img.data.byteLength > 500 * 1024) throw new Error(`图片 ${img.path} 超过 500 KB，请压缩后重试`);
    imageMap.set(img.path, await storeImage(env, img.data));
  }
  const imageCount = imageMap.size;

  // 2. 逐篇 markdown 建文章
  const imported = [];
  const skipped = [];
  for (const entry of mdEntries) {
    const post = buildPostFromEntry(entry, allPaths, imageMap);
    const now = new Date().toISOString();
    const createdAt = post.createdAt || now;
    const result = await env.DB.prepare(
      `INSERT INTO posts (slug,title,summary,tags,cover,content_md,content_html,toc,draft,words,minutes,views,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,0,?,?)
       ON CONFLICT(slug) ${opts.skipExisting ? 'DO NOTHING' : `DO UPDATE SET
         title=excluded.title, summary=excluded.summary, tags=excluded.tags, cover=excluded.cover,
         content_md=excluded.content_md, content_html=excluded.content_html, toc=excluded.toc,
         draft=excluded.draft, words=excluded.words, minutes=excluded.minutes, updated_at=excluded.updated_at`}`
    )
      .bind(
        post.slug, post.title, post.summary, JSON.stringify(post.tags), post.cover,
        post.markdown, post.html, JSON.stringify(post.toc), post.draft ? 1 : 0,
        post.words, post.minutes, createdAt, now
      )
      .run();
    if (opts.skipExisting && !result.meta.changes) skipped.push(post.slug);
    else imported.push({ slug: post.slug, title: post.title, tags: post.tags, images: post.images, draft: post.draft });
  }

  return { imported, skipped, images: imageCount, files: entries.length };
}

export function buildPostFromEntry(entry, allPaths, imageMap) {
  const dir = entry.path.includes('/') ? entry.path.slice(0, entry.path.lastIndexOf('/')) : '';
  const fm = parseFrontmatter(decoder.decode(entry.data));
  const meta = normalizeMeta(fm.data);

  let markdown = fm.content;

  // 标题：frontmatter > 正文第一个 H1 > 文件名
  const h1 = markdown.match(/^\s*#\s+(.+)$/m);
  let title = meta.title || (h1 ? cleanInline(h1[1]) : '') || filenameTitle(entry.path);
  if (!meta.title && h1) markdown = markdown.replace(/^\s*#\s+.+\n?/, ''); // 用 H1 当标题就别重复渲染

  // 图片 / 相对链接改写为 /media/...
  const usedImages = [];
  markdown = rewriteAssetPaths(markdown, (src) => {
    const resolved = resolveRelative(dir, src, allPaths);
    if (!resolved) return null;
    usedImages.push(resolved);
    return imageMap.get(resolved) || null;
  });

  const slug = slugify(meta.slug || defaultSlug(entry.path), 'post');
  const rendered = renderMarkdown(markdown);
  const cover = meta.cover ? mediaUrlFromRef(dir, meta.cover, allPaths, imageMap) : guessCover(markdown);

  return {
    slug,
    title,
    summary: meta.summary || autoSummary(markdown),
    tags: meta.tags,
    cover: cover || '',
    markdown,
    html: rendered.html,
    toc: rendered.toc,
    words: rendered.words,
    minutes: rendered.minutes,
    draft: meta.draft,
    createdAt: meta.date || fileNameDate(entry.path),
    images: [...new Set(usedImages)].length,
  };
}

function normalizeMeta(data = {}) {
  const tagsRaw = data.tags ?? data.tag ?? data.categories ?? data.category ?? [];
  const tags = (Array.isArray(tagsRaw) ? tagsRaw : String(tagsRaw).split(/[,，、;；]/))
    .map((t) => String(t).trim().replace(/^#/, ''))
    .filter(Boolean);

  let draft = data.draft ?? data.unpublished ?? false;
  if (typeof draft === 'string') draft = ['true', '1', 'yes', '是'].includes(draft.toLowerCase());

  let date = '';
  const rawDate = data.date ?? data.created ?? data.published ?? '';
  if (rawDate) {
    const d = new Date(String(rawDate).replace(/\//g, '-'));
    if (!Number.isNaN(d.getTime())) date = d.toISOString();
  }

  return {
    title: data.title ? cleanInline(String(data.title)) : '',
    slug: data.slug ? String(data.slug) : '',
    summary: data.summary || data.description || data.excerpt || '',
    tags,
    cover: data.cover || data.image || data.banner || '',
    draft: Boolean(draft),
    date,
  };
}

function filenameTitle(path) {
  const base = path.split('/').pop().replace(/\.(md|markdown)$/i, '');
  return base.replace(/^\d{4}[-_]\d{2}[-_]\d{2}[-_\s]*/, '').replace(/[-_]+/g, ' ').trim() || '未命名文章';
}

/** 文件名开头的日期（2025-01-01-xxx.md）会被抽出来当发布时间 */
function defaultSlug(path) {
  const base = path.split('/').pop().replace(/\.(md|markdown)$/i, '');
  const m = base.match(/^(\d{4})[-_](\d{2})[-_](\d{2})[-_\s]+(.*)$/);
  return m ? m[4] : base;
}

function fileNameDate(path) {
  const base = path.split('/').pop();
  const m = base.match(/^(\d{4})[-_](\d{2})[-_](\d{2})[-_\s]+/);
  return m ? new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`).toISOString() : '';
}

function autoSummary(markdown) {
  const plain = String(markdown)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[>*_`~\-]{1,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > 140 ? `${plain.slice(0, 140)}…` : plain;
}

function cleanInline(s) {
  return String(s).replace(/[*`]/g, '').trim();
}

function mediaUrl(path) {
  return `/media/${path.split('/').map(encodeURIComponent).join('/')}`;
}

function mediaUrlFromRef(dir, ref, allPaths, imageMap) {
  if (/^(https?:)?\/\//i.test(ref) || ref.startsWith('/')) return ref;
  const resolved = resolveRelative(dir, ref, allPaths);
  return resolved ? (imageMap.get(resolved) || ref) : ref;
}

function mimeOfPath(path) {
  const map = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
    svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon',
  };
  return map[extOf(path)] || 'application/octet-stream';
}

export { fileNameDate };

/* ================= WordPress (WXR) / Hexo·Markdown 一键导入 ================= */

async function insertImportedPost(env, post, opts = {}) {
  const now = new Date().toISOString();
  const result = await env.DB.prepare(
    `INSERT INTO posts (slug,title,summary,tags,cover,content_md,content_html,toc,draft,words,minutes,views,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,0,?,?)
     ON CONFLICT(slug) ${opts.skipExisting ? 'DO NOTHING' : `DO UPDATE SET
       title=excluded.title, summary=excluded.summary, tags=excluded.tags, cover=excluded.cover,
       content_md=excluded.content_md, content_html=excluded.content_html, toc=excluded.toc,
       draft=excluded.draft, words=excluded.words, minutes=excluded.minutes, updated_at=excluded.updated_at`}`
  ).bind(
    post.slug, post.title, post.summary, JSON.stringify(post.tags), post.cover || '',
    post.markdown, post.html, JSON.stringify(post.toc), post.draft ? 1 : 0,
    post.words, post.minutes, post.createdAt || now, now
  ).run();
  return !(opts.skipExisting && !result.meta.changes);
}

function decodeXml(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch { return ''; } })
    .replace(/&#(\d+);/g, (_, d) => { try { return String.fromCodePoint(Number(d)); } catch { return ''; } })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .trim();
}

function xmlTag(block, tag) {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? decodeXml(m[1]) : '';
}

/** 极简 HTML → Markdown（够用即可：标题/段落/链接/图片/列表/引用/代码/强调） */
export function htmlToMarkdown(html) {
  let s = String(html || '');
  const pres = [];
  s = s.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, c) => {
    pres.push(decodeXml(c.replace(/<[^>]+>/g, '')));
    return `\n\n\u0001PRE${pres.length - 1}\u0001\n\n`;
  });
  s = s.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\[caption[^\]]*\]([\s\S]*?)\[\/caption\]/gi, '$1')
    .replace(/<\/?(div|section|article|figure|figcaption|span|font)\b[^>]*>/gi, '\n')
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, l, c) => `\n\n${'#'.repeat(Number(l))} ${c.replace(/<[^>]+>/g, '').trim()}\n\n`)
    .replace(/<img\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>/gi, (_, src) => `\n\n![](${src})\n\n`)
    .replace(/<a\b[^>]*?\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, c) => `[${c.replace(/<[^>]+>/g, '').trim() || href}](${href})`)
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, '**$2**')
    .replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, '*$2*')
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, c) => `\n\n> ${c.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}\n\n`)
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, c) => `\n- ${c.replace(/<[^>]+>/g, '').trim()}`)
    .replace(/<\/?(ul|ol)\b[^>]*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '');
  s = decodeXml(s).replace(/\n{3,}/g, '\n\n').trim();
  return s.replace(/\u0001PRE(\d+)\u0001/g, (_, i) => '```\n' + pres[Number(i)] + '\n```');
}

/** 解析 WordPress 导出 XML（WXR），只取 post/page，跳过附件/菜单/修订版 */
export function parseWxr(xml) {
  const items = String(xml || '').match(/<item>[\s\S]*?<\/item>/gi) || [];
  const posts = [];
  for (const item of items) {
    const type = xmlTag(item, 'wp:post_type') || 'post';
    if (!['post', 'page'].includes(type)) continue;
    const status = xmlTag(item, 'wp:status') || 'publish';
    if (['trash', 'auto-draft', 'inherit'].includes(status)) continue;
    const title = xmlTag(item, 'title') || '未命名文章';
    const contentHtml = xmlTag(item, 'content:encoded');
    const excerpt = xmlTag(item, 'excerpt:encoded');
    const markdown = htmlToMarkdown(contentHtml);
    if (!markdown && !excerpt) continue;
    const tags = [];
    for (const m of item.matchAll(/<category[^>]*domain=["'](category|post_tag)["'][^>]*>([\s\S]*?)<\/category>/gi)) {
      const name = decodeXml(m[2]);
      if (name && !tags.includes(name)) tags.push(name);
    }
    const rawDate = xmlTag(item, 'wp:post_date_gmt') || xmlTag(item, 'wp:post_date') || xmlTag(item, 'pubDate');
    const d = rawDate && !/^0000/.test(rawDate) ? new Date(rawDate.replace(' ', 'T') + (/Z|[+-]\d\d:?\d\d$/.test(rawDate) ? '' : 'Z')) : null;
    posts.push({
      slug: slugify(decodeURIComponent(xmlTag(item, 'wp:post_name') || title), 'post'),
      title,
      summary: excerpt ? htmlToMarkdown(excerpt).slice(0, 300) : autoSummary(markdown),
      tags,
      markdown,
      draft: status !== 'publish',
      createdAt: d && !Number.isNaN(d.getTime()) ? d.toISOString() : '',
    });
  }
  return posts;
}

export async function importWxr(env, file, opts = {}) {
  const xml = await file.text();
  if (!/<rss|<channel|<item>/i.test(xml)) throw new Error('不是有效的 WordPress 导出 XML（WXR）文件');
  const parsed = parseWxr(xml);
  if (!parsed.length) throw new Error('XML 里没有找到可导入的文章');
  const imported = [], skipped = [];
  for (const p of parsed.slice(0, 500)) {
    const rendered = renderMarkdown(p.markdown);
    const ok = await insertImportedPost(env, { ...p, cover: guessCover(p.markdown), html: rendered.html, toc: rendered.toc, words: rendered.words, minutes: rendered.minutes }, opts);
    (ok ? imported : skipped).push(ok ? { slug: p.slug, title: p.title, tags: p.tags, draft: p.draft } : p.slug);
  }
  return { imported, skipped, images: 0, files: 1, source: 'wordpress' };
}

/** Hexo / 通用 Markdown 文件（可多选）：front-matter 的 title/date/tags/categories/abbrlink */
export async function importMarkdownFiles(env, files, opts = {}) {
  const imported = [], skipped = [];
  for (const file of files.slice(0, 200)) {
    const text = await file.text();
    const entry = { path: file.name || 'post.md', data: new TextEncoder().encode(text) };
    const post = buildPostFromEntry(entry, new Set([entry.path]), new Map());
    // Hexo 常用 abbrlink / permalink 作为 slug
    const fm = parseFrontmatter(text).data;
    if (fm.abbrlink || fm.permalink) post.slug = slugify(String(fm.abbrlink || fm.permalink).replace(/^\/|\/$/g, ''), 'post');
    const ok = await insertImportedPost(env, post, opts);
    (ok ? imported : skipped).push(ok ? { slug: post.slug, title: post.title, tags: post.tags, draft: post.draft } : post.slug);
  }
  if (!imported.length && !skipped.length) throw new Error('没有可导入的 Markdown 文件');
  return { imported, skipped, images: 0, files: files.length, source: 'markdown' };
}
