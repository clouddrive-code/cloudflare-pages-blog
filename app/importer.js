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
