// 极简 ZIP 解包器（只依赖 Web 标准 API，可跑在 Cloudflare Workers 里）
// 支持 store(0) 与 deflate(8) 两种压缩方式，用 DecompressionStream('deflate-raw') 解压。

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;

const utf8 = new TextDecoder('utf-8');

/**
 * @param {ArrayBuffer} buffer zip 文件内容
 * @returns {Promise<Array<{path:string, name:string, data:Uint8Array, size:number}>>}
 */
export async function unzip(buffer, limits = {}) {
  const maxFiles=limits.maxFiles ?? 20, maxFile=limits.maxFile ?? 1024*1024, maxTotal=limits.maxTotal ?? 10*1024*1024;
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // 1. 找 End Of Central Directory（从尾部往前扫，最多 64KB + 22）
  let eocd = -1;
  const minPos = Math.max(0, bytes.length - 66000);
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === SIG_EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 zip 文件（找不到目录结尾标记）');

  const count = view.getUint16(eocd + 10, true);
  if (count > maxFiles) throw new Error("压缩包文件数量过多");
  let totalRaw = 0;
  let offset = view.getUint32(eocd + 16, true);

  const entries = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(offset, true) !== SIG_CEN) break;
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const compSize = view.getUint32(offset + 20, true);
    const rawSize = view.getUint32(offset + 24, true);
    totalRaw += rawSize;
    if (rawSize > maxFile || totalRaw > maxTotal) throw new Error("压缩包解压后过大（单文件 1 MB、总计 10 MB）");
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const nameBytes = bytes.subarray(offset + 46, offset + 46 + nameLen);
    const name = utf8.decode(nameBytes);

    offset += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;                       // 目录
    if (/(^|\/)(__MACOSX|\.DS_Store|\.git)(\/|$)/.test(name)) continue; // 系统垃圾文件
    if ((flags & 0x1) === 1) continue;                      // 加密文件，跳过

    // 2. 定位本地文件头，计算数据起点
    if (view.getUint32(localOffset, true) !== SIG_LOC) continue;
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const raw = bytes.subarray(dataStart, dataStart + compSize);

    let data;
    if (method === 0) {
      data = raw;
    } else if (method === 8) {
      data = await inflateRaw(raw, maxFile);
    } else {
      continue; // 不支持的压缩方式（如 zip64/bzip2）
    }
    if (data.byteLength !== rawSize) throw new Error('压缩包文件大小不匹配');
    entries.push({ path: normalizePath(name), name, data, size: rawSize || data.length });
  }
  return entries;
}

async function inflateRaw(raw, maxFile) {
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks = []; let size = 0;
  try { while (true) { const {done,value} = await reader.read(); if (done) break; size += value.byteLength; if (size > maxFile) throw new Error('解压文件超过 1 MB'); chunks.push(value); } }
  finally { await reader.cancel().catch(()=>{}); }
  const out = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { out.set(chunk,offset); offset+=chunk.length; } return out;
}

export function normalizePath(p) {
  return String(p).replace(/\\/g, '/').replace(/^\.?\//, '').replace(/\/{2,}/g, '/');
}

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp', 'ico']);
const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon',
  md: 'text/markdown', markdown: 'text/markdown',
};

export function extOf(path) {
  const m = String(path).match(/\.([A-Za-z0-9]+)$/);
  return m ? m[1].toLowerCase() : '';
}
export function isImage(path) { return IMAGE_EXT.has(extOf(path)); }
export function isMarkdown(path) { return ['md', 'markdown'].includes(extOf(path)); }
export function mimeOf(path) { return MIME[extOf(path)] || 'application/octet-stream'; }

/** 从 zip 内的相对路径解析出真实存在的路径（支持 ./ ../ 与 basename 兜底）*/
export function resolveRelative(baseDir, ref, allPaths) {
  const clean = String(ref).split('#')[0].split('?')[0];
  const stack = baseDir ? baseDir.split('/').filter(Boolean) : [];
  for (const seg of clean.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') stack.pop();
    else stack.push(seg);
  }
  const direct = stack.join('/');
  if (allPaths.has(direct)) return direct;
  // 兜底 1：大小写不敏感
  const lower = direct.toLowerCase();
  for (const p of allPaths) if (p.toLowerCase() === lower) return p;
  // 兜底 2：只按文件名匹配
  const base = stack[stack.length - 1];
  if (base) {
    for (const p of allPaths) if (p.split('/').pop() === base) return p;
    for (const p of allPaths) if (p.split('/').pop().toLowerCase() === base.toLowerCase()) return p;
  }
  return null;
}

/** 文件名 → url 安全的 slug（保留中文，去掉空格和奇怪符号）*/
export function slugify(input, fallback = 'post') {
  const s = String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^\p{L}\p{N}\-.]/gu, '')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return s || `${fallback}-${Date.now().toString(36)}`;
}
