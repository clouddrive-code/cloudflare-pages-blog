// Markdown 处理：frontmatter 解析、渲染、目录抽取、图片路径改写
import { marked } from 'marked';

marked.setOptions({ gfm: true, breaks: false });

/** 极简 YAML frontmatter 解析器（支持 key: value / 数组 / 多行 |）*/
export function parseFrontmatter(raw) {
  const text = String(raw).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const m = text.match(/^---\n([\s\S]*?)\n---\s*\n?/);
  if (!m) return { data: {}, content: text };
  const data = {};
  const lines = m[1].split('\n');
  let key = null;
  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const listItem = line.match(/^\s*-\s+(.*)$/);
    if (listItem && key) {
      if (!Array.isArray(data[key])) data[key] = [];
      data[key].push(unquote(listItem[1]));
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_\-\u4e00-\u9fa5]+)\s*:\s*(.*)$/);
    if (!kv) continue;
    key = kv[1].trim();
    let value = kv[2].trim();
    if (value === '' ) { data[key] = []; continue; }
    if (value === '|' || value === '>') { data[key] = ''; continue; }
    if (value.startsWith('[') && value.endsWith(']')) {
      data[key] = value.slice(1, -1).split(',').map((s) => unquote(s.trim())).filter(Boolean);
    } else {
      data[key] = unquote(value);
    }
  }
  return { data, content: text.slice(m[0].length) };
}

function unquote(s) {
  const t = String(s).trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1);
  return t;
}

/** 把 markdown 里相对路径的图片/链接交给 resolver 改写（跳过 http/data/锚点）*/
export function rewriteAssetPaths(md, resolver, { links = false } = {}) {
  const isRelative = (p) => p && !/^(https?:)?\/\//i.test(p) && !/^(data|mailto|tel|javascript):/i.test(p) && !p.startsWith('#');

  let out = String(md).replace(/(!\[[^\]]*\]\(\s*)([^)\s]+)(\s*(?:"[^"]*")?\s*\))/g, (all, pre, src, post) => {
    if (!isRelative(src)) return all;
    const next = resolver(src, 'image');
    return next ? `${pre}${next}${post}` : all;
  });

  out = out.replace(/(<img\b[^>]*?\ssrc=["'])([^"']+)(["'])/gi, (all, pre, src, post) => {
    if (!isRelative(src)) return all;
    const next = resolver(src, 'image');
    return next ? `${pre}${next}${post}` : all;
  });

  if (links) {
    out = out.replace(/(?<!!)\[([^\]]+)\]\(\s*([^)\s]+)(\s*(?:"[^"]*")?\s*\))/g, (all, text, src, post) => {
      if (!isRelative(src)) return all;
      const next = resolver(src, 'link');
      return next ? `[${text}](${next}${post}` : all;
    });
  }
  return out;
}

/** 中英文混合字数统计 */
export function countWords(text) {
  const t = String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  const cjk = (t.match(/[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
  const latin = (t.replace(/[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ').match(/[A-Za-z0-9_'-]+/g) || []).length;
  return cjk + latin;
}

export function readingMinutes(words) {
  return Math.max(1, Math.round(words / 350));
}

const slugCache = new Map();
function slugifyHeading(text, used) {
  const base = String(text)
    .replace(/<[^>]+>/g, '')
    .replace(/&[a-z#0-9]+;/gi, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s\-_]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'section';
  let id = base;
  let i = 2;
  while (used.has(id)) id = `${base}-${i++}`;
  used.add(id);
  return id;
}

/** 给 h2/h3 加 id 并抽取目录 */
export function buildToc(html) {
  const used = new Set();
  const toc = [];
  const out = html.replace(/<h([1-4])(\s[^>]*)?>([\s\S]*?)<\/h\1>/g, (all, level, attrs = '', inner) => {
    const plain = inner.replace(/<[^>]+>/g, '').trim();
    const id = slugifyHeading(plain, used);
    toc.push({ id, text: plain, level: Number(level) });
    return `<h${level}${attrs} id="${id}"><a class="anchor" href="#${id}" aria-hidden="true">#</a>${inner}</h${level}>`;
  });
  return { html: out, toc };
}

/** 渲染 markdown → { html, toc, words, minutes } */
export function renderMarkdown(md) {
  const html = marked.parse(String(md || ''));
  const withToc = buildToc(html);
  const words = countWords(md);
  return { html: withToc.html, toc: withToc.toc, words, minutes: readingMinutes(words) };
}

/** 从正文里猜一个封面图 */
export function guessCover(md) {
  const m = String(md).match(/!\[[^\]]*\]\(\s*([^)\s]+)/) || String(md).match(/<img\b[^>]*src=["']([^"']+)["']/i);
  return m ? m[1] : '';
}
