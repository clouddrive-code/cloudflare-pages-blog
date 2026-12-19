// app/db.js
var schemaReady = null;
var SCHEMA = [
  `CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS media_locations (id TEXT PRIMARY KEY, provider TEXT NOT NULL, type TEXT NOT NULL, repo TEXT NOT NULL DEFAULT '', branch TEXT NOT NULL DEFAULT '', path TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT PRIMARY KEY, attempts INTEGER NOT NULL, until_ms INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS posts (
    slug TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    cover TEXT NOT NULL DEFAULT '',
    content_md TEXT NOT NULL,
    content_html TEXT NOT NULL,
    toc TEXT NOT NULL DEFAULT '[]',
    draft INTEGER NOT NULL DEFAULT 0,
    words INTEGER NOT NULL DEFAULT 0,
    minutes INTEGER NOT NULL DEFAULT 1,
    views INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    icon TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS guest_messages (id TEXT PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL, created_ms INTEGER NOT NULL, ip_hash TEXT NOT NULL, approved INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS guest_visible ON guest_messages(approved, created_ms DESC)`,
  `CREATE TABLE IF NOT EXISTS guest_rate (id TEXT PRIMARY KEY, ip_hash TEXT NOT NULL, created_ms INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS guest_rate_time ON guest_rate(created_ms)`,
  `CREATE INDEX IF NOT EXISTS guest_rate_ip ON guest_rate(ip_hash,created_ms)`,
  `CREATE TRIGGER IF NOT EXISTS guest_limit BEFORE INSERT ON guest_messages BEGIN
    SELECT CASE WHEN (SELECT count(*) FROM guest_rate WHERE created_ms > NEW.created_ms - 1000) >= 2 THEN RAISE(ABORT, 'guest_busy') END;
    SELECT CASE WHEN (SELECT count(*) FROM guest_rate WHERE ip_hash=NEW.ip_hash AND created_ms > NEW.created_ms - 60000) >= 1 THEN RAISE(ABORT, 'guest_busy') END;
    SELECT CASE WHEN (SELECT count(*) FROM guest_rate WHERE created_ms > NEW.created_ms - 86400000) >= 200 THEN RAISE(ABORT, 'guest_busy') END;
    SELECT CASE WHEN (SELECT count(*) FROM guest_messages WHERE approved=0) >= 100 THEN RAISE(ABORT, 'guest_busy') END;
  END`,
  `CREATE TRIGGER IF NOT EXISTS guest_record AFTER INSERT ON guest_messages BEGIN
    INSERT INTO guest_rate(id,ip_hash,created_ms) VALUES (NEW.id,NEW.ip_hash,NEW.created_ms);
    UPDATE guest_messages SET ip_hash='' WHERE id=NEW.id;
    DELETE FROM guest_rate WHERE created_ms < NEW.created_ms - 86400000;
  END`,
  `CREATE TABLE IF NOT EXISTS themes (id TEXT PRIMARY KEY, name TEXT NOT NULL, css TEXT NOT NULL, created_ms INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS translation_cache (key TEXT PRIMARY KEY, translated TEXT NOT NULL, created_ms INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS translation_budget (day TEXT PRIMARY KEY, used INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`
];
var DEFAULT_SETTINGS = {
  site: {
    title: "\u6211\u7684\u535A\u5BA2",
    name: "\u4F60\u7684\u540D\u5B57",
    tagline: "\u5199\u70B9\u4EE3\u7801\uFF0C\u8BB0\u70B9\u751F\u6D3B",
    avatar: "",
    bio: "\u8FD9\u91CC\u53EF\u4EE5\u5199\u4E00\u6BB5\u81EA\u6211\u4ECB\u7ECD\uFF1A\u6211\u662F\u8C01\u3001\u5728\u505A\u4EC0\u4E48\u3001\u559C\u6B22\u4EC0\u4E48\u3002\u652F\u6301\u591A\u6BB5\u6587\u5B57\uFF0C\u7528\u6362\u884C\u5206\u9694\u3002",
    location: "",
    email: "",
    socials: [],
    footer: "\xA9 {year} {name}. \u4FDD\u7559\u6240\u6709\u6743\u5229\u3002"
  },
  sponsor: {
    intro: "\u5982\u679C\u4F60\u89C9\u5F97\u8FD9\u91CC\u7684\u5185\u5BB9\u5BF9\u4F60\u6709\u5E2E\u52A9\uFF0C\u6B22\u8FCE\u652F\u6301\u8FD9\u4E2A\u5C0F\u7AD9\u3002",
    methods: [],
    thanks: ""
  }
};
async function ensureSchema(db) {
  if (schemaReady) return schemaReady;
  schemaReady = (async () => {
    await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      await db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)").bind(key, JSON.stringify(value)).run();
    }
  })().catch((err2) => {
    schemaReady = null;
    throw err2;
  });
  return schemaReady;
}
async function getSettings(db, key) {
  const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  if (!row) return DEFAULT_SETTINGS[key] ?? null;
  try {
    return { ...DEFAULT_SETTINGS[key] || {}, ...JSON.parse(row.value) };
  } catch {
    return DEFAULT_SETTINGS[key] ?? null;
  }
}
async function putSettings(db, key, value) {
  await db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(key, JSON.stringify(value ?? {})).run();
  return getSettings(db, key);
}
function rowToPost(row, { withContent = false } = {}) {
  if (!row) return null;
  const post = {
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    tags: safeJson(row.tags, []),
    cover: row.cover,
    draft: Boolean(row.draft),
    words: row.words,
    minutes: row.minutes,
    views: row.views,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
  if (withContent) {
    post.markdown = row.content_md;
    post.html = row.content_html;
    post.toc = safeJson(row.toc, []);
  }
  return post;
}
function safeJson(str, fallback) {
  try {
    const v = JSON.parse(str);
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

// app/auth.js
var COOKIE = "blog_session";
var MAX_AGE = 60 * 60 * 24 * 14;
var enc = new TextEncoder();
function b64url(buf) {
  let s = "";
  const bytes = new Uint8Array(buf);
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(str) {
  const s = str.replace(/-/g, "+").replace(/_/g, "/");
  return atob(s.padEnd(Math.ceil(s.length / 4) * 4, "="));
}
async function hmacKey(secret) {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function createSession(secret, payload = {}) {
  const body = { ...payload, exp: Date.now() + MAX_AGE * 1e3 };
  const data = b64url(enc.encode(JSON.stringify(body)));
  const sig = b64url(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(data)));
  return `${data}.${sig}`;
}
async function readSession(secret, token) {
  if (!token || !token.includes(".")) return null;
  const [data, sig] = token.split(".");
  const expected = b64url(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(data)));
  if (!safeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(b64urlDecode(data));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}
function getCookie(request, name = COOKIE) {
  const raw = request.headers.get("Cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}
function sessionCookie(token, { clear = false } = {}) {
  return `${COOKIE}=${clear ? "" : token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${clear ? 0 : MAX_AGE}`;
}
function safeEqual(a, b) {
  const x = String(a ?? "");
  const y = String(b ?? "");
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}
async function isAuthed(request, env) {
  const secret = env.SESSION_SECRET;
  if (!secret || secret.length < 32) return false;
  const payload = await readSession(secret, getCookie(request));
  return Boolean(payload && payload.admin === true);
}

// app/media.js
var MAX_IMAGE = 500 * 1024;
function imageType(bytes) {
  const a = new Uint8Array(bytes), match = (sig, off = 0) => sig.every((x, i) => a[i + off] === x);
  if (match([137, 80, 78, 71, 13, 10, 26, 10])) return "image/png";
  if (match([255, 216, 255])) return "image/jpeg";
  if (match([71, 73, 70, 56])) return "image/gif";
  if (match([82, 73, 70, 70]) && match([87, 69, 66, 80], 8)) return "image/webp";
  throw new Error("\u4EC5\u652F\u6301 PNG\u3001JPEG\u3001GIF\u3001WebP \u56FE\u7247");
}
var EXT = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };
function ghConfig(env) {
  const repo = env.GITHUB_MEDIA_REPO || "", branch = env.GITHUB_MEDIA_BRANCH || "main";
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) || !/^[A-Za-z0-9_.\/-]{1,120}$/.test(branch) || branch.includes("..") || !env.GITHUB_MEDIA_TOKEN) throw new Error("GitHub \u56FE\u7247\u5B58\u50A8\u672A\u914D\u7F6E\uFF0C\u8BF7\u68C0\u67E5\u4ED3\u5E93\u3001\u5206\u652F\u548C Secret");
  return { repo, branch };
}
function storageAvailable(env, provider) {
  if (provider === "d1") return true;
  if (provider === "r2") return !!env.MEDIA_BUCKET;
  if (provider === "github") {
    try {
      ghConfig(env);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
function githubUrl(repo, path, branch) {
  return `https://api.github.com/repos/${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(branch)}`;
}
function ghHeaders(env, accept = "application/vnd.github+json") {
  return { "Authorization": `Bearer ${env.GITHUB_MEDIA_TOKEN}`, "Accept": accept, "User-Agent": "chat-blog-media", "X-GitHub-Api-Version": "2022-11-28" };
}
function toBase64(a) {
  let s = "";
  for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192));
  return btoa(s);
}
async function storeImage(env, bytes) {
  const a = new Uint8Array(bytes);
  if (!a.length || a.length > MAX_IMAGE) throw new Error("\u5355\u5F20\u56FE\u7247\u4E0D\u80FD\u8D85\u8FC7 500 KB");
  const type = imageType(a), id = crypto.randomUUID(), key = `blog-media/${id}.${EXT[type]}`;
  const provider = (await getSettings(env.DB, "storage"))?.provider || "d1";
  if (!storageAvailable(env, provider)) throw new Error("\u6240\u9009\u56FE\u7247\u5B58\u50A8\u672A\u914D\u7F6E\uFF0C\u8BF7\u68C0\u67E5\u7ED1\u5B9A\u53CA\u5BC6\u94A5");
  if (provider === "d1") {
    await env.DB.prepare("INSERT INTO media (id,type,data) VALUES (?,?,?)").bind(id, type, Array.from(a)).run();
    return `/media/${id}`;
  }
  let repo = "", branch = "";
  if (provider === "r2") await env.MEDIA_BUCKET.put(key, a, { httpMetadata: { contentType: type } });
  else if (provider === "github") {
    ({ repo, branch } = ghConfig(env));
    const r = await fetch(githubUrl(repo, key, branch), { method: "PUT", redirect: "error", headers: { ...ghHeaders(env), "Content-Type": "application/json" }, body: JSON.stringify({ message: `Add blog image ${id}`, content: toBase64(a), branch }), signal: AbortSignal.timeout(15e3) });
    if (!r.ok) throw new Error(`GitHub \u56FE\u7247\u4E0A\u4F20\u5931\u8D25 (${r.status})\uFF0C\u8BF7\u68C0\u67E5\u6743\u9650\u3001\u5206\u652F\u548C\u9650\u989D`);
  } else throw new Error("\u672A\u77E5\u5B58\u50A8\u65B9\u5F0F");
  try {
    await env.DB.prepare("INSERT INTO media_locations(id,provider,type,repo,branch,path) VALUES(?,?,?,?,?,?)").bind(id, provider, type, repo, branch, key).run();
  } catch (e) {
    if (provider === "r2") await env.MEDIA_BUCKET.delete(key).catch(() => {
    });
    throw e;
  }
  return `/media/${id}`;
}
async function readImage(env, id) {
  const d = await env.DB.prepare("SELECT type,data FROM media WHERE id=?").bind(id).first();
  if (d) return { type: d.type, data: new Uint8Array(d.data) };
  const row = await env.DB.prepare("SELECT * FROM media_locations WHERE id=?").bind(id).first();
  if (!row) return null;
  let bytes;
  if (row.provider === "r2") {
    if (!env.MEDIA_BUCKET) throw new Error("R2 \u672A\u7ED1\u5B9A");
    const object = await env.MEDIA_BUCKET.get(row.path);
    if (!object) throw new Error("R2 \u56FE\u7247\u4E0D\u5B58\u5728");
    if (object.size > MAX_IMAGE) throw new Error("\u56FE\u7247\u8FC7\u5927");
    bytes = new Uint8Array(await object.arrayBuffer());
  } else if (row.provider === "github") {
    if (!env.GITHUB_MEDIA_TOKEN) throw new Error("GitHub token \u672A\u914D\u7F6E");
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(row.repo) || !/^blog-media\/[0-9a-f-]{36}\.(png|jpg|gif|webp)$/.test(row.path)) throw new Error("\u56FE\u7247\u8BB0\u5F55\u65E0\u6548");
    const r = await fetch(githubUrl(row.repo, row.path, row.branch), { headers: ghHeaders(env, "application/vnd.github.raw+json"), signal: AbortSignal.timeout(1e4), redirect: "error" });
    if (!r.ok) throw new Error("GitHub \u56FE\u7247\u4E0D\u53EF\u7528");
    if (Number(r.headers.get("content-length") || 0) > MAX_IMAGE) throw new Error("\u56FE\u7247\u8FC7\u5927");
    const reader = r.body.getReader(), chunks = [];
    let n = 0;
    while (true) {
      const x = await reader.read();
      if (x.done) break;
      n += x.value.length;
      if (n > MAX_IMAGE) {
        await reader.cancel();
        throw new Error("\u56FE\u7247\u8FC7\u5927");
      }
      chunks.push(x.value);
    }
    bytes = new Uint8Array(n);
    let pos = 0;
    for (const c of chunks) {
      bytes.set(c, pos);
      pos += c.length;
    }
  } else throw new Error("\u672A\u77E5\u56FE\u7247\u5B58\u50A8");
  if (imageType(bytes) !== row.type) throw new Error("\u56FE\u7247\u683C\u5F0F\u4E0D\u5339\u914D");
  return { type: row.type, data: bytes };
}

// app/zip.js
var SIG_EOCD = 101010256;
var SIG_CEN = 33639248;
var SIG_LOC = 67324752;
var utf8 = new TextDecoder("utf-8");
async function unzip(buffer, limits = {}) {
  const maxFiles = limits.maxFiles ?? 20, maxFile = limits.maxFile ?? 1024 * 1024, maxTotal = limits.maxTotal ?? 10 * 1024 * 1024;
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let eocd = -1;
  const minPos = Math.max(0, bytes.length - 66e3);
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === SIG_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("\u4E0D\u662F\u6709\u6548\u7684 zip \u6587\u4EF6\uFF08\u627E\u4E0D\u5230\u76EE\u5F55\u7ED3\u5C3E\u6807\u8BB0\uFF09");
  const count = view.getUint16(eocd + 10, true);
  if (count > maxFiles) throw new Error("\u538B\u7F29\u5305\u6587\u4EF6\u6570\u91CF\u8FC7\u591A");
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
    if (rawSize > maxFile || totalRaw > maxTotal) throw new Error("\u538B\u7F29\u5305\u89E3\u538B\u540E\u8FC7\u5927\uFF08\u5355\u6587\u4EF6 1 MB\u3001\u603B\u8BA1 10 MB\uFF09");
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const nameBytes = bytes.subarray(offset + 46, offset + 46 + nameLen);
    const name = utf8.decode(nameBytes);
    offset += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;
    if (/(^|\/)(__MACOSX|\.DS_Store|\.git)(\/|$)/.test(name)) continue;
    if ((flags & 1) === 1) continue;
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
      continue;
    }
    if (data.byteLength !== rawSize) throw new Error("\u538B\u7F29\u5305\u6587\u4EF6\u5927\u5C0F\u4E0D\u5339\u914D");
    entries.push({ path: normalizePath(name), name, data, size: rawSize || data.length });
  }
  return entries;
}
async function inflateRaw(raw, maxFile) {
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxFile) throw new Error("\u89E3\u538B\u6587\u4EF6\u8D85\u8FC7 1 MB");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {
    });
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
function normalizePath(p) {
  return String(p).replace(/\\/g, "/").replace(/^\.?\//, "").replace(/\/{2,}/g, "/");
}
var IMAGE_EXT = /* @__PURE__ */ new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp", "ico"]);
function extOf(path) {
  const m = String(path).match(/\.([A-Za-z0-9]+)$/);
  return m ? m[1].toLowerCase() : "";
}
function isImage(path) {
  return IMAGE_EXT.has(extOf(path));
}
function isMarkdown(path) {
  return ["md", "markdown"].includes(extOf(path));
}
function resolveRelative(baseDir, ref, allPaths) {
  const clean = String(ref).split("#")[0].split("?")[0];
  const stack = baseDir ? baseDir.split("/").filter(Boolean) : [];
  for (const seg of clean.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") stack.pop();
    else stack.push(seg);
  }
  const direct = stack.join("/");
  if (allPaths.has(direct)) return direct;
  const lower = direct.toLowerCase();
  for (const p of allPaths) if (p.toLowerCase() === lower) return p;
  const base = stack[stack.length - 1];
  if (base) {
    for (const p of allPaths) if (p.split("/").pop() === base) return p;
    for (const p of allPaths) if (p.split("/").pop().toLowerCase() === base.toLowerCase()) return p;
  }
  return null;
}
function slugify(input, fallback = "post") {
  const s = String(input || "").trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/[^\p{L}\p{N}\-.]/gu, "").replace(/-{2,}/g, "-").replace(/^[-.]+|[-.]+$/g, "");
  return s || `${fallback}-${Date.now().toString(36)}`;
}

// node_modules/marked/lib/marked.esm.js
function _getDefaults() {
  return {
    async: false,
    breaks: false,
    extensions: null,
    gfm: true,
    hooks: null,
    pedantic: false,
    renderer: null,
    silent: false,
    tokenizer: null,
    walkTokens: null
  };
}
var _defaults = _getDefaults();
function changeDefaults(newDefaults) {
  _defaults = newDefaults;
}
var noopTest = { exec: () => null };
function edit(regex, opt = "") {
  let source = typeof regex === "string" ? regex : regex.source;
  const obj = {
    replace: (name, val) => {
      let valSource = typeof val === "string" ? val : val.source;
      valSource = valSource.replace(other.caret, "$1");
      source = source.replace(name, valSource);
      return obj;
    },
    getRegex: () => {
      return new RegExp(source, opt);
    }
  };
  return obj;
}
var other = {
  codeRemoveIndent: /^(?: {1,4}| {0,3}\t)/gm,
  outputLinkReplace: /\\([\[\]])/g,
  indentCodeCompensation: /^(\s+)(?:```)/,
  beginningSpace: /^\s+/,
  endingHash: /#$/,
  startingSpaceChar: /^ /,
  endingSpaceChar: / $/,
  nonSpaceChar: /[^ ]/,
  newLineCharGlobal: /\n/g,
  tabCharGlobal: /\t/g,
  multipleSpaceGlobal: /\s+/g,
  blankLine: /^[ \t]*$/,
  doubleBlankLine: /\n[ \t]*\n[ \t]*$/,
  blockquoteStart: /^ {0,3}>/,
  blockquoteSetextReplace: /\n {0,3}((?:=+|-+) *)(?=\n|$)/g,
  blockquoteSetextReplace2: /^ {0,3}>[ \t]?/gm,
  listReplaceTabs: /^\t+/,
  listReplaceNesting: /^ {1,4}(?=( {4})*[^ ])/g,
  listIsTask: /^\[[ xX]\] /,
  listReplaceTask: /^\[[ xX]\] +/,
  anyLine: /\n.*\n/,
  hrefBrackets: /^<(.*)>$/,
  tableDelimiter: /[:|]/,
  tableAlignChars: /^\||\| *$/g,
  tableRowBlankLine: /\n[ \t]*$/,
  tableAlignRight: /^ *-+: *$/,
  tableAlignCenter: /^ *:-+: *$/,
  tableAlignLeft: /^ *:-+ *$/,
  startATag: /^<a /i,
  endATag: /^<\/a>/i,
  startPreScriptTag: /^<(pre|code|kbd|script)(\s|>)/i,
  endPreScriptTag: /^<\/(pre|code|kbd|script)(\s|>)/i,
  startAngleBracket: /^</,
  endAngleBracket: />$/,
  pedanticHrefTitle: /^([^'"]*[^\s])\s+(['"])(.*)\2/,
  unicodeAlphaNumeric: /[\p{L}\p{N}]/u,
  escapeTest: /[&<>"']/,
  escapeReplace: /[&<>"']/g,
  escapeTestNoEncode: /[<>"']|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/,
  escapeReplaceNoEncode: /[<>"']|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/g,
  unescapeTest: /&(#(?:\d+)|(?:#x[0-9A-Fa-f]+)|(?:\w+));?/ig,
  caret: /(^|[^\[])\^/g,
  percentDecode: /%25/g,
  findPipe: /\|/g,
  splitPipe: / \|/,
  slashPipe: /\\\|/g,
  carriageReturn: /\r\n|\r/g,
  spaceLine: /^ +$/gm,
  notSpaceStart: /^\S*/,
  endingNewline: /\n$/,
  listItemRegex: (bull) => new RegExp(`^( {0,3}${bull})((?:[	 ][^\\n]*)?(?:\\n|$))`),
  nextBulletRegex: (indent) => new RegExp(`^ {0,${Math.min(3, indent - 1)}}(?:[*+-]|\\d{1,9}[.)])((?:[ 	][^\\n]*)?(?:\\n|$))`),
  hrRegex: (indent) => new RegExp(`^ {0,${Math.min(3, indent - 1)}}((?:- *){3,}|(?:_ *){3,}|(?:\\* *){3,})(?:\\n+|$)`),
  fencesBeginRegex: (indent) => new RegExp(`^ {0,${Math.min(3, indent - 1)}}(?:\`\`\`|~~~)`),
  headingBeginRegex: (indent) => new RegExp(`^ {0,${Math.min(3, indent - 1)}}#`),
  htmlBeginRegex: (indent) => new RegExp(`^ {0,${Math.min(3, indent - 1)}}<(?:[a-z].*>|!--)`, "i")
};
var newline = /^(?:[ \t]*(?:\n|$))+/;
var blockCode = /^((?: {4}| {0,3}\t)[^\n]+(?:\n(?:[ \t]*(?:\n|$))*)?)+/;
var fences = /^ {0,3}(`{3,}(?=[^`\n]*(?:\n|$))|~{3,})([^\n]*)(?:\n|$)(?:|([\s\S]*?)(?:\n|$))(?: {0,3}\1[~`]* *(?=\n|$)|$)/;
var hr = /^ {0,3}((?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n+|$)/;
var heading = /^ {0,3}(#{1,6})(?=\s|$)(.*)(?:\n+|$)/;
var bullet = /(?:[*+-]|\d{1,9}[.)])/;
var lheadingCore = /^(?!bull |blockCode|fences|blockquote|heading|html|table)((?:.|\n(?!\s*?\n|bull |blockCode|fences|blockquote|heading|html|table))+?)\n {0,3}(=+|-+) *(?:\n+|$)/;
var lheading = edit(lheadingCore).replace(/bull/g, bullet).replace(/blockCode/g, /(?: {4}| {0,3}\t)/).replace(/fences/g, / {0,3}(?:`{3,}|~{3,})/).replace(/blockquote/g, / {0,3}>/).replace(/heading/g, / {0,3}#{1,6}/).replace(/html/g, / {0,3}<[^\n>]+>\n/).replace(/\|table/g, "").getRegex();
var lheadingGfm = edit(lheadingCore).replace(/bull/g, bullet).replace(/blockCode/g, /(?: {4}| {0,3}\t)/).replace(/fences/g, / {0,3}(?:`{3,}|~{3,})/).replace(/blockquote/g, / {0,3}>/).replace(/heading/g, / {0,3}#{1,6}/).replace(/html/g, / {0,3}<[^\n>]+>\n/).replace(/table/g, / {0,3}\|?(?:[:\- ]*\|)+[\:\- ]*\n/).getRegex();
var _paragraph = /^([^\n]+(?:\n(?!hr|heading|lheading|blockquote|fences|list|html|table| +\n)[^\n]+)*)/;
var blockText = /^[^\n]+/;
var _blockLabel = /(?!\s*\])(?:\\.|[^\[\]\\])+/;
var def = edit(/^ {0,3}\[(label)\]: *(?:\n[ \t]*)?([^<\s][^\s]*|<.*?>)(?:(?: +(?:\n[ \t]*)?| *\n[ \t]*)(title))? *(?:\n+|$)/).replace("label", _blockLabel).replace("title", /(?:"(?:\\"?|[^"\\])*"|'[^'\n]*(?:\n[^'\n]+)*\n?'|\([^()]*\))/).getRegex();
var list = edit(/^( {0,3}bull)([ \t][^\n]+?)?(?:\n|$)/).replace(/bull/g, bullet).getRegex();
var _tag = "address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|meta|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul";
var _comment = /<!--(?:-?>|[\s\S]*?(?:-->|$))/;
var html = edit(
  "^ {0,3}(?:<(script|pre|style|textarea)[\\s>][\\s\\S]*?(?:</\\1>[^\\n]*\\n+|$)|comment[^\\n]*(\\n+|$)|<\\?[\\s\\S]*?(?:\\?>\\n*|$)|<![A-Z][\\s\\S]*?(?:>\\n*|$)|<!\\[CDATA\\[[\\s\\S]*?(?:\\]\\]>\\n*|$)|</?(tag)(?: +|\\n|/?>)[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$)|<(?!script|pre|style|textarea)([a-z][\\w-]*)(?:attribute)*? */?>(?=[ \\t]*(?:\\n|$))[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$)|</(?!script|pre|style|textarea)[a-z][\\w-]*\\s*>(?=[ \\t]*(?:\\n|$))[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$))",
  "i"
).replace("comment", _comment).replace("tag", _tag).replace("attribute", / +[a-zA-Z:_][\w.:-]*(?: *= *"[^"\n]*"| *= *'[^'\n]*'| *= *[^\s"'=<>`]+)?/).getRegex();
var paragraph = edit(_paragraph).replace("hr", hr).replace("heading", " {0,3}#{1,6}(?:\\s|$)").replace("|lheading", "").replace("|table", "").replace("blockquote", " {0,3}>").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*\\n)|~{3,})[^\\n]*\\n").replace("list", " {0,3}(?:[*+-]|1[.)]) ").replace("html", "</?(?:tag)(?: +|\\n|/?>)|<(?:script|pre|style|textarea|!--)").replace("tag", _tag).getRegex();
var blockquote = edit(/^( {0,3}> ?(paragraph|[^\n]*)(?:\n|$))+/).replace("paragraph", paragraph).getRegex();
var blockNormal = {
  blockquote,
  code: blockCode,
  def,
  fences,
  heading,
  hr,
  html,
  lheading,
  list,
  newline,
  paragraph,
  table: noopTest,
  text: blockText
};
var gfmTable = edit(
  "^ *([^\\n ].*)\\n {0,3}((?:\\| *)?:?-+:? *(?:\\| *:?-+:? *)*(?:\\| *)?)(?:\\n((?:(?! *\\n|hr|heading|blockquote|code|fences|list|html).*(?:\\n|$))*)\\n*|$)"
).replace("hr", hr).replace("heading", " {0,3}#{1,6}(?:\\s|$)").replace("blockquote", " {0,3}>").replace("code", "(?: {4}| {0,3}	)[^\\n]").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*\\n)|~{3,})[^\\n]*\\n").replace("list", " {0,3}(?:[*+-]|1[.)]) ").replace("html", "</?(?:tag)(?: +|\\n|/?>)|<(?:script|pre|style|textarea|!--)").replace("tag", _tag).getRegex();
var blockGfm = {
  ...blockNormal,
  lheading: lheadingGfm,
  table: gfmTable,
  paragraph: edit(_paragraph).replace("hr", hr).replace("heading", " {0,3}#{1,6}(?:\\s|$)").replace("|lheading", "").replace("table", gfmTable).replace("blockquote", " {0,3}>").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*\\n)|~{3,})[^\\n]*\\n").replace("list", " {0,3}(?:[*+-]|1[.)]) ").replace("html", "</?(?:tag)(?: +|\\n|/?>)|<(?:script|pre|style|textarea|!--)").replace("tag", _tag).getRegex()
};
var blockPedantic = {
  ...blockNormal,
  html: edit(
    `^ *(?:comment *(?:\\n|\\s*$)|<(tag)[\\s\\S]+?</\\1> *(?:\\n{2,}|\\s*$)|<tag(?:"[^"]*"|'[^']*'|\\s[^'"/>\\s]*)*?/?> *(?:\\n{2,}|\\s*$))`
  ).replace("comment", _comment).replace(/tag/g, "(?!(?:a|em|strong|small|s|cite|q|dfn|abbr|data|time|code|var|samp|kbd|sub|sup|i|b|u|mark|ruby|rt|rp|bdi|bdo|span|br|wbr|ins|del|img)\\b)\\w+(?!:|[^\\w\\s@]*@)\\b").getRegex(),
  def: /^ *\[([^\]]+)\]: *<?([^\s>]+)>?(?: +(["(][^\n]+[")]))? *(?:\n+|$)/,
  heading: /^(#{1,6})(.*)(?:\n+|$)/,
  fences: noopTest,
  // fences not supported
  lheading: /^(.+?)\n {0,3}(=+|-+) *(?:\n+|$)/,
  paragraph: edit(_paragraph).replace("hr", hr).replace("heading", " *#{1,6} *[^\n]").replace("lheading", lheading).replace("|table", "").replace("blockquote", " {0,3}>").replace("|fences", "").replace("|list", "").replace("|html", "").replace("|tag", "").getRegex()
};
var escape = /^\\([!"#$%&'()*+,\-./:;<=>?@\[\]\\^_`{|}~])/;
var inlineCode = /^(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/;
var br = /^( {2,}|\\)\n(?!\s*$)/;
var inlineText = /^(`+|[^`])(?:(?= {2,}\n)|[\s\S]*?(?:(?=[\\<!\[`*_]|\b_|$)|[^ ](?= {2,}\n)))/;
var _punctuation = /[\p{P}\p{S}]/u;
var _punctuationOrSpace = /[\s\p{P}\p{S}]/u;
var _notPunctuationOrSpace = /[^\s\p{P}\p{S}]/u;
var punctuation = edit(/^((?![*_])punctSpace)/, "u").replace(/punctSpace/g, _punctuationOrSpace).getRegex();
var _punctuationGfmStrongEm = /(?!~)[\p{P}\p{S}]/u;
var _punctuationOrSpaceGfmStrongEm = /(?!~)[\s\p{P}\p{S}]/u;
var _notPunctuationOrSpaceGfmStrongEm = /(?:[^\s\p{P}\p{S}]|~)/u;
var blockSkip = /\[[^[\]]*?\]\((?:\\.|[^\\\(\)]|\((?:\\.|[^\\\(\)])*\))*\)|`[^`]*?`|<[^<>]*?>/g;
var emStrongLDelimCore = /^(?:\*+(?:((?!\*)punct)|[^\s*]))|^_+(?:((?!_)punct)|([^\s_]))/;
var emStrongLDelim = edit(emStrongLDelimCore, "u").replace(/punct/g, _punctuation).getRegex();
var emStrongLDelimGfm = edit(emStrongLDelimCore, "u").replace(/punct/g, _punctuationGfmStrongEm).getRegex();
var emStrongRDelimAstCore = "^[^_*]*?__[^_*]*?\\*[^_*]*?(?=__)|[^*]+(?=[^*])|(?!\\*)punct(\\*+)(?=[\\s]|$)|notPunctSpace(\\*+)(?!\\*)(?=punctSpace|$)|(?!\\*)punctSpace(\\*+)(?=notPunctSpace)|[\\s](\\*+)(?!\\*)(?=punct)|(?!\\*)punct(\\*+)(?!\\*)(?=punct)|notPunctSpace(\\*+)(?=notPunctSpace)";
var emStrongRDelimAst = edit(emStrongRDelimAstCore, "gu").replace(/notPunctSpace/g, _notPunctuationOrSpace).replace(/punctSpace/g, _punctuationOrSpace).replace(/punct/g, _punctuation).getRegex();
var emStrongRDelimAstGfm = edit(emStrongRDelimAstCore, "gu").replace(/notPunctSpace/g, _notPunctuationOrSpaceGfmStrongEm).replace(/punctSpace/g, _punctuationOrSpaceGfmStrongEm).replace(/punct/g, _punctuationGfmStrongEm).getRegex();
var emStrongRDelimUnd = edit(
  "^[^_*]*?\\*\\*[^_*]*?_[^_*]*?(?=\\*\\*)|[^_]+(?=[^_])|(?!_)punct(_+)(?=[\\s]|$)|notPunctSpace(_+)(?!_)(?=punctSpace|$)|(?!_)punctSpace(_+)(?=notPunctSpace)|[\\s](_+)(?!_)(?=punct)|(?!_)punct(_+)(?!_)(?=punct)",
  "gu"
).replace(/notPunctSpace/g, _notPunctuationOrSpace).replace(/punctSpace/g, _punctuationOrSpace).replace(/punct/g, _punctuation).getRegex();
var anyPunctuation = edit(/\\(punct)/, "gu").replace(/punct/g, _punctuation).getRegex();
var autolink = edit(/^<(scheme:[^\s\x00-\x1f<>]*|email)>/).replace("scheme", /[a-zA-Z][a-zA-Z0-9+.-]{1,31}/).replace("email", /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+(@)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+(?![-_])/).getRegex();
var _inlineComment = edit(_comment).replace("(?:-->|$)", "-->").getRegex();
var tag = edit(
  "^comment|^</[a-zA-Z][\\w:-]*\\s*>|^<[a-zA-Z][\\w-]*(?:attribute)*?\\s*/?>|^<\\?[\\s\\S]*?\\?>|^<![a-zA-Z]+\\s[\\s\\S]*?>|^<!\\[CDATA\\[[\\s\\S]*?\\]\\]>"
).replace("comment", _inlineComment).replace("attribute", /\s+[a-zA-Z:_][\w.:-]*(?:\s*=\s*"[^"]*"|\s*=\s*'[^']*'|\s*=\s*[^\s"'=<>`]+)?/).getRegex();
var _inlineLabel = /(?:\[(?:\\.|[^\[\]\\])*\]|\\.|`[^`]*`|[^\[\]\\`])*?/;
var link = edit(/^!?\[(label)\]\(\s*(href)(?:(?:[ \t]*(?:\n[ \t]*)?)(title))?\s*\)/).replace("label", _inlineLabel).replace("href", /<(?:\\.|[^\n<>\\])+>|[^ \t\n\x00-\x1f]*/).replace("title", /"(?:\\"?|[^"\\])*"|'(?:\\'?|[^'\\])*'|\((?:\\\)?|[^)\\])*\)/).getRegex();
var reflink = edit(/^!?\[(label)\]\[(ref)\]/).replace("label", _inlineLabel).replace("ref", _blockLabel).getRegex();
var nolink = edit(/^!?\[(ref)\](?:\[\])?/).replace("ref", _blockLabel).getRegex();
var reflinkSearch = edit("reflink|nolink(?!\\()", "g").replace("reflink", reflink).replace("nolink", nolink).getRegex();
var inlineNormal = {
  _backpedal: noopTest,
  // only used for GFM url
  anyPunctuation,
  autolink,
  blockSkip,
  br,
  code: inlineCode,
  del: noopTest,
  emStrongLDelim,
  emStrongRDelimAst,
  emStrongRDelimUnd,
  escape,
  link,
  nolink,
  punctuation,
  reflink,
  reflinkSearch,
  tag,
  text: inlineText,
  url: noopTest
};
var inlinePedantic = {
  ...inlineNormal,
  link: edit(/^!?\[(label)\]\((.*?)\)/).replace("label", _inlineLabel).getRegex(),
  reflink: edit(/^!?\[(label)\]\s*\[([^\]]*)\]/).replace("label", _inlineLabel).getRegex()
};
var inlineGfm = {
  ...inlineNormal,
  emStrongRDelimAst: emStrongRDelimAstGfm,
  emStrongLDelim: emStrongLDelimGfm,
  url: edit(/^((?:ftp|https?):\/\/|www\.)(?:[a-zA-Z0-9\-]+\.?)+[^\s<]*|^email/, "i").replace("email", /[A-Za-z0-9._+-]+(@)[a-zA-Z0-9-_]+(?:\.[a-zA-Z0-9-_]*[a-zA-Z0-9])+(?![-_])/).getRegex(),
  _backpedal: /(?:[^?!.,:;*_'"~()&]+|\([^)]*\)|&(?![a-zA-Z0-9]+;$)|[?!.,:;*_'"~)]+(?!$))+/,
  del: /^(~~?)(?=[^\s~])((?:\\.|[^\\])*?(?:\\.|[^\s~\\]))\1(?=[^~]|$)/,
  text: /^([`~]+|[^`~])(?:(?= {2,}\n)|(?=[a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-]+@)|[\s\S]*?(?:(?=[\\<!\[`*~_]|\b_|https?:\/\/|ftp:\/\/|www\.|$)|[^ ](?= {2,}\n)|[^a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-](?=[a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-]+@)))/
};
var inlineBreaks = {
  ...inlineGfm,
  br: edit(br).replace("{2,}", "*").getRegex(),
  text: edit(inlineGfm.text).replace("\\b_", "\\b_| {2,}\\n").replace(/\{2,\}/g, "*").getRegex()
};
var block = {
  normal: blockNormal,
  gfm: blockGfm,
  pedantic: blockPedantic
};
var inline = {
  normal: inlineNormal,
  gfm: inlineGfm,
  breaks: inlineBreaks,
  pedantic: inlinePedantic
};
var escapeReplacements = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};
var getEscapeReplacement = (ch) => escapeReplacements[ch];
function escape2(html2, encode) {
  if (encode) {
    if (other.escapeTest.test(html2)) {
      return html2.replace(other.escapeReplace, getEscapeReplacement);
    }
  } else {
    if (other.escapeTestNoEncode.test(html2)) {
      return html2.replace(other.escapeReplaceNoEncode, getEscapeReplacement);
    }
  }
  return html2;
}
function cleanUrl(href) {
  try {
    href = encodeURI(href).replace(other.percentDecode, "%");
  } catch {
    return null;
  }
  return href;
}
function splitCells(tableRow, count) {
  const row = tableRow.replace(other.findPipe, (match, offset, str) => {
    let escaped = false;
    let curr = offset;
    while (--curr >= 0 && str[curr] === "\\") escaped = !escaped;
    if (escaped) {
      return "|";
    } else {
      return " |";
    }
  }), cells = row.split(other.splitPipe);
  let i = 0;
  if (!cells[0].trim()) {
    cells.shift();
  }
  if (cells.length > 0 && !cells.at(-1)?.trim()) {
    cells.pop();
  }
  if (count) {
    if (cells.length > count) {
      cells.splice(count);
    } else {
      while (cells.length < count) cells.push("");
    }
  }
  for (; i < cells.length; i++) {
    cells[i] = cells[i].trim().replace(other.slashPipe, "|");
  }
  return cells;
}
function rtrim(str, c, invert) {
  const l = str.length;
  if (l === 0) {
    return "";
  }
  let suffLen = 0;
  while (suffLen < l) {
    const currChar = str.charAt(l - suffLen - 1);
    if (currChar === c && !invert) {
      suffLen++;
    } else if (currChar !== c && invert) {
      suffLen++;
    } else {
      break;
    }
  }
  return str.slice(0, l - suffLen);
}
function findClosingBracket(str, b) {
  if (str.indexOf(b[1]) === -1) {
    return -1;
  }
  let level = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === "\\") {
      i++;
    } else if (str[i] === b[0]) {
      level++;
    } else if (str[i] === b[1]) {
      level--;
      if (level < 0) {
        return i;
      }
    }
  }
  if (level > 0) {
    return -2;
  }
  return -1;
}
function outputLink(cap, link2, raw, lexer2, rules) {
  const href = link2.href;
  const title = link2.title || null;
  const text = cap[1].replace(rules.other.outputLinkReplace, "$1");
  lexer2.state.inLink = true;
  const token = {
    type: cap[0].charAt(0) === "!" ? "image" : "link",
    raw,
    href,
    title,
    text,
    tokens: lexer2.inlineTokens(text)
  };
  lexer2.state.inLink = false;
  return token;
}
function indentCodeCompensation(raw, text, rules) {
  const matchIndentToCode = raw.match(rules.other.indentCodeCompensation);
  if (matchIndentToCode === null) {
    return text;
  }
  const indentToCode = matchIndentToCode[1];
  return text.split("\n").map((node) => {
    const matchIndentInNode = node.match(rules.other.beginningSpace);
    if (matchIndentInNode === null) {
      return node;
    }
    const [indentInNode] = matchIndentInNode;
    if (indentInNode.length >= indentToCode.length) {
      return node.slice(indentToCode.length);
    }
    return node;
  }).join("\n");
}
var _Tokenizer = class {
  options;
  rules;
  // set by the lexer
  lexer;
  // set by the lexer
  constructor(options2) {
    this.options = options2 || _defaults;
  }
  space(src) {
    const cap = this.rules.block.newline.exec(src);
    if (cap && cap[0].length > 0) {
      return {
        type: "space",
        raw: cap[0]
      };
    }
  }
  code(src) {
    const cap = this.rules.block.code.exec(src);
    if (cap) {
      const text = cap[0].replace(this.rules.other.codeRemoveIndent, "");
      return {
        type: "code",
        raw: cap[0],
        codeBlockStyle: "indented",
        text: !this.options.pedantic ? rtrim(text, "\n") : text
      };
    }
  }
  fences(src) {
    const cap = this.rules.block.fences.exec(src);
    if (cap) {
      const raw = cap[0];
      const text = indentCodeCompensation(raw, cap[3] || "", this.rules);
      return {
        type: "code",
        raw,
        lang: cap[2] ? cap[2].trim().replace(this.rules.inline.anyPunctuation, "$1") : cap[2],
        text
      };
    }
  }
  heading(src) {
    const cap = this.rules.block.heading.exec(src);
    if (cap) {
      let text = cap[2].trim();
      if (this.rules.other.endingHash.test(text)) {
        const trimmed = rtrim(text, "#");
        if (this.options.pedantic) {
          text = trimmed.trim();
        } else if (!trimmed || this.rules.other.endingSpaceChar.test(trimmed)) {
          text = trimmed.trim();
        }
      }
      return {
        type: "heading",
        raw: cap[0],
        depth: cap[1].length,
        text,
        tokens: this.lexer.inline(text)
      };
    }
  }
  hr(src) {
    const cap = this.rules.block.hr.exec(src);
    if (cap) {
      return {
        type: "hr",
        raw: rtrim(cap[0], "\n")
      };
    }
  }
  blockquote(src) {
    const cap = this.rules.block.blockquote.exec(src);
    if (cap) {
      let lines = rtrim(cap[0], "\n").split("\n");
      let raw = "";
      let text = "";
      const tokens = [];
      while (lines.length > 0) {
        let inBlockquote = false;
        const currentLines = [];
        let i;
        for (i = 0; i < lines.length; i++) {
          if (this.rules.other.blockquoteStart.test(lines[i])) {
            currentLines.push(lines[i]);
            inBlockquote = true;
          } else if (!inBlockquote) {
            currentLines.push(lines[i]);
          } else {
            break;
          }
        }
        lines = lines.slice(i);
        const currentRaw = currentLines.join("\n");
        const currentText = currentRaw.replace(this.rules.other.blockquoteSetextReplace, "\n    $1").replace(this.rules.other.blockquoteSetextReplace2, "");
        raw = raw ? `${raw}
${currentRaw}` : currentRaw;
        text = text ? `${text}
${currentText}` : currentText;
        const top = this.lexer.state.top;
        this.lexer.state.top = true;
        this.lexer.blockTokens(currentText, tokens, true);
        this.lexer.state.top = top;
        if (lines.length === 0) {
          break;
        }
        const lastToken = tokens.at(-1);
        if (lastToken?.type === "code") {
          break;
        } else if (lastToken?.type === "blockquote") {
          const oldToken = lastToken;
          const newText = oldToken.raw + "\n" + lines.join("\n");
          const newToken = this.blockquote(newText);
          tokens[tokens.length - 1] = newToken;
          raw = raw.substring(0, raw.length - oldToken.raw.length) + newToken.raw;
          text = text.substring(0, text.length - oldToken.text.length) + newToken.text;
          break;
        } else if (lastToken?.type === "list") {
          const oldToken = lastToken;
          const newText = oldToken.raw + "\n" + lines.join("\n");
          const newToken = this.list(newText);
          tokens[tokens.length - 1] = newToken;
          raw = raw.substring(0, raw.length - lastToken.raw.length) + newToken.raw;
          text = text.substring(0, text.length - oldToken.raw.length) + newToken.raw;
          lines = newText.substring(tokens.at(-1).raw.length).split("\n");
          continue;
        }
      }
      return {
        type: "blockquote",
        raw,
        tokens,
        text
      };
    }
  }
  list(src) {
    let cap = this.rules.block.list.exec(src);
    if (cap) {
      let bull = cap[1].trim();
      const isordered = bull.length > 1;
      const list2 = {
        type: "list",
        raw: "",
        ordered: isordered,
        start: isordered ? +bull.slice(0, -1) : "",
        loose: false,
        items: []
      };
      bull = isordered ? `\\d{1,9}\\${bull.slice(-1)}` : `\\${bull}`;
      if (this.options.pedantic) {
        bull = isordered ? bull : "[*+-]";
      }
      const itemRegex = this.rules.other.listItemRegex(bull);
      let endsWithBlankLine = false;
      while (src) {
        let endEarly = false;
        let raw = "";
        let itemContents = "";
        if (!(cap = itemRegex.exec(src))) {
          break;
        }
        if (this.rules.block.hr.test(src)) {
          break;
        }
        raw = cap[0];
        src = src.substring(raw.length);
        let line = cap[2].split("\n", 1)[0].replace(this.rules.other.listReplaceTabs, (t) => " ".repeat(3 * t.length));
        let nextLine = src.split("\n", 1)[0];
        let blankLine = !line.trim();
        let indent = 0;
        if (this.options.pedantic) {
          indent = 2;
          itemContents = line.trimStart();
        } else if (blankLine) {
          indent = cap[1].length + 1;
        } else {
          indent = cap[2].search(this.rules.other.nonSpaceChar);
          indent = indent > 4 ? 1 : indent;
          itemContents = line.slice(indent);
          indent += cap[1].length;
        }
        if (blankLine && this.rules.other.blankLine.test(nextLine)) {
          raw += nextLine + "\n";
          src = src.substring(nextLine.length + 1);
          endEarly = true;
        }
        if (!endEarly) {
          const nextBulletRegex = this.rules.other.nextBulletRegex(indent);
          const hrRegex = this.rules.other.hrRegex(indent);
          const fencesBeginRegex = this.rules.other.fencesBeginRegex(indent);
          const headingBeginRegex = this.rules.other.headingBeginRegex(indent);
          const htmlBeginRegex = this.rules.other.htmlBeginRegex(indent);
          while (src) {
            const rawLine = src.split("\n", 1)[0];
            let nextLineWithoutTabs;
            nextLine = rawLine;
            if (this.options.pedantic) {
              nextLine = nextLine.replace(this.rules.other.listReplaceNesting, "  ");
              nextLineWithoutTabs = nextLine;
            } else {
              nextLineWithoutTabs = nextLine.replace(this.rules.other.tabCharGlobal, "    ");
            }
            if (fencesBeginRegex.test(nextLine)) {
              break;
            }
            if (headingBeginRegex.test(nextLine)) {
              break;
            }
            if (htmlBeginRegex.test(nextLine)) {
              break;
            }
            if (nextBulletRegex.test(nextLine)) {
              break;
            }
            if (hrRegex.test(nextLine)) {
              break;
            }
            if (nextLineWithoutTabs.search(this.rules.other.nonSpaceChar) >= indent || !nextLine.trim()) {
              itemContents += "\n" + nextLineWithoutTabs.slice(indent);
            } else {
              if (blankLine) {
                break;
              }
              if (line.replace(this.rules.other.tabCharGlobal, "    ").search(this.rules.other.nonSpaceChar) >= 4) {
                break;
              }
              if (fencesBeginRegex.test(line)) {
                break;
              }
              if (headingBeginRegex.test(line)) {
                break;
              }
              if (hrRegex.test(line)) {
                break;
              }
              itemContents += "\n" + nextLine;
            }
            if (!blankLine && !nextLine.trim()) {
              blankLine = true;
            }
            raw += rawLine + "\n";
            src = src.substring(rawLine.length + 1);
            line = nextLineWithoutTabs.slice(indent);
          }
        }
        if (!list2.loose) {
          if (endsWithBlankLine) {
            list2.loose = true;
          } else if (this.rules.other.doubleBlankLine.test(raw)) {
            endsWithBlankLine = true;
          }
        }
        let istask = null;
        let ischecked;
        if (this.options.gfm) {
          istask = this.rules.other.listIsTask.exec(itemContents);
          if (istask) {
            ischecked = istask[0] !== "[ ] ";
            itemContents = itemContents.replace(this.rules.other.listReplaceTask, "");
          }
        }
        list2.items.push({
          type: "list_item",
          raw,
          task: !!istask,
          checked: ischecked,
          loose: false,
          text: itemContents,
          tokens: []
        });
        list2.raw += raw;
      }
      const lastItem = list2.items.at(-1);
      if (lastItem) {
        lastItem.raw = lastItem.raw.trimEnd();
        lastItem.text = lastItem.text.trimEnd();
      } else {
        return;
      }
      list2.raw = list2.raw.trimEnd();
      for (let i = 0; i < list2.items.length; i++) {
        this.lexer.state.top = false;
        list2.items[i].tokens = this.lexer.blockTokens(list2.items[i].text, []);
        if (!list2.loose) {
          const spacers = list2.items[i].tokens.filter((t) => t.type === "space");
          const hasMultipleLineBreaks = spacers.length > 0 && spacers.some((t) => this.rules.other.anyLine.test(t.raw));
          list2.loose = hasMultipleLineBreaks;
        }
      }
      if (list2.loose) {
        for (let i = 0; i < list2.items.length; i++) {
          list2.items[i].loose = true;
        }
      }
      return list2;
    }
  }
  html(src) {
    const cap = this.rules.block.html.exec(src);
    if (cap) {
      const token = {
        type: "html",
        block: true,
        raw: cap[0],
        pre: cap[1] === "pre" || cap[1] === "script" || cap[1] === "style",
        text: cap[0]
      };
      return token;
    }
  }
  def(src) {
    const cap = this.rules.block.def.exec(src);
    if (cap) {
      const tag2 = cap[1].toLowerCase().replace(this.rules.other.multipleSpaceGlobal, " ");
      const href = cap[2] ? cap[2].replace(this.rules.other.hrefBrackets, "$1").replace(this.rules.inline.anyPunctuation, "$1") : "";
      const title = cap[3] ? cap[3].substring(1, cap[3].length - 1).replace(this.rules.inline.anyPunctuation, "$1") : cap[3];
      return {
        type: "def",
        tag: tag2,
        raw: cap[0],
        href,
        title
      };
    }
  }
  table(src) {
    const cap = this.rules.block.table.exec(src);
    if (!cap) {
      return;
    }
    if (!this.rules.other.tableDelimiter.test(cap[2])) {
      return;
    }
    const headers = splitCells(cap[1]);
    const aligns = cap[2].replace(this.rules.other.tableAlignChars, "").split("|");
    const rows2 = cap[3]?.trim() ? cap[3].replace(this.rules.other.tableRowBlankLine, "").split("\n") : [];
    const item = {
      type: "table",
      raw: cap[0],
      header: [],
      align: [],
      rows: []
    };
    if (headers.length !== aligns.length) {
      return;
    }
    for (const align of aligns) {
      if (this.rules.other.tableAlignRight.test(align)) {
        item.align.push("right");
      } else if (this.rules.other.tableAlignCenter.test(align)) {
        item.align.push("center");
      } else if (this.rules.other.tableAlignLeft.test(align)) {
        item.align.push("left");
      } else {
        item.align.push(null);
      }
    }
    for (let i = 0; i < headers.length; i++) {
      item.header.push({
        text: headers[i],
        tokens: this.lexer.inline(headers[i]),
        header: true,
        align: item.align[i]
      });
    }
    for (const row of rows2) {
      item.rows.push(splitCells(row, item.header.length).map((cell, i) => {
        return {
          text: cell,
          tokens: this.lexer.inline(cell),
          header: false,
          align: item.align[i]
        };
      }));
    }
    return item;
  }
  lheading(src) {
    const cap = this.rules.block.lheading.exec(src);
    if (cap) {
      return {
        type: "heading",
        raw: cap[0],
        depth: cap[2].charAt(0) === "=" ? 1 : 2,
        text: cap[1],
        tokens: this.lexer.inline(cap[1])
      };
    }
  }
  paragraph(src) {
    const cap = this.rules.block.paragraph.exec(src);
    if (cap) {
      const text = cap[1].charAt(cap[1].length - 1) === "\n" ? cap[1].slice(0, -1) : cap[1];
      return {
        type: "paragraph",
        raw: cap[0],
        text,
        tokens: this.lexer.inline(text)
      };
    }
  }
  text(src) {
    const cap = this.rules.block.text.exec(src);
    if (cap) {
      return {
        type: "text",
        raw: cap[0],
        text: cap[0],
        tokens: this.lexer.inline(cap[0])
      };
    }
  }
  escape(src) {
    const cap = this.rules.inline.escape.exec(src);
    if (cap) {
      return {
        type: "escape",
        raw: cap[0],
        text: cap[1]
      };
    }
  }
  tag(src) {
    const cap = this.rules.inline.tag.exec(src);
    if (cap) {
      if (!this.lexer.state.inLink && this.rules.other.startATag.test(cap[0])) {
        this.lexer.state.inLink = true;
      } else if (this.lexer.state.inLink && this.rules.other.endATag.test(cap[0])) {
        this.lexer.state.inLink = false;
      }
      if (!this.lexer.state.inRawBlock && this.rules.other.startPreScriptTag.test(cap[0])) {
        this.lexer.state.inRawBlock = true;
      } else if (this.lexer.state.inRawBlock && this.rules.other.endPreScriptTag.test(cap[0])) {
        this.lexer.state.inRawBlock = false;
      }
      return {
        type: "html",
        raw: cap[0],
        inLink: this.lexer.state.inLink,
        inRawBlock: this.lexer.state.inRawBlock,
        block: false,
        text: cap[0]
      };
    }
  }
  link(src) {
    const cap = this.rules.inline.link.exec(src);
    if (cap) {
      const trimmedUrl = cap[2].trim();
      if (!this.options.pedantic && this.rules.other.startAngleBracket.test(trimmedUrl)) {
        if (!this.rules.other.endAngleBracket.test(trimmedUrl)) {
          return;
        }
        const rtrimSlash = rtrim(trimmedUrl.slice(0, -1), "\\");
        if ((trimmedUrl.length - rtrimSlash.length) % 2 === 0) {
          return;
        }
      } else {
        const lastParenIndex = findClosingBracket(cap[2], "()");
        if (lastParenIndex === -2) {
          return;
        }
        if (lastParenIndex > -1) {
          const start = cap[0].indexOf("!") === 0 ? 5 : 4;
          const linkLen = start + cap[1].length + lastParenIndex;
          cap[2] = cap[2].substring(0, lastParenIndex);
          cap[0] = cap[0].substring(0, linkLen).trim();
          cap[3] = "";
        }
      }
      let href = cap[2];
      let title = "";
      if (this.options.pedantic) {
        const link2 = this.rules.other.pedanticHrefTitle.exec(href);
        if (link2) {
          href = link2[1];
          title = link2[3];
        }
      } else {
        title = cap[3] ? cap[3].slice(1, -1) : "";
      }
      href = href.trim();
      if (this.rules.other.startAngleBracket.test(href)) {
        if (this.options.pedantic && !this.rules.other.endAngleBracket.test(trimmedUrl)) {
          href = href.slice(1);
        } else {
          href = href.slice(1, -1);
        }
      }
      return outputLink(cap, {
        href: href ? href.replace(this.rules.inline.anyPunctuation, "$1") : href,
        title: title ? title.replace(this.rules.inline.anyPunctuation, "$1") : title
      }, cap[0], this.lexer, this.rules);
    }
  }
  reflink(src, links) {
    let cap;
    if ((cap = this.rules.inline.reflink.exec(src)) || (cap = this.rules.inline.nolink.exec(src))) {
      const linkString = (cap[2] || cap[1]).replace(this.rules.other.multipleSpaceGlobal, " ");
      const link2 = links[linkString.toLowerCase()];
      if (!link2) {
        const text = cap[0].charAt(0);
        return {
          type: "text",
          raw: text,
          text
        };
      }
      return outputLink(cap, link2, cap[0], this.lexer, this.rules);
    }
  }
  emStrong(src, maskedSrc, prevChar = "") {
    let match = this.rules.inline.emStrongLDelim.exec(src);
    if (!match) return;
    if (match[3] && prevChar.match(this.rules.other.unicodeAlphaNumeric)) return;
    const nextChar = match[1] || match[2] || "";
    if (!nextChar || !prevChar || this.rules.inline.punctuation.exec(prevChar)) {
      const lLength = [...match[0]].length - 1;
      let rDelim, rLength, delimTotal = lLength, midDelimTotal = 0;
      const endReg = match[0][0] === "*" ? this.rules.inline.emStrongRDelimAst : this.rules.inline.emStrongRDelimUnd;
      endReg.lastIndex = 0;
      maskedSrc = maskedSrc.slice(-1 * src.length + lLength);
      while ((match = endReg.exec(maskedSrc)) != null) {
        rDelim = match[1] || match[2] || match[3] || match[4] || match[5] || match[6];
        if (!rDelim) continue;
        rLength = [...rDelim].length;
        if (match[3] || match[4]) {
          delimTotal += rLength;
          continue;
        } else if (match[5] || match[6]) {
          if (lLength % 3 && !((lLength + rLength) % 3)) {
            midDelimTotal += rLength;
            continue;
          }
        }
        delimTotal -= rLength;
        if (delimTotal > 0) continue;
        rLength = Math.min(rLength, rLength + delimTotal + midDelimTotal);
        const lastCharLength = [...match[0]][0].length;
        const raw = src.slice(0, lLength + match.index + lastCharLength + rLength);
        if (Math.min(lLength, rLength) % 2) {
          const text2 = raw.slice(1, -1);
          return {
            type: "em",
            raw,
            text: text2,
            tokens: this.lexer.inlineTokens(text2)
          };
        }
        const text = raw.slice(2, -2);
        return {
          type: "strong",
          raw,
          text,
          tokens: this.lexer.inlineTokens(text)
        };
      }
    }
  }
  codespan(src) {
    const cap = this.rules.inline.code.exec(src);
    if (cap) {
      let text = cap[2].replace(this.rules.other.newLineCharGlobal, " ");
      const hasNonSpaceChars = this.rules.other.nonSpaceChar.test(text);
      const hasSpaceCharsOnBothEnds = this.rules.other.startingSpaceChar.test(text) && this.rules.other.endingSpaceChar.test(text);
      if (hasNonSpaceChars && hasSpaceCharsOnBothEnds) {
        text = text.substring(1, text.length - 1);
      }
      return {
        type: "codespan",
        raw: cap[0],
        text
      };
    }
  }
  br(src) {
    const cap = this.rules.inline.br.exec(src);
    if (cap) {
      return {
        type: "br",
        raw: cap[0]
      };
    }
  }
  del(src) {
    const cap = this.rules.inline.del.exec(src);
    if (cap) {
      return {
        type: "del",
        raw: cap[0],
        text: cap[2],
        tokens: this.lexer.inlineTokens(cap[2])
      };
    }
  }
  autolink(src) {
    const cap = this.rules.inline.autolink.exec(src);
    if (cap) {
      let text, href;
      if (cap[2] === "@") {
        text = cap[1];
        href = "mailto:" + text;
      } else {
        text = cap[1];
        href = text;
      }
      return {
        type: "link",
        raw: cap[0],
        text,
        href,
        tokens: [
          {
            type: "text",
            raw: text,
            text
          }
        ]
      };
    }
  }
  url(src) {
    let cap;
    if (cap = this.rules.inline.url.exec(src)) {
      let text, href;
      if (cap[2] === "@") {
        text = cap[0];
        href = "mailto:" + text;
      } else {
        let prevCapZero;
        do {
          prevCapZero = cap[0];
          cap[0] = this.rules.inline._backpedal.exec(cap[0])?.[0] ?? "";
        } while (prevCapZero !== cap[0]);
        text = cap[0];
        if (cap[1] === "www.") {
          href = "http://" + cap[0];
        } else {
          href = cap[0];
        }
      }
      return {
        type: "link",
        raw: cap[0],
        text,
        href,
        tokens: [
          {
            type: "text",
            raw: text,
            text
          }
        ]
      };
    }
  }
  inlineText(src) {
    const cap = this.rules.inline.text.exec(src);
    if (cap) {
      const escaped = this.lexer.state.inRawBlock;
      return {
        type: "text",
        raw: cap[0],
        text: cap[0],
        escaped
      };
    }
  }
};
var _Lexer = class __Lexer {
  tokens;
  options;
  state;
  tokenizer;
  inlineQueue;
  constructor(options2) {
    this.tokens = [];
    this.tokens.links = /* @__PURE__ */ Object.create(null);
    this.options = options2 || _defaults;
    this.options.tokenizer = this.options.tokenizer || new _Tokenizer();
    this.tokenizer = this.options.tokenizer;
    this.tokenizer.options = this.options;
    this.tokenizer.lexer = this;
    this.inlineQueue = [];
    this.state = {
      inLink: false,
      inRawBlock: false,
      top: true
    };
    const rules = {
      other,
      block: block.normal,
      inline: inline.normal
    };
    if (this.options.pedantic) {
      rules.block = block.pedantic;
      rules.inline = inline.pedantic;
    } else if (this.options.gfm) {
      rules.block = block.gfm;
      if (this.options.breaks) {
        rules.inline = inline.breaks;
      } else {
        rules.inline = inline.gfm;
      }
    }
    this.tokenizer.rules = rules;
  }
  /**
   * Expose Rules
   */
  static get rules() {
    return {
      block,
      inline
    };
  }
  /**
   * Static Lex Method
   */
  static lex(src, options2) {
    const lexer2 = new __Lexer(options2);
    return lexer2.lex(src);
  }
  /**
   * Static Lex Inline Method
   */
  static lexInline(src, options2) {
    const lexer2 = new __Lexer(options2);
    return lexer2.inlineTokens(src);
  }
  /**
   * Preprocessing
   */
  lex(src) {
    src = src.replace(other.carriageReturn, "\n");
    this.blockTokens(src, this.tokens);
    for (let i = 0; i < this.inlineQueue.length; i++) {
      const next = this.inlineQueue[i];
      this.inlineTokens(next.src, next.tokens);
    }
    this.inlineQueue = [];
    return this.tokens;
  }
  blockTokens(src, tokens = [], lastParagraphClipped = false) {
    if (this.options.pedantic) {
      src = src.replace(other.tabCharGlobal, "    ").replace(other.spaceLine, "");
    }
    while (src) {
      let token;
      if (this.options.extensions?.block?.some((extTokenizer) => {
        if (token = extTokenizer.call({ lexer: this }, src, tokens)) {
          src = src.substring(token.raw.length);
          tokens.push(token);
          return true;
        }
        return false;
      })) {
        continue;
      }
      if (token = this.tokenizer.space(src)) {
        src = src.substring(token.raw.length);
        const lastToken = tokens.at(-1);
        if (token.raw.length === 1 && lastToken !== void 0) {
          lastToken.raw += "\n";
        } else {
          tokens.push(token);
        }
        continue;
      }
      if (token = this.tokenizer.code(src)) {
        src = src.substring(token.raw.length);
        const lastToken = tokens.at(-1);
        if (lastToken?.type === "paragraph" || lastToken?.type === "text") {
          lastToken.raw += "\n" + token.raw;
          lastToken.text += "\n" + token.text;
          this.inlineQueue.at(-1).src = lastToken.text;
        } else {
          tokens.push(token);
        }
        continue;
      }
      if (token = this.tokenizer.fences(src)) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      if (token = this.tokenizer.heading(src)) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      if (token = this.tokenizer.hr(src)) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      if (token = this.tokenizer.blockquote(src)) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      if (token = this.tokenizer.list(src)) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      if (token = this.tokenizer.html(src)) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      if (token = this.tokenizer.def(src)) {
        src = src.substring(token.raw.length);
        const lastToken = tokens.at(-1);
        if (lastToken?.type === "paragraph" || lastToken?.type === "text") {
          lastToken.raw += "\n" + token.raw;
          lastToken.text += "\n" + token.raw;
          this.inlineQueue.at(-1).src = lastToken.text;
        } else if (!this.tokens.links[token.tag]) {
          this.tokens.links[token.tag] = {
            href: token.href,
            title: token.title
          };
        }
        continue;
      }
      if (token = this.tokenizer.table(src)) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      if (token = this.tokenizer.lheading(src)) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      let cutSrc = src;
      if (this.options.extensions?.startBlock) {
        let startIndex = Infinity;
        const tempSrc = src.slice(1);
        let tempStart;
        this.options.extensions.startBlock.forEach((getStartIndex) => {
          tempStart = getStartIndex.call({ lexer: this }, tempSrc);
          if (typeof tempStart === "number" && tempStart >= 0) {
            startIndex = Math.min(startIndex, tempStart);
          }
        });
        if (startIndex < Infinity && startIndex >= 0) {
          cutSrc = src.substring(0, startIndex + 1);
        }
      }
      if (this.state.top && (token = this.tokenizer.paragraph(cutSrc))) {
        const lastToken = tokens.at(-1);
        if (lastParagraphClipped && lastToken?.type === "paragraph") {
          lastToken.raw += "\n" + token.raw;
          lastToken.text += "\n" + token.text;
          this.inlineQueue.pop();
          this.inlineQueue.at(-1).src = lastToken.text;
        } else {
          tokens.push(token);
        }
        lastParagraphClipped = cutSrc.length !== src.length;
        src = src.substring(token.raw.length);
        continue;
      }
      if (token = this.tokenizer.text(src)) {
        src = src.substring(token.raw.length);
        const lastToken = tokens.at(-1);
        if (lastToken?.type === "text") {
          lastToken.raw += "\n" + token.raw;
          lastToken.text += "\n" + token.text;
          this.inlineQueue.pop();
          this.inlineQueue.at(-1).src = lastToken.text;
        } else {
          tokens.push(token);
        }
        continue;
      }
      if (src) {
        const errMsg = "Infinite loop on byte: " + src.charCodeAt(0);
        if (this.options.silent) {
          console.error(errMsg);
          break;
        } else {
          throw new Error(errMsg);
        }
      }
    }
    this.state.top = true;
    return tokens;
  }
  inline(src, tokens = []) {
    this.inlineQueue.push({ src, tokens });
    return tokens;
  }
  /**
   * Lexing/Compiling
   */
  inlineTokens(src, tokens = []) {
    let maskedSrc = src;
    let match = null;
    if (this.tokens.links) {
      const links = Object.keys(this.tokens.links);
      if (links.length > 0) {
        while ((match = this.tokenizer.rules.inline.reflinkSearch.exec(maskedSrc)) != null) {
          if (links.includes(match[0].slice(match[0].lastIndexOf("[") + 1, -1))) {
            maskedSrc = maskedSrc.slice(0, match.index) + "[" + "a".repeat(match[0].length - 2) + "]" + maskedSrc.slice(this.tokenizer.rules.inline.reflinkSearch.lastIndex);
          }
        }
      }
    }
    while ((match = this.tokenizer.rules.inline.anyPunctuation.exec(maskedSrc)) != null) {
      maskedSrc = maskedSrc.slice(0, match.index) + "++" + maskedSrc.slice(this.tokenizer.rules.inline.anyPunctuation.lastIndex);
    }
    while ((match = this.tokenizer.rules.inline.blockSkip.exec(maskedSrc)) != null) {
      maskedSrc = maskedSrc.slice(0, match.index) + "[" + "a".repeat(match[0].length - 2) + "]" + maskedSrc.slice(this.tokenizer.rules.inline.blockSkip.lastIndex);
    }
    let keepPrevChar = false;
    let prevChar = "";
    while (src) {
      if (!keepPrevChar) {
        prevChar = "";
      }
      keepPrevChar = false;
      let token;
      if (this.options.extensions?.inline?.some((extTokenizer) => {
        if (token = extTokenizer.call({ lexer: this }, src, tokens)) {
          src = src.substring(token.raw.length);
          tokens.push(token);
          return true;
        }
        return false;
      })) {
        continue;
      }
      if (token = this.tokenizer.escape(src)) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      if (token = this.tokenizer.tag(src)) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      if (token = this.tokenizer.link(src)) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      if (token = this.tokenizer.reflink(src, this.tokens.links)) {
        src = src.substring(token.raw.length);
        const lastToken = tokens.at(-1);
        if (token.type === "text" && lastToken?.type === "text") {
          lastToken.raw += token.raw;
          lastToken.text += token.text;
        } else {
          tokens.push(token);
        }
        continue;
      }
      if (token = this.tokenizer.emStrong(src, maskedSrc, prevChar)) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      if (token = this.tokenizer.codespan(src)) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      if (token = this.tokenizer.br(src)) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      if (token = this.tokenizer.del(src)) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      if (token = this.tokenizer.autolink(src)) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      if (!this.state.inLink && (token = this.tokenizer.url(src))) {
        src = src.substring(token.raw.length);
        tokens.push(token);
        continue;
      }
      let cutSrc = src;
      if (this.options.extensions?.startInline) {
        let startIndex = Infinity;
        const tempSrc = src.slice(1);
        let tempStart;
        this.options.extensions.startInline.forEach((getStartIndex) => {
          tempStart = getStartIndex.call({ lexer: this }, tempSrc);
          if (typeof tempStart === "number" && tempStart >= 0) {
            startIndex = Math.min(startIndex, tempStart);
          }
        });
        if (startIndex < Infinity && startIndex >= 0) {
          cutSrc = src.substring(0, startIndex + 1);
        }
      }
      if (token = this.tokenizer.inlineText(cutSrc)) {
        src = src.substring(token.raw.length);
        if (token.raw.slice(-1) !== "_") {
          prevChar = token.raw.slice(-1);
        }
        keepPrevChar = true;
        const lastToken = tokens.at(-1);
        if (lastToken?.type === "text") {
          lastToken.raw += token.raw;
          lastToken.text += token.text;
        } else {
          tokens.push(token);
        }
        continue;
      }
      if (src) {
        const errMsg = "Infinite loop on byte: " + src.charCodeAt(0);
        if (this.options.silent) {
          console.error(errMsg);
          break;
        } else {
          throw new Error(errMsg);
        }
      }
    }
    return tokens;
  }
};
var _Renderer = class {
  options;
  parser;
  // set by the parser
  constructor(options2) {
    this.options = options2 || _defaults;
  }
  space(token) {
    return "";
  }
  code({ text, lang, escaped }) {
    const langString = (lang || "").match(other.notSpaceStart)?.[0];
    const code = text.replace(other.endingNewline, "") + "\n";
    if (!langString) {
      return "<pre><code>" + (escaped ? code : escape2(code, true)) + "</code></pre>\n";
    }
    return '<pre><code class="language-' + escape2(langString) + '">' + (escaped ? code : escape2(code, true)) + "</code></pre>\n";
  }
  blockquote({ tokens }) {
    const body = this.parser.parse(tokens);
    return `<blockquote>
${body}</blockquote>
`;
  }
  html({ text }) {
    return text;
  }
  heading({ tokens, depth }) {
    return `<h${depth}>${this.parser.parseInline(tokens)}</h${depth}>
`;
  }
  hr(token) {
    return "<hr>\n";
  }
  list(token) {
    const ordered = token.ordered;
    const start = token.start;
    let body = "";
    for (let j = 0; j < token.items.length; j++) {
      const item = token.items[j];
      body += this.listitem(item);
    }
    const type = ordered ? "ol" : "ul";
    const startAttr = ordered && start !== 1 ? ' start="' + start + '"' : "";
    return "<" + type + startAttr + ">\n" + body + "</" + type + ">\n";
  }
  listitem(item) {
    let itemBody = "";
    if (item.task) {
      const checkbox = this.checkbox({ checked: !!item.checked });
      if (item.loose) {
        if (item.tokens[0]?.type === "paragraph") {
          item.tokens[0].text = checkbox + " " + item.tokens[0].text;
          if (item.tokens[0].tokens && item.tokens[0].tokens.length > 0 && item.tokens[0].tokens[0].type === "text") {
            item.tokens[0].tokens[0].text = checkbox + " " + escape2(item.tokens[0].tokens[0].text);
            item.tokens[0].tokens[0].escaped = true;
          }
        } else {
          item.tokens.unshift({
            type: "text",
            raw: checkbox + " ",
            text: checkbox + " ",
            escaped: true
          });
        }
      } else {
        itemBody += checkbox + " ";
      }
    }
    itemBody += this.parser.parse(item.tokens, !!item.loose);
    return `<li>${itemBody}</li>
`;
  }
  checkbox({ checked }) {
    return "<input " + (checked ? 'checked="" ' : "") + 'disabled="" type="checkbox">';
  }
  paragraph({ tokens }) {
    return `<p>${this.parser.parseInline(tokens)}</p>
`;
  }
  table(token) {
    let header = "";
    let cell = "";
    for (let j = 0; j < token.header.length; j++) {
      cell += this.tablecell(token.header[j]);
    }
    header += this.tablerow({ text: cell });
    let body = "";
    for (let j = 0; j < token.rows.length; j++) {
      const row = token.rows[j];
      cell = "";
      for (let k = 0; k < row.length; k++) {
        cell += this.tablecell(row[k]);
      }
      body += this.tablerow({ text: cell });
    }
    if (body) body = `<tbody>${body}</tbody>`;
    return "<table>\n<thead>\n" + header + "</thead>\n" + body + "</table>\n";
  }
  tablerow({ text }) {
    return `<tr>
${text}</tr>
`;
  }
  tablecell(token) {
    const content = this.parser.parseInline(token.tokens);
    const type = token.header ? "th" : "td";
    const tag2 = token.align ? `<${type} align="${token.align}">` : `<${type}>`;
    return tag2 + content + `</${type}>
`;
  }
  /**
   * span level renderer
   */
  strong({ tokens }) {
    return `<strong>${this.parser.parseInline(tokens)}</strong>`;
  }
  em({ tokens }) {
    return `<em>${this.parser.parseInline(tokens)}</em>`;
  }
  codespan({ text }) {
    return `<code>${escape2(text, true)}</code>`;
  }
  br(token) {
    return "<br>";
  }
  del({ tokens }) {
    return `<del>${this.parser.parseInline(tokens)}</del>`;
  }
  link({ href, title, tokens }) {
    const text = this.parser.parseInline(tokens);
    const cleanHref = cleanUrl(href);
    if (cleanHref === null) {
      return text;
    }
    href = cleanHref;
    let out = '<a href="' + href + '"';
    if (title) {
      out += ' title="' + escape2(title) + '"';
    }
    out += ">" + text + "</a>";
    return out;
  }
  image({ href, title, text, tokens }) {
    if (tokens) {
      text = this.parser.parseInline(tokens, this.parser.textRenderer);
    }
    const cleanHref = cleanUrl(href);
    if (cleanHref === null) {
      return escape2(text);
    }
    href = cleanHref;
    let out = `<img src="${href}" alt="${text}"`;
    if (title) {
      out += ` title="${escape2(title)}"`;
    }
    out += ">";
    return out;
  }
  text(token) {
    return "tokens" in token && token.tokens ? this.parser.parseInline(token.tokens) : "escaped" in token && token.escaped ? token.text : escape2(token.text);
  }
};
var _TextRenderer = class {
  // no need for block level renderers
  strong({ text }) {
    return text;
  }
  em({ text }) {
    return text;
  }
  codespan({ text }) {
    return text;
  }
  del({ text }) {
    return text;
  }
  html({ text }) {
    return text;
  }
  text({ text }) {
    return text;
  }
  link({ text }) {
    return "" + text;
  }
  image({ text }) {
    return "" + text;
  }
  br() {
    return "";
  }
};
var _Parser = class __Parser {
  options;
  renderer;
  textRenderer;
  constructor(options2) {
    this.options = options2 || _defaults;
    this.options.renderer = this.options.renderer || new _Renderer();
    this.renderer = this.options.renderer;
    this.renderer.options = this.options;
    this.renderer.parser = this;
    this.textRenderer = new _TextRenderer();
  }
  /**
   * Static Parse Method
   */
  static parse(tokens, options2) {
    const parser2 = new __Parser(options2);
    return parser2.parse(tokens);
  }
  /**
   * Static Parse Inline Method
   */
  static parseInline(tokens, options2) {
    const parser2 = new __Parser(options2);
    return parser2.parseInline(tokens);
  }
  /**
   * Parse Loop
   */
  parse(tokens, top = true) {
    let out = "";
    for (let i = 0; i < tokens.length; i++) {
      const anyToken = tokens[i];
      if (this.options.extensions?.renderers?.[anyToken.type]) {
        const genericToken = anyToken;
        const ret = this.options.extensions.renderers[genericToken.type].call({ parser: this }, genericToken);
        if (ret !== false || !["space", "hr", "heading", "code", "table", "blockquote", "list", "html", "paragraph", "text"].includes(genericToken.type)) {
          out += ret || "";
          continue;
        }
      }
      const token = anyToken;
      switch (token.type) {
        case "space": {
          out += this.renderer.space(token);
          continue;
        }
        case "hr": {
          out += this.renderer.hr(token);
          continue;
        }
        case "heading": {
          out += this.renderer.heading(token);
          continue;
        }
        case "code": {
          out += this.renderer.code(token);
          continue;
        }
        case "table": {
          out += this.renderer.table(token);
          continue;
        }
        case "blockquote": {
          out += this.renderer.blockquote(token);
          continue;
        }
        case "list": {
          out += this.renderer.list(token);
          continue;
        }
        case "html": {
          out += this.renderer.html(token);
          continue;
        }
        case "paragraph": {
          out += this.renderer.paragraph(token);
          continue;
        }
        case "text": {
          let textToken = token;
          let body = this.renderer.text(textToken);
          while (i + 1 < tokens.length && tokens[i + 1].type === "text") {
            textToken = tokens[++i];
            body += "\n" + this.renderer.text(textToken);
          }
          if (top) {
            out += this.renderer.paragraph({
              type: "paragraph",
              raw: body,
              text: body,
              tokens: [{ type: "text", raw: body, text: body, escaped: true }]
            });
          } else {
            out += body;
          }
          continue;
        }
        default: {
          const errMsg = 'Token with "' + token.type + '" type was not found.';
          if (this.options.silent) {
            console.error(errMsg);
            return "";
          } else {
            throw new Error(errMsg);
          }
        }
      }
    }
    return out;
  }
  /**
   * Parse Inline Tokens
   */
  parseInline(tokens, renderer = this.renderer) {
    let out = "";
    for (let i = 0; i < tokens.length; i++) {
      const anyToken = tokens[i];
      if (this.options.extensions?.renderers?.[anyToken.type]) {
        const ret = this.options.extensions.renderers[anyToken.type].call({ parser: this }, anyToken);
        if (ret !== false || !["escape", "html", "link", "image", "strong", "em", "codespan", "br", "del", "text"].includes(anyToken.type)) {
          out += ret || "";
          continue;
        }
      }
      const token = anyToken;
      switch (token.type) {
        case "escape": {
          out += renderer.text(token);
          break;
        }
        case "html": {
          out += renderer.html(token);
          break;
        }
        case "link": {
          out += renderer.link(token);
          break;
        }
        case "image": {
          out += renderer.image(token);
          break;
        }
        case "strong": {
          out += renderer.strong(token);
          break;
        }
        case "em": {
          out += renderer.em(token);
          break;
        }
        case "codespan": {
          out += renderer.codespan(token);
          break;
        }
        case "br": {
          out += renderer.br(token);
          break;
        }
        case "del": {
          out += renderer.del(token);
          break;
        }
        case "text": {
          out += renderer.text(token);
          break;
        }
        default: {
          const errMsg = 'Token with "' + token.type + '" type was not found.';
          if (this.options.silent) {
            console.error(errMsg);
            return "";
          } else {
            throw new Error(errMsg);
          }
        }
      }
    }
    return out;
  }
};
var _Hooks = class {
  options;
  block;
  constructor(options2) {
    this.options = options2 || _defaults;
  }
  static passThroughHooks = /* @__PURE__ */ new Set([
    "preprocess",
    "postprocess",
    "processAllTokens"
  ]);
  /**
   * Process markdown before marked
   */
  preprocess(markdown) {
    return markdown;
  }
  /**
   * Process HTML after marked is finished
   */
  postprocess(html2) {
    return html2;
  }
  /**
   * Process all tokens before walk tokens
   */
  processAllTokens(tokens) {
    return tokens;
  }
  /**
   * Provide function to tokenize markdown
   */
  provideLexer() {
    return this.block ? _Lexer.lex : _Lexer.lexInline;
  }
  /**
   * Provide function to parse tokens
   */
  provideParser() {
    return this.block ? _Parser.parse : _Parser.parseInline;
  }
};
var Marked = class {
  defaults = _getDefaults();
  options = this.setOptions;
  parse = this.parseMarkdown(true);
  parseInline = this.parseMarkdown(false);
  Parser = _Parser;
  Renderer = _Renderer;
  TextRenderer = _TextRenderer;
  Lexer = _Lexer;
  Tokenizer = _Tokenizer;
  Hooks = _Hooks;
  constructor(...args) {
    this.use(...args);
  }
  /**
   * Run callback for every token
   */
  walkTokens(tokens, callback) {
    let values = [];
    for (const token of tokens) {
      values = values.concat(callback.call(this, token));
      switch (token.type) {
        case "table": {
          const tableToken = token;
          for (const cell of tableToken.header) {
            values = values.concat(this.walkTokens(cell.tokens, callback));
          }
          for (const row of tableToken.rows) {
            for (const cell of row) {
              values = values.concat(this.walkTokens(cell.tokens, callback));
            }
          }
          break;
        }
        case "list": {
          const listToken = token;
          values = values.concat(this.walkTokens(listToken.items, callback));
          break;
        }
        default: {
          const genericToken = token;
          if (this.defaults.extensions?.childTokens?.[genericToken.type]) {
            this.defaults.extensions.childTokens[genericToken.type].forEach((childTokens) => {
              const tokens2 = genericToken[childTokens].flat(Infinity);
              values = values.concat(this.walkTokens(tokens2, callback));
            });
          } else if (genericToken.tokens) {
            values = values.concat(this.walkTokens(genericToken.tokens, callback));
          }
        }
      }
    }
    return values;
  }
  use(...args) {
    const extensions = this.defaults.extensions || { renderers: {}, childTokens: {} };
    args.forEach((pack) => {
      const opts = { ...pack };
      opts.async = this.defaults.async || opts.async || false;
      if (pack.extensions) {
        pack.extensions.forEach((ext) => {
          if (!ext.name) {
            throw new Error("extension name required");
          }
          if ("renderer" in ext) {
            const prevRenderer = extensions.renderers[ext.name];
            if (prevRenderer) {
              extensions.renderers[ext.name] = function(...args2) {
                let ret = ext.renderer.apply(this, args2);
                if (ret === false) {
                  ret = prevRenderer.apply(this, args2);
                }
                return ret;
              };
            } else {
              extensions.renderers[ext.name] = ext.renderer;
            }
          }
          if ("tokenizer" in ext) {
            if (!ext.level || ext.level !== "block" && ext.level !== "inline") {
              throw new Error("extension level must be 'block' or 'inline'");
            }
            const extLevel = extensions[ext.level];
            if (extLevel) {
              extLevel.unshift(ext.tokenizer);
            } else {
              extensions[ext.level] = [ext.tokenizer];
            }
            if (ext.start) {
              if (ext.level === "block") {
                if (extensions.startBlock) {
                  extensions.startBlock.push(ext.start);
                } else {
                  extensions.startBlock = [ext.start];
                }
              } else if (ext.level === "inline") {
                if (extensions.startInline) {
                  extensions.startInline.push(ext.start);
                } else {
                  extensions.startInline = [ext.start];
                }
              }
            }
          }
          if ("childTokens" in ext && ext.childTokens) {
            extensions.childTokens[ext.name] = ext.childTokens;
          }
        });
        opts.extensions = extensions;
      }
      if (pack.renderer) {
        const renderer = this.defaults.renderer || new _Renderer(this.defaults);
        for (const prop in pack.renderer) {
          if (!(prop in renderer)) {
            throw new Error(`renderer '${prop}' does not exist`);
          }
          if (["options", "parser"].includes(prop)) {
            continue;
          }
          const rendererProp = prop;
          const rendererFunc = pack.renderer[rendererProp];
          const prevRenderer = renderer[rendererProp];
          renderer[rendererProp] = (...args2) => {
            let ret = rendererFunc.apply(renderer, args2);
            if (ret === false) {
              ret = prevRenderer.apply(renderer, args2);
            }
            return ret || "";
          };
        }
        opts.renderer = renderer;
      }
      if (pack.tokenizer) {
        const tokenizer = this.defaults.tokenizer || new _Tokenizer(this.defaults);
        for (const prop in pack.tokenizer) {
          if (!(prop in tokenizer)) {
            throw new Error(`tokenizer '${prop}' does not exist`);
          }
          if (["options", "rules", "lexer"].includes(prop)) {
            continue;
          }
          const tokenizerProp = prop;
          const tokenizerFunc = pack.tokenizer[tokenizerProp];
          const prevTokenizer = tokenizer[tokenizerProp];
          tokenizer[tokenizerProp] = (...args2) => {
            let ret = tokenizerFunc.apply(tokenizer, args2);
            if (ret === false) {
              ret = prevTokenizer.apply(tokenizer, args2);
            }
            return ret;
          };
        }
        opts.tokenizer = tokenizer;
      }
      if (pack.hooks) {
        const hooks = this.defaults.hooks || new _Hooks();
        for (const prop in pack.hooks) {
          if (!(prop in hooks)) {
            throw new Error(`hook '${prop}' does not exist`);
          }
          if (["options", "block"].includes(prop)) {
            continue;
          }
          const hooksProp = prop;
          const hooksFunc = pack.hooks[hooksProp];
          const prevHook = hooks[hooksProp];
          if (_Hooks.passThroughHooks.has(prop)) {
            hooks[hooksProp] = (arg) => {
              if (this.defaults.async) {
                return Promise.resolve(hooksFunc.call(hooks, arg)).then((ret2) => {
                  return prevHook.call(hooks, ret2);
                });
              }
              const ret = hooksFunc.call(hooks, arg);
              return prevHook.call(hooks, ret);
            };
          } else {
            hooks[hooksProp] = (...args2) => {
              let ret = hooksFunc.apply(hooks, args2);
              if (ret === false) {
                ret = prevHook.apply(hooks, args2);
              }
              return ret;
            };
          }
        }
        opts.hooks = hooks;
      }
      if (pack.walkTokens) {
        const walkTokens2 = this.defaults.walkTokens;
        const packWalktokens = pack.walkTokens;
        opts.walkTokens = function(token) {
          let values = [];
          values.push(packWalktokens.call(this, token));
          if (walkTokens2) {
            values = values.concat(walkTokens2.call(this, token));
          }
          return values;
        };
      }
      this.defaults = { ...this.defaults, ...opts };
    });
    return this;
  }
  setOptions(opt) {
    this.defaults = { ...this.defaults, ...opt };
    return this;
  }
  lexer(src, options2) {
    return _Lexer.lex(src, options2 ?? this.defaults);
  }
  parser(tokens, options2) {
    return _Parser.parse(tokens, options2 ?? this.defaults);
  }
  parseMarkdown(blockType) {
    const parse2 = (src, options2) => {
      const origOpt = { ...options2 };
      const opt = { ...this.defaults, ...origOpt };
      const throwError = this.onError(!!opt.silent, !!opt.async);
      if (this.defaults.async === true && origOpt.async === false) {
        return throwError(new Error("marked(): The async option was set to true by an extension. Remove async: false from the parse options object to return a Promise."));
      }
      if (typeof src === "undefined" || src === null) {
        return throwError(new Error("marked(): input parameter is undefined or null"));
      }
      if (typeof src !== "string") {
        return throwError(new Error("marked(): input parameter is of type " + Object.prototype.toString.call(src) + ", string expected"));
      }
      if (opt.hooks) {
        opt.hooks.options = opt;
        opt.hooks.block = blockType;
      }
      const lexer2 = opt.hooks ? opt.hooks.provideLexer() : blockType ? _Lexer.lex : _Lexer.lexInline;
      const parser2 = opt.hooks ? opt.hooks.provideParser() : blockType ? _Parser.parse : _Parser.parseInline;
      if (opt.async) {
        return Promise.resolve(opt.hooks ? opt.hooks.preprocess(src) : src).then((src2) => lexer2(src2, opt)).then((tokens) => opt.hooks ? opt.hooks.processAllTokens(tokens) : tokens).then((tokens) => opt.walkTokens ? Promise.all(this.walkTokens(tokens, opt.walkTokens)).then(() => tokens) : tokens).then((tokens) => parser2(tokens, opt)).then((html2) => opt.hooks ? opt.hooks.postprocess(html2) : html2).catch(throwError);
      }
      try {
        if (opt.hooks) {
          src = opt.hooks.preprocess(src);
        }
        let tokens = lexer2(src, opt);
        if (opt.hooks) {
          tokens = opt.hooks.processAllTokens(tokens);
        }
        if (opt.walkTokens) {
          this.walkTokens(tokens, opt.walkTokens);
        }
        let html2 = parser2(tokens, opt);
        if (opt.hooks) {
          html2 = opt.hooks.postprocess(html2);
        }
        return html2;
      } catch (e) {
        return throwError(e);
      }
    };
    return parse2;
  }
  onError(silent, async) {
    return (e) => {
      e.message += "\nPlease report this to https://github.com/markedjs/marked.";
      if (silent) {
        const msg = "<p>An error occurred:</p><pre>" + escape2(e.message + "", true) + "</pre>";
        if (async) {
          return Promise.resolve(msg);
        }
        return msg;
      }
      if (async) {
        return Promise.reject(e);
      }
      throw e;
    };
  }
};
var markedInstance = new Marked();
function marked(src, opt) {
  return markedInstance.parse(src, opt);
}
marked.options = marked.setOptions = function(options2) {
  markedInstance.setOptions(options2);
  marked.defaults = markedInstance.defaults;
  changeDefaults(marked.defaults);
  return marked;
};
marked.getDefaults = _getDefaults;
marked.defaults = _defaults;
marked.use = function(...args) {
  markedInstance.use(...args);
  marked.defaults = markedInstance.defaults;
  changeDefaults(marked.defaults);
  return marked;
};
marked.walkTokens = function(tokens, callback) {
  return markedInstance.walkTokens(tokens, callback);
};
marked.parseInline = markedInstance.parseInline;
marked.Parser = _Parser;
marked.parser = _Parser.parse;
marked.Renderer = _Renderer;
marked.TextRenderer = _TextRenderer;
marked.Lexer = _Lexer;
marked.lexer = _Lexer.lex;
marked.Tokenizer = _Tokenizer;
marked.Hooks = _Hooks;
marked.parse = marked;
var options = marked.options;
var setOptions = marked.setOptions;
var use = marked.use;
var walkTokens = marked.walkTokens;
var parseInline = marked.parseInline;
var parser = _Parser.parse;
var lexer = _Lexer.lex;

// app/markdown.js
marked.setOptions({ gfm: true, breaks: false });
function parseFrontmatter(raw) {
  const text = String(raw).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const m = text.match(/^---\n([\s\S]*?)\n---\s*\n?/);
  if (!m) return { data: {}, content: text };
  const data = {};
  const lines = m[1].split("\n");
  let key = null;
  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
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
    if (value === "") {
      data[key] = [];
      continue;
    }
    if (value === "|" || value === ">") {
      data[key] = "";
      continue;
    }
    if (value.startsWith("[") && value.endsWith("]")) {
      data[key] = value.slice(1, -1).split(",").map((s) => unquote(s.trim())).filter(Boolean);
    } else {
      data[key] = unquote(value);
    }
  }
  return { data, content: text.slice(m[0].length) };
}
function unquote(s) {
  const t = String(s).trim();
  if (t.startsWith('"') && t.endsWith('"') || t.startsWith("'") && t.endsWith("'")) return t.slice(1, -1);
  return t;
}
function rewriteAssetPaths(md, resolver, { links = false } = {}) {
  const isRelative = (p) => p && !/^(https?:)?\/\//i.test(p) && !/^(data|mailto|tel|javascript):/i.test(p) && !p.startsWith("#");
  let out = String(md).replace(/(!\[[^\]]*\]\(\s*)([^)\s]+)(\s*(?:"[^"]*")?\s*\))/g, (all, pre, src, post) => {
    if (!isRelative(src)) return all;
    const next = resolver(src, "image");
    return next ? `${pre}${next}${post}` : all;
  });
  out = out.replace(/(<img\b[^>]*?\ssrc=["'])([^"']+)(["'])/gi, (all, pre, src, post) => {
    if (!isRelative(src)) return all;
    const next = resolver(src, "image");
    return next ? `${pre}${next}${post}` : all;
  });
  if (links) {
    out = out.replace(/(?<!!)\[([^\]]+)\]\(\s*([^)\s]+)(\s*(?:"[^"]*")?\s*\))/g, (all, text, src, post) => {
      if (!isRelative(src)) return all;
      const next = resolver(src, "link");
      return next ? `[${text}](${next}${post}` : all;
    });
  }
  return out;
}
function countWords(text) {
  const t = String(text).replace(/```[\s\S]*?```/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/<[^>]+>/g, " ");
  const cjk = (t.match(/[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
  const latin = (t.replace(/[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, " ").match(/[A-Za-z0-9_'-]+/g) || []).length;
  return cjk + latin;
}
function readingMinutes(words) {
  return Math.max(1, Math.round(words / 350));
}
function slugifyHeading(text, used) {
  const base = String(text).replace(/<[^>]+>/g, "").replace(/&[a-z#0-9]+;/gi, "").trim().toLowerCase().replace(/[^\p{L}\p{N}\s\-_]/gu, "").replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "section";
  let id = base;
  let i = 2;
  while (used.has(id)) id = `${base}-${i++}`;
  used.add(id);
  return id;
}
function buildToc(html2) {
  const used = /* @__PURE__ */ new Set();
  const toc = [];
  const out = html2.replace(/<h([1-4])(\s[^>]*)?>([\s\S]*?)<\/h\1>/g, (all, level, attrs = "", inner) => {
    const plain = inner.replace(/<[^>]+>/g, "").trim();
    const id = slugifyHeading(plain, used);
    toc.push({ id, text: plain, level: Number(level) });
    return `<h${level}${attrs} id="${id}"><a class="anchor" href="#${id}" aria-hidden="true">#</a>${inner}</h${level}>`;
  });
  return { html: out, toc };
}
function renderMarkdown(md) {
  const html2 = marked.parse(String(md || ""));
  const withToc = buildToc(html2);
  const words = countWords(md);
  return { html: withToc.html, toc: withToc.toc, words, minutes: readingMinutes(words) };
}
function guessCover(md) {
  const m = String(md).match(/!\[[^\]]*\]\(\s*([^)\s]+)/) || String(md).match(/<img\b[^>]*src=["']([^"']+)["']/i);
  return m ? m[1] : "";
}

// app/importer.js
var decoder = new TextDecoder("utf-8");
async function importZip(env, file, opts = {}) {
  const buffer = await file.arrayBuffer();
  const entries = await unzip(buffer);
  const allPaths = new Set(entries.map((e) => e.path));
  const imageEntries = entries.filter((e) => isImage(e.path));
  const mdEntries = entries.filter((e) => isMarkdown(e.path));
  if (!mdEntries.length) throw new Error("\u538B\u7F29\u5305\u91CC\u6CA1\u6709\u627E\u5230 .md \u6216 .markdown \u6587\u4EF6");
  const imageMap = /* @__PURE__ */ new Map();
  for (const img of imageEntries) {
    if (img.data.byteLength > 500 * 1024) throw new Error(`\u56FE\u7247 ${img.path} \u8D85\u8FC7 500 KB\uFF0C\u8BF7\u538B\u7F29\u540E\u91CD\u8BD5`);
    imageMap.set(img.path, await storeImage(env, img.data));
  }
  const imageCount = imageMap.size;
  const imported = [];
  const skipped = [];
  for (const entry of mdEntries) {
    const post = buildPostFromEntry(entry, allPaths, imageMap);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const createdAt = post.createdAt || now;
    const result = await env.DB.prepare(
      `INSERT INTO posts (slug,title,summary,tags,cover,content_md,content_html,toc,draft,words,minutes,views,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,0,?,?)
       ON CONFLICT(slug) ${opts.skipExisting ? "DO NOTHING" : `DO UPDATE SET
         title=excluded.title, summary=excluded.summary, tags=excluded.tags, cover=excluded.cover,
         content_md=excluded.content_md, content_html=excluded.content_html, toc=excluded.toc,
         draft=excluded.draft, words=excluded.words, minutes=excluded.minutes, updated_at=excluded.updated_at`}`
    ).bind(
      post.slug,
      post.title,
      post.summary,
      JSON.stringify(post.tags),
      post.cover,
      post.markdown,
      post.html,
      JSON.stringify(post.toc),
      post.draft ? 1 : 0,
      post.words,
      post.minutes,
      createdAt,
      now
    ).run();
    if (opts.skipExisting && !result.meta.changes) skipped.push(post.slug);
    else imported.push({ slug: post.slug, title: post.title, tags: post.tags, images: post.images, draft: post.draft });
  }
  return { imported, skipped, images: imageCount, files: entries.length };
}
function buildPostFromEntry(entry, allPaths, imageMap) {
  const dir = entry.path.includes("/") ? entry.path.slice(0, entry.path.lastIndexOf("/")) : "";
  const fm = parseFrontmatter(decoder.decode(entry.data));
  const meta2 = normalizeMeta(fm.data);
  let markdown = fm.content;
  const h1 = markdown.match(/^\s*#\s+(.+)$/m);
  let title = meta2.title || (h1 ? cleanInline(h1[1]) : "") || filenameTitle(entry.path);
  if (!meta2.title && h1) markdown = markdown.replace(/^\s*#\s+.+\n?/, "");
  const usedImages = [];
  markdown = rewriteAssetPaths(markdown, (src) => {
    const resolved = resolveRelative(dir, src, allPaths);
    if (!resolved) return null;
    usedImages.push(resolved);
    return imageMap.get(resolved) || null;
  });
  const slug = slugify(meta2.slug || defaultSlug(entry.path), "post");
  const rendered = renderMarkdown(markdown);
  const cover = meta2.cover ? mediaUrlFromRef(dir, meta2.cover, allPaths, imageMap) : guessCover(markdown);
  return {
    slug,
    title,
    summary: meta2.summary || autoSummary(markdown),
    tags: meta2.tags,
    cover: cover || "",
    markdown,
    html: rendered.html,
    toc: rendered.toc,
    words: rendered.words,
    minutes: rendered.minutes,
    draft: meta2.draft,
    createdAt: meta2.date || fileNameDate(entry.path),
    images: [...new Set(usedImages)].length
  };
}
function normalizeMeta(data = {}) {
  const tagsRaw = data.tags ?? data.tag ?? data.categories ?? data.category ?? [];
  const tags = (Array.isArray(tagsRaw) ? tagsRaw : String(tagsRaw).split(/[,，、;；]/)).map((t) => String(t).trim().replace(/^#/, "")).filter(Boolean);
  let draft = data.draft ?? data.unpublished ?? false;
  if (typeof draft === "string") draft = ["true", "1", "yes", "\u662F"].includes(draft.toLowerCase());
  let date = "";
  const rawDate = data.date ?? data.created ?? data.published ?? "";
  if (rawDate) {
    const d = new Date(String(rawDate).replace(/\//g, "-"));
    if (!Number.isNaN(d.getTime())) date = d.toISOString();
  }
  return {
    title: data.title ? cleanInline(String(data.title)) : "",
    slug: data.slug ? String(data.slug) : "",
    summary: data.summary || data.description || data.excerpt || "",
    tags,
    cover: data.cover || data.image || data.banner || "",
    draft: Boolean(draft),
    date
  };
}
function filenameTitle(path) {
  const base = path.split("/").pop().replace(/\.(md|markdown)$/i, "");
  return base.replace(/^\d{4}[-_]\d{2}[-_]\d{2}[-_\s]*/, "").replace(/[-_]+/g, " ").trim() || "\u672A\u547D\u540D\u6587\u7AE0";
}
function defaultSlug(path) {
  const base = path.split("/").pop().replace(/\.(md|markdown)$/i, "");
  const m = base.match(/^(\d{4})[-_](\d{2})[-_](\d{2})[-_\s]+(.*)$/);
  return m ? m[4] : base;
}
function fileNameDate(path) {
  const base = path.split("/").pop();
  const m = base.match(/^(\d{4})[-_](\d{2})[-_](\d{2})[-_\s]+/);
  return m ? (/* @__PURE__ */ new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`)).toISOString() : "";
}
function autoSummary(markdown) {
  const plain = String(markdown).replace(/```[\s\S]*?```/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^#{1,6}\s+/gm, "").replace(/[>*_`~\-]{1,}/g, " ").replace(/\s+/g, " ").trim();
  return plain.length > 140 ? `${plain.slice(0, 140)}\u2026` : plain;
}
function cleanInline(s) {
  return String(s).replace(/[*`]/g, "").trim();
}
function mediaUrlFromRef(dir, ref, allPaths, imageMap) {
  if (/^(https?:)?\/\//i.test(ref) || ref.startsWith("/")) return ref;
  const resolved = resolveRelative(dir, ref, allPaths);
  return resolved ? imageMap.get(resolved) || ref : ref;
}

// app/translation.js
var MODEL = "@cf/meta/m2m100-1.2b";
var PAGE_SIZE = 8;
var enc2 = new TextEncoder();
function normalize(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}
function decode(s) {
  return s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_, x) => {
    if (x[0] === "#") {
      const n = x[1].toLowerCase() === "x" ? parseInt(x.slice(2), 16) : parseInt(x.slice(1), 10);
      try {
        return String.fromCodePoint(n);
      } catch {
        return "";
      }
    }
    return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }[x.toLowerCase()] || "";
  });
}
function htmlText(html2) {
  const safe = String(html2 || "").replace(/<(pre|code|script|style|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
  return safe.split(/<[^>]*>/g).map((x) => normalize(decode(x))).filter(Boolean);
}
function direction(text, target) {
  const cjk = (text.match(/[\u3400-\u9fff]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  if (cjk > 0 && cjk >= latin / 8) return target === "en" ? "zh" : null;
  if (latin >= 4 && !cjk) return target === "zh" ? "en" : null;
  return null;
}
async function publicTexts(env, scope, slug, homeLimit = 3) {
  const db = env.DB;
  const all = [];
  const add = (...v) => {
    for (const x of v) {
      const t = normalize(x);
      if (t) all.push(t);
    }
  };
  const site = await getSettings(db, "site");
  add(site.title, site.name, site.tagline, site.bio, ...String(site.bio || "").split(/\n+/), site.location);
  if (scope === "post") {
    if (!slug || slug.length > 200) return all;
    const p = await db.prepare("SELECT title,summary,content_html,tags FROM posts WHERE slug=? AND draft=0").bind(slug).first();
    if (p) {
      add(p.title, p.summary);
      try {
        const tags = JSON.parse(p.tags || "[]");
        if (Array.isArray(tags)) add(...tags);
      } catch {
      }
      for (const t of htmlText(p.content_html)) add(t);
    }
  } else if (scope === "home" || scope === "blog") {
    const r = await db.prepare(`SELECT title,summary,tags FROM posts WHERE draft=0 ORDER BY created_at DESC LIMIT ${scope === "home" ? homeLimit : 200}`).all();
    for (const p of r.results || []) {
      add(p.title, p.summary);
      try {
        const tags = JSON.parse(p.tags || "[]");
        if (Array.isArray(tags)) add(...tags);
      } catch {
      }
    }
  } else if (scope === "nav") {
    const r = await db.prepare("SELECT description,category FROM links ORDER BY sort,id LIMIT 200").all();
    for (const l of r.results || []) add(l.description, l.category);
  } else if (scope === "sponsor") {
  } else if (scope === "guestbook") {
  }
  return [...new Set(all)].slice(0, 500);
}
async function hash(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", enc2.encode(text)));
  return Array.from(bytes, (x) => x.toString(16).padStart(2, "0")).join("");
}
function splitText(source) {
  const pieces = [];
  let remaining = source;
  while (remaining.length > 350) {
    let cut = 350;
    const front = remaining.slice(0, 350);
    const boundary = Math.max(front.lastIndexOf("\u3002"), front.lastIndexOf("\uFF01"), front.lastIndexOf("\uFF1F"), front.lastIndexOf(". "), front.lastIndexOf(" "));
    if (boundary > 150) cut = boundary + 1;
    pieces.push(remaining.slice(0, cut).trim());
    remaining = remaining.slice(cut).trim();
  }
  if (remaining) pieces.push(remaining);
  return pieces;
}
async function cachedPage(env, texts, target) {
  const entries = await Promise.all(texts.map(async (source) => ({ source, keys: source.length > 6e3 ? [] : await Promise.all(splitText(source).map((p) => hash(`v1:${MODEL}:${direction(source, target)}:${target}:${p}`))) })));
  const keys = [...new Set(entries.flatMap((e) => e.keys))], cache = /* @__PURE__ */ new Map();
  for (let i = 0; i < keys.length; i += 80) {
    const part = keys.slice(i, i + 80);
    const rows2 = await env.DB.prepare(`SELECT key,translated FROM translation_cache WHERE key IN (${part.map(() => "?").join(",")})`).bind(...part).all();
    for (const r of rows2.results || []) cache.set(r.key, r.translated);
  }
  const translations = [];
  let missing = 0;
  for (const e of entries) {
    if (e.keys.length && e.keys.every((k) => cache.has(k))) translations.push({ source: e.source, text: e.keys.map((k) => cache.get(k)).join(target === "en" ? " " : "") });
    else missing++;
  }
  return { translations, next: null, missing };
}
async function warmPublishedPost(env, slug) {
  if (!env.AI) return;
  for (const lang of ["en", "zh"]) {
    let offset = 0;
    for (let i = 0; i < 63; i++) {
      const params = new URLSearchParams({ scope: "post", slug, lang, offset: String(offset) });
      const result = await translatePublicPage(env, params);
      if (result.limited || result.next === null) break;
      offset = result.next;
    }
  }
}
async function translatePublicPage(env, params) {
  const target = params.get("lang");
  const scope = params.get("scope");
  const slug = params.get("slug");
  if (!["en", "zh"].includes(target) || !["home", "blog", "post", "nav", "sponsor", "guestbook"].includes(scope)) return { translations: [], error: "invalid" };
  const offset = Number(params.get("offset") || 0);
  if (!Number.isInteger(offset) || offset < 0 || offset > 500) return { translations: [], error: "invalid" };
  const requested = Number(params.get("limit") || 3);
  const homeLimit = Number.isInteger(requested) ? Math.max(3, Math.min(9, requested)) : 3;
  const texts = (await publicTexts(env, scope, slug, homeLimit)).filter((t) => direction(t, target));
  if (params.get("cached") === "1") return cachedPage(env, texts, target);
  const results = [];
  let limited = false;
  const dailyLimit = Math.min(1e3, Math.max(1, Number.parseInt(env.AI_DAILY_LIMIT || "100", 10) || 100));
  for (const source of texts.slice(offset, offset + PAGE_SIZE)) {
    if (source.length > 6e3) {
      limited = true;
      continue;
    }
    const pieces = splitText(source);
    const translated = [];
    const srcLang = direction(source, target);
    for (const piece of pieces) {
      const key = await hash(`v1:${MODEL}:${srcLang}:${target}:${piece}`);
      const hit = await env.DB.prepare("SELECT translated FROM translation_cache WHERE key=?").bind(key).first();
      if (hit) {
        translated.push(hit.translated);
        continue;
      }
      if (!env.AI) {
        limited = true;
        break;
      }
      const day = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const reservation = await env.DB.prepare("INSERT INTO translation_budget(day,used) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET used=used+1 WHERE used < ? RETURNING used").bind(day, dailyLimit).first();
      if (!reservation) {
        limited = true;
        break;
      }
      try {
        const response3 = await env.AI.run(MODEL, { text: piece, source_lang: srcLang, target_lang: target });
        const text = typeof response3?.translated_text === "string" ? response3.translated_text.trim() : "";
        if (!text || text.length > 1400) {
          limited = true;
          break;
        }
        await env.DB.prepare("INSERT OR IGNORE INTO translation_cache(key,translated,created_ms) VALUES(?,?,?)").bind(key, text, Date.now()).run();
        translated.push(text);
      } catch {
        limited = true;
        break;
      }
    }
    if (translated.length === pieces.length) results.push({ source, text: translated.join(target === "en" ? " " : "") });
  }
  const next = offset + PAGE_SIZE < texts.length ? offset + PAGE_SIZE : null;
  return { translations: results, next, limited };
}

// node_modules/fflate/esm/browser.js
var u8 = Uint8Array;
var u16 = Uint16Array;
var i32 = Int32Array;
var fleb = new u8([
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  1,
  1,
  1,
  1,
  2,
  2,
  2,
  2,
  3,
  3,
  3,
  3,
  4,
  4,
  4,
  4,
  5,
  5,
  5,
  5,
  0,
  /* unused */
  0,
  0,
  /* impossible */
  0
]);
var fdeb = new u8([
  0,
  0,
  0,
  0,
  1,
  1,
  2,
  2,
  3,
  3,
  4,
  4,
  5,
  5,
  6,
  6,
  7,
  7,
  8,
  8,
  9,
  9,
  10,
  10,
  11,
  11,
  12,
  12,
  13,
  13,
  /* unused */
  0,
  0
]);
var clim = new u8([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);
var freb = function(eb, start) {
  var b = new u16(31);
  for (var i = 0; i < 31; ++i) {
    b[i] = start += 1 << eb[i - 1];
  }
  var r = new i32(b[30]);
  for (var i = 1; i < 30; ++i) {
    for (var j = b[i]; j < b[i + 1]; ++j) {
      r[j] = j - b[i] << 5 | i;
    }
  }
  return { b, r };
};
var _a = freb(fleb, 2);
var fl = _a.b;
var revfl = _a.r;
fl[28] = 258, revfl[258] = 28;
var _b = freb(fdeb, 0);
var fd = _b.b;
var revfd = _b.r;
var rev = new u16(32768);
for (i = 0; i < 32768; ++i) {
  x = (i & 43690) >> 1 | (i & 21845) << 1;
  x = (x & 52428) >> 2 | (x & 13107) << 2;
  x = (x & 61680) >> 4 | (x & 3855) << 4;
  rev[i] = ((x & 65280) >> 8 | (x & 255) << 8) >> 1;
}
var x;
var i;
var hMap = (function(cd, mb, r) {
  var s = cd.length;
  var i = 0;
  var l = new u16(mb);
  for (; i < s; ++i) {
    if (cd[i])
      ++l[cd[i] - 1];
  }
  var le = new u16(mb);
  for (i = 1; i < mb; ++i) {
    le[i] = le[i - 1] + l[i - 1] << 1;
  }
  var co;
  if (r) {
    co = new u16(1 << mb);
    var rvb = 15 - mb;
    for (i = 0; i < s; ++i) {
      if (cd[i]) {
        var sv = i << 4 | cd[i];
        var r_1 = mb - cd[i];
        var v = le[cd[i] - 1]++ << r_1;
        for (var m = v | (1 << r_1) - 1; v <= m; ++v) {
          co[rev[v] >> rvb] = sv;
        }
      }
    }
  } else {
    co = new u16(s);
    for (i = 0; i < s; ++i) {
      if (cd[i]) {
        co[i] = rev[le[cd[i] - 1]++] >> 15 - cd[i];
      }
    }
  }
  return co;
});
var flt = new u8(288);
for (i = 0; i < 144; ++i)
  flt[i] = 8;
var i;
for (i = 144; i < 256; ++i)
  flt[i] = 9;
var i;
for (i = 256; i < 280; ++i)
  flt[i] = 7;
var i;
for (i = 280; i < 288; ++i)
  flt[i] = 8;
var i;
var fdt = new u8(32);
for (i = 0; i < 32; ++i)
  fdt[i] = 5;
var i;
var flm = /* @__PURE__ */ hMap(flt, 9, 0);
var fdm = /* @__PURE__ */ hMap(fdt, 5, 0);
var shft = function(p) {
  return (p + 7) / 8 | 0;
};
var slc = function(v, s, e) {
  if (s == null || s < 0)
    s = 0;
  if (e == null || e > v.length)
    e = v.length;
  return new u8(v.subarray(s, e));
};
var ec = [
  "unexpected EOF",
  "invalid block type",
  "invalid length/literal",
  "invalid distance",
  "stream finished",
  "no stream handler",
  ,
  // determined by compression function
  "no callback",
  "invalid UTF-8 data",
  "extra field too long",
  "date not in range 1980-2099",
  "filename too long",
  "stream finishing",
  "invalid zip data"
  // determined by unknown compression method
];
var err = function(ind, msg, nt) {
  var e = new Error(msg || ec[ind]);
  e.code = ind;
  if (Error.captureStackTrace)
    Error.captureStackTrace(e, err);
  if (!nt)
    throw e;
  return e;
};
var wbits = function(d, p, v) {
  v <<= p & 7;
  var o = p / 8 | 0;
  d[o] |= v;
  d[o + 1] |= v >> 8;
};
var wbits16 = function(d, p, v) {
  v <<= p & 7;
  var o = p / 8 | 0;
  d[o] |= v;
  d[o + 1] |= v >> 8;
  d[o + 2] |= v >> 16;
};
var hTree = function(d, mb) {
  var t = [];
  for (var i = 0; i < d.length; ++i) {
    if (d[i])
      t.push({ s: i, f: d[i] });
  }
  var s = t.length;
  var t2 = t.slice();
  if (!s)
    return { t: et, l: 0 };
  if (s == 1) {
    var v = new u8(t[0].s + 1);
    v[t[0].s] = 1;
    return { t: v, l: 1 };
  }
  t.sort(function(a, b) {
    return a.f - b.f;
  });
  t.push({ s: -1, f: 25001 });
  var l = t[0], r = t[1], i0 = 0, i1 = 1, i2 = 2;
  t[0] = { s: -1, f: l.f + r.f, l, r };
  while (i1 != s - 1) {
    l = t[t[i0].f < t[i2].f ? i0++ : i2++];
    r = t[i0 != i1 && t[i0].f < t[i2].f ? i0++ : i2++];
    t[i1++] = { s: -1, f: l.f + r.f, l, r };
  }
  var maxSym = t2[0].s;
  for (var i = 1; i < s; ++i) {
    if (t2[i].s > maxSym)
      maxSym = t2[i].s;
  }
  var tr = new u16(maxSym + 1);
  var mbt = ln(t[i1 - 1], tr, 0);
  if (mbt > mb) {
    var i = 0, dt = 0;
    var lft = mbt - mb, cst = 1 << lft;
    t2.sort(function(a, b) {
      return tr[b.s] - tr[a.s] || a.f - b.f;
    });
    for (; i < s; ++i) {
      var i2_1 = t2[i].s;
      if (tr[i2_1] > mb) {
        dt += cst - (1 << mbt - tr[i2_1]);
        tr[i2_1] = mb;
      } else
        break;
    }
    dt >>= lft;
    while (dt > 0) {
      var i2_2 = t2[i].s;
      if (tr[i2_2] < mb)
        dt -= 1 << mb - tr[i2_2]++ - 1;
      else
        ++i;
    }
    for (; i >= 0 && dt; --i) {
      var i2_3 = t2[i].s;
      if (tr[i2_3] == mb) {
        --tr[i2_3];
        ++dt;
      }
    }
    mbt = mb;
  }
  return { t: new u8(tr), l: mbt };
};
var ln = function(n, l, d) {
  return n.s == -1 ? Math.max(ln(n.l, l, d + 1), ln(n.r, l, d + 1)) : l[n.s] = d;
};
var lc = function(c) {
  var s = c.length;
  while (s && !c[--s])
    ;
  var cl = new u16(++s);
  var cli = 0, cln = c[0], cls = 1;
  var w = function(v) {
    cl[cli++] = v;
  };
  for (var i = 1; i <= s; ++i) {
    if (c[i] == cln && i != s)
      ++cls;
    else {
      if (!cln && cls > 2) {
        for (; cls > 138; cls -= 138)
          w(32754);
        if (cls > 2) {
          w(cls > 10 ? cls - 11 << 5 | 28690 : cls - 3 << 5 | 12305);
          cls = 0;
        }
      } else if (cls > 3) {
        w(cln), --cls;
        for (; cls > 6; cls -= 6)
          w(8304);
        if (cls > 2)
          w(cls - 3 << 5 | 8208), cls = 0;
      }
      while (cls--)
        w(cln);
      cls = 1;
      cln = c[i];
    }
  }
  return { c: cl.subarray(0, cli), n: s };
};
var clen = function(cf, cl) {
  var l = 0;
  for (var i = 0; i < cl.length; ++i)
    l += cf[i] * cl[i];
  return l;
};
var wfblk = function(out, pos, dat) {
  var s = dat.length;
  var o = shft(pos + 2);
  out[o] = s & 255;
  out[o + 1] = s >> 8;
  out[o + 2] = out[o] ^ 255;
  out[o + 3] = out[o + 1] ^ 255;
  for (var i = 0; i < s; ++i)
    out[o + i + 4] = dat[i];
  return (o + 4 + s) * 8;
};
var wblk = function(dat, out, final, syms, lf, df, eb, li, bs, bl, p) {
  wbits(out, p++, final);
  ++lf[256];
  var _a2 = hTree(lf, 15), dlt = _a2.t, mlb = _a2.l;
  var _b2 = hTree(df, 15), ddt = _b2.t, mdb = _b2.l;
  var _c = lc(dlt), lclt = _c.c, nlc = _c.n;
  var _d = lc(ddt), lcdt = _d.c, ndc = _d.n;
  var lcfreq = new u16(19);
  for (var i = 0; i < lclt.length; ++i)
    ++lcfreq[lclt[i] & 31];
  for (var i = 0; i < lcdt.length; ++i)
    ++lcfreq[lcdt[i] & 31];
  var _e = hTree(lcfreq, 7), lct = _e.t, mlcb = _e.l;
  var nlcc = 19;
  for (; nlcc > 4 && !lct[clim[nlcc - 1]]; --nlcc)
    ;
  var flen = bl + 5 << 3;
  var ftlen = clen(lf, flt) + clen(df, fdt) + eb;
  var dtlen = clen(lf, dlt) + clen(df, ddt) + eb + 14 + 3 * nlcc + clen(lcfreq, lct) + 2 * lcfreq[16] + 3 * lcfreq[17] + 7 * lcfreq[18];
  if (bs >= 0 && flen <= ftlen && flen <= dtlen)
    return wfblk(out, p, dat.subarray(bs, bs + bl));
  var lm, ll, dm, dl;
  wbits(out, p, 1 + (dtlen < ftlen)), p += 2;
  if (dtlen < ftlen) {
    lm = hMap(dlt, mlb, 0), ll = dlt, dm = hMap(ddt, mdb, 0), dl = ddt;
    var llm = hMap(lct, mlcb, 0);
    wbits(out, p, nlc - 257);
    wbits(out, p + 5, ndc - 1);
    wbits(out, p + 10, nlcc - 4);
    p += 14;
    for (var i = 0; i < nlcc; ++i)
      wbits(out, p + 3 * i, lct[clim[i]]);
    p += 3 * nlcc;
    var lcts = [lclt, lcdt];
    for (var it = 0; it < 2; ++it) {
      var clct = lcts[it];
      for (var i = 0; i < clct.length; ++i) {
        var len = clct[i] & 31;
        wbits(out, p, llm[len]), p += lct[len];
        if (len > 15)
          wbits(out, p, clct[i] >> 5 & 127), p += clct[i] >> 12;
      }
    }
  } else {
    lm = flm, ll = flt, dm = fdm, dl = fdt;
  }
  for (var i = 0; i < li; ++i) {
    var sym = syms[i];
    if (sym > 255) {
      var len = sym >> 18 & 31;
      wbits16(out, p, lm[len + 257]), p += ll[len + 257];
      if (len > 7)
        wbits(out, p, sym >> 23 & 31), p += fleb[len];
      var dst = sym & 31;
      wbits16(out, p, dm[dst]), p += dl[dst];
      if (dst > 3)
        wbits16(out, p, sym >> 5 & 8191), p += fdeb[dst];
    } else {
      wbits16(out, p, lm[sym]), p += ll[sym];
    }
  }
  wbits16(out, p, lm[256]);
  return p + ll[256];
};
var deo = /* @__PURE__ */ new i32([65540, 131080, 131088, 131104, 262176, 1048704, 1048832, 2114560, 2117632]);
var et = /* @__PURE__ */ new u8(0);
var dflt = function(dat, lvl, plvl, pre, post, st) {
  var s = st.z || dat.length;
  var o = new u8(pre + s + 5 * (1 + Math.ceil(s / 7e3)) + post);
  var w = o.subarray(pre, o.length - post);
  var lst = st.l;
  var pos = (st.r || 0) & 7;
  if (lvl) {
    if (pos)
      w[0] = st.r >> 3;
    var opt = deo[lvl - 1];
    var n = opt >> 13, c = opt & 8191;
    var msk_1 = (1 << plvl) - 1;
    var prev = st.p || new u16(32768), head = st.h || new u16(msk_1 + 1);
    var bs1_1 = Math.ceil(plvl / 3), bs2_1 = 2 * bs1_1;
    var hsh = function(i2) {
      return (dat[i2] ^ dat[i2 + 1] << bs1_1 ^ dat[i2 + 2] << bs2_1) & msk_1;
    };
    var syms = new i32(25e3);
    var lf = new u16(288), df = new u16(32);
    var lc_1 = 0, eb = 0, i = st.i || 0, li = 0, wi = st.w || 0, bs = 0;
    for (; i + 2 < s; ++i) {
      var hv = hsh(i);
      var imod = i & 32767, pimod = head[hv];
      prev[imod] = pimod;
      head[hv] = imod;
      if (wi <= i) {
        var rem = s - i;
        if ((lc_1 > 7e3 || li > 24576) && (rem > 423 || !lst)) {
          pos = wblk(dat, w, 0, syms, lf, df, eb, li, bs, i - bs, pos);
          li = lc_1 = eb = 0, bs = i;
          for (var j = 0; j < 286; ++j)
            lf[j] = 0;
          for (var j = 0; j < 30; ++j)
            df[j] = 0;
        }
        var l = 2, d = 0, ch_1 = c, dif = imod - pimod & 32767;
        if (rem > 2 && hv == hsh(i - dif)) {
          var maxn = Math.min(n, rem) - 1;
          var maxd = Math.min(32767, i);
          var ml = Math.min(258, rem);
          while (dif <= maxd && --ch_1 && imod != pimod) {
            if (dat[i + l] == dat[i + l - dif]) {
              var nl = 0;
              for (; nl < ml && dat[i + nl] == dat[i + nl - dif]; ++nl)
                ;
              if (nl > l) {
                l = nl, d = dif;
                if (nl > maxn)
                  break;
                var mmd = Math.min(dif, nl - 2);
                var md = 0;
                for (var j = 0; j < mmd; ++j) {
                  var ti = i - dif + j & 32767;
                  var pti = prev[ti];
                  var cd = ti - pti & 32767;
                  if (cd > md)
                    md = cd, pimod = ti;
                }
              }
            }
            imod = pimod, pimod = prev[imod];
            dif += imod - pimod & 32767;
          }
        }
        if (d) {
          syms[li++] = 268435456 | revfl[l] << 18 | revfd[d];
          var lin = revfl[l] & 31, din = revfd[d] & 31;
          eb += fleb[lin] + fdeb[din];
          ++lf[257 + lin];
          ++df[din];
          wi = i + l;
          ++lc_1;
        } else {
          syms[li++] = dat[i];
          ++lf[dat[i]];
        }
      }
    }
    for (i = Math.max(i, wi); i < s; ++i) {
      syms[li++] = dat[i];
      ++lf[dat[i]];
    }
    pos = wblk(dat, w, lst, syms, lf, df, eb, li, bs, i - bs, pos);
    if (!lst) {
      st.r = pos & 7 | w[pos / 8 | 0] << 3;
      pos -= 7;
      st.h = head, st.p = prev, st.i = i, st.w = wi;
    }
  } else {
    for (var i = st.w || 0; i < s + lst; i += 65535) {
      var e = i + 65535;
      if (e >= s) {
        w[pos / 8 | 0] = lst;
        e = s;
      }
      pos = wfblk(w, pos + 1, dat.subarray(i, e));
    }
    st.i = s;
  }
  return slc(o, 0, pre + shft(pos) + post);
};
var crct = /* @__PURE__ */ (function() {
  var t = new Int32Array(256);
  for (var i = 0; i < 256; ++i) {
    var c = i, k = 9;
    while (--k)
      c = (c & 1 && -306674912) ^ c >>> 1;
    t[i] = c;
  }
  return t;
})();
var crc = function() {
  var c = -1;
  return {
    p: function(d) {
      var cr = c;
      for (var i = 0; i < d.length; ++i)
        cr = crct[cr & 255 ^ d[i]] ^ cr >>> 8;
      c = cr;
    },
    d: function() {
      return ~c;
    }
  };
};
var dopt = function(dat, opt, pre, post, st) {
  if (!st) {
    st = { l: 1 };
    if (opt.dictionary) {
      var dict = opt.dictionary.subarray(-32768);
      var newDat = new u8(dict.length + dat.length);
      newDat.set(dict);
      newDat.set(dat, dict.length);
      dat = newDat;
      st.w = dict.length;
    }
  }
  return dflt(dat, opt.level == null ? 6 : opt.level, opt.mem == null ? st.l ? Math.ceil(Math.max(8, Math.min(13, Math.log(dat.length))) * 1.5) : 20 : 12 + opt.mem, pre, post, st);
};
var mrg = function(a, b) {
  var o = {};
  for (var k in a)
    o[k] = a[k];
  for (var k in b)
    o[k] = b[k];
  return o;
};
var wbytes = function(d, b, v) {
  for (; v; ++b)
    d[b] = v, v >>>= 8;
};
function deflateSync(data, opts) {
  return dopt(data, opts || {}, 0, 0);
}
var fltn = function(d, p, t, o) {
  for (var k in d) {
    var val = d[k], n = p + k, op = o;
    if (Array.isArray(val))
      op = mrg(o, val[1]), val = val[0];
    if (ArrayBuffer.isView(val))
      t[n] = [val, op];
    else {
      t[n += "/"] = [new u8(0), op];
      fltn(val, n, t, o);
    }
  }
};
var te = typeof TextEncoder != "undefined" && /* @__PURE__ */ new TextEncoder();
var td = typeof TextDecoder != "undefined" && /* @__PURE__ */ new TextDecoder();
var tds = 0;
try {
  td.decode(et, { stream: true });
  tds = 1;
} catch (e) {
}
function strToU8(str, latin1) {
  if (latin1) {
    var ar_1 = new u8(str.length);
    for (var i = 0; i < str.length; ++i)
      ar_1[i] = str.charCodeAt(i);
    return ar_1;
  }
  if (te)
    return te.encode(str);
  var l = str.length;
  var ar = new u8(str.length + (str.length >> 1));
  var ai = 0;
  var w = function(v) {
    ar[ai++] = v;
  };
  for (var i = 0; i < l; ++i) {
    if (ai + 5 > ar.length) {
      var n = new u8(ai + 8 + (l - i << 1));
      n.set(ar);
      ar = n;
    }
    var c = str.charCodeAt(i);
    if (c < 128 || latin1)
      w(c);
    else if (c < 2048)
      w(192 | c >> 6), w(128 | c & 63);
    else if (c > 55295 && c < 57344)
      c = 65536 + (c & 1023 << 10) | str.charCodeAt(++i) & 1023, w(240 | c >> 18), w(128 | c >> 12 & 63), w(128 | c >> 6 & 63), w(128 | c & 63);
    else
      w(224 | c >> 12), w(128 | c >> 6 & 63), w(128 | c & 63);
  }
  return slc(ar, 0, ai);
}
var exfl = function(ex) {
  var le = 0;
  if (ex) {
    for (var k in ex) {
      var l = ex[k].length;
      if (l > 65535)
        err(9);
      le += l + 4;
    }
  }
  return le;
};
var wzh = function(d, b, f, fn, u, c, ce, co) {
  var fl2 = fn.length, ex = f.extra, col = co && co.length;
  var exl = exfl(ex);
  wbytes(d, b, ce != null ? 33639248 : 67324752), b += 4;
  if (ce != null)
    d[b++] = 20, d[b++] = f.os;
  d[b] = 20, b += 2;
  d[b++] = f.flag << 1 | (c < 0 && 8), d[b++] = u && 8;
  d[b++] = f.compression & 255, d[b++] = f.compression >> 8;
  var dt = new Date(f.mtime == null ? Date.now() : f.mtime), y = dt.getFullYear() - 1980;
  if (y < 0 || y > 119)
    err(10);
  wbytes(d, b, y << 25 | dt.getMonth() + 1 << 21 | dt.getDate() << 16 | dt.getHours() << 11 | dt.getMinutes() << 5 | dt.getSeconds() >> 1), b += 4;
  if (c != -1) {
    wbytes(d, b, f.crc);
    wbytes(d, b + 4, c < 0 ? -c - 2 : c);
    wbytes(d, b + 8, f.size);
  }
  wbytes(d, b + 12, fl2);
  wbytes(d, b + 14, exl), b += 16;
  if (ce != null) {
    wbytes(d, b, col);
    wbytes(d, b + 6, f.attrs);
    wbytes(d, b + 10, ce), b += 14;
  }
  d.set(fn, b);
  b += fl2;
  if (exl) {
    for (var k in ex) {
      var exf = ex[k], l = exf.length;
      wbytes(d, b, +k);
      wbytes(d, b + 2, l);
      d.set(exf, b + 4), b += 4 + l;
    }
  }
  if (col)
    d.set(co, b), b += col;
  return b;
};
var wzf = function(o, b, c, d, e) {
  wbytes(o, b, 101010256);
  wbytes(o, b + 8, c);
  wbytes(o, b + 10, c);
  wbytes(o, b + 12, d);
  wbytes(o, b + 16, e);
};
function zipSync(data, opts) {
  if (!opts)
    opts = {};
  var r = {};
  var files = [];
  fltn(data, "", r, opts);
  var o = 0;
  var tot = 0;
  for (var fn in r) {
    var _a2 = r[fn], file = _a2[0], p = _a2[1];
    var compression = p.level == 0 ? 0 : 8;
    var f = strToU8(fn), s = f.length;
    var com = p.comment, m = com && strToU8(com), ms = m && m.length;
    var exl = exfl(p.extra);
    if (s > 65535)
      err(11);
    var d = compression ? deflateSync(file, p) : file, l = d.length;
    var c = crc();
    c.p(file);
    files.push(mrg(p, {
      size: file.length,
      crc: c.d(),
      c: d,
      f,
      m,
      u: s != fn.length || m && com.length != ms,
      o,
      compression
    }));
    o += 30 + s + exl + l;
    tot += 76 + 2 * (s + exl) + (ms || 0) + l;
  }
  var out = new u8(tot + 22), oe = o, cdl = tot - o;
  for (var i = 0; i < files.length; ++i) {
    var f = files[i];
    wzh(out, f.o, f, f.f, f.u, f.c.length);
    var badd = 30 + f.f.length + exfl(f.extra);
    out.set(f.c, f.o + badd);
    wzh(out, o, f, f.f, f.u, f.c.length, f.o, f.m), o += 16 + badd + (f.m ? f.m.length : 0);
  }
  wzf(out, o, files.length, cdl, oe);
  return out;
}

// app/backup.js
var MAX = 40 * 1024 * 1024;
var uuid = /^[0-9a-f-]{36}$/;
function base64(bytes) {
  let out = "";
  const a = new Uint8Array(bytes);
  for (let i = 0; i < a.length; i += 8192) out += String.fromCharCode(...a.subarray(i, i + 8192));
  return btoa(out);
}
function unbase64(s) {
  const v = atob(s);
  return Uint8Array.from(v, (c) => c.charCodeAt(0));
}
function response(bytes, name) {
  return new Response(bytes, { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
async function rows(db, table) {
  return (await db.prepare(`SELECT * FROM ${table}`).all()).results || [];
}
async function exportData(env, format) {
  const db = env.DB;
  const posts = await rows(db, "posts"), media = await rows(db, "media");
  const locations = await rows(db, "media_locations");
  let total = media.reduce((n, m) => n + m.data.length, 0);
  for (const location of locations) {
    const image = await readImage(env, location.id);
    if (!image) throw Error("\u5916\u90E8\u56FE\u7247\u7F3A\u5931\uFF0C\u65E0\u6CD5\u751F\u6210\u5B8C\u6574\u5907\u4EFD");
    total += image.data.length;
    if (total > MAX) throw Error("\u56FE\u7247\u6570\u636E\u8D85\u8FC7\u5907\u4EFD\u4E0A\u9650\uFF0C\u8BF7\u5907\u4EFD D1 \u53CA\u5916\u90E8\u5B58\u50A8");
    media.push({ id: location.id, type: image.type, data: image.data });
  }
  const files = {};
  if (format === "backup") {
    const translations = await rows(db, "translation_cache");
    if (posts.length + media.length + translations.length > 4e3) throw Error("\u5907\u4EFD\u9879\u76EE\u8D85\u8FC7 4000 \u6761\uFF0C\u8BF7\u4F7F\u7528 D1 \u6570\u636E\u5E93\u5907\u4EFD\u3002");
    const data = { format: "chat-blog-backup", version: 1, createdAt: (/* @__PURE__ */ new Date()).toISOString(), posts, media: media.map((m) => ({ id: m.id, type: m.type, data: base64(m.data) })), translations };
    const encoded = strToU8(JSON.stringify(data));
    if (encoded.length > MAX) throw Error("\u5907\u4EFD\u8D85\u8FC7 40 MB\uFF0C\u8BF7\u4F7F\u7528 D1 \u6570\u636E\u5E93\u5907\u4EFD\u3002");
    files["backup.json"] = encoded;
  } else if (format === "markdown") {
    const mediaPaths = /* @__PURE__ */ new Map();
    for (const m of media) {
      const ext = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" }[m.type] || "bin";
      const path = `media/${m.id}.${ext}`;
      mediaPaths.set(m.id, path);
      files[path] = new Uint8Array(m.data);
    }
    for (let i = 0; i < posts.length; i++) {
      const p = posts[i];
      const safe = (x) => JSON.stringify(String(x ?? "").replace(/[\r\n]+/g, " "));
      let body = p.content_md.replace(/\/media\/([0-9a-f-]{36})/g, (all, id) => mediaPaths.has(id) ? "../" + mediaPaths.get(id) : all);
      let meta2 = `---
title: ${safe(p.title)}
slug: ${safe(p.slug)}
date: ${safe(p.created_at)}
draft: ${p.draft ? "true" : "false"}
summary: ${safe(p.summary)}
tags: ${p.tags}
cover: ${safe((p.cover || "").replace(/\/media\/([0-9a-f-]{36})/g, (all, id) => mediaPaths.has(id) ? "../" + mediaPaths.get(id) : all))}
---

`;
      files[`posts/${String(i + 1).padStart(5, "0")}-${p.slug.replace(/[^\p{L}\p{N}_.-]/gu, "_")}.md`] = strToU8(meta2 + body);
    }
    files["README.txt"] = strToU8("Markdown files in posts/, uploaded images in media/. External images remain URLs. Includes drafts. ZIP is intended for portability, not lossless restore; use the backup ZIP to restore.");
    if (Object.values(files).reduce((n, x) => n + x.length, 0) > MAX) throw Error("\u5BFC\u51FA\u8D85\u8FC7 40 MB\uFF0C\u8BF7\u4F7F\u7528 D1 \u6570\u636E\u5E93\u5907\u4EFD\u3002");
  } else throw Error("\u672A\u77E5\u5BFC\u51FA\u683C\u5F0F");
  return response(zipSync(files, { level: 0 }), `chat-blog-${format}.zip`);
}
async function restoreData(env, file) {
  const db = env.DB;
  if (file.size > MAX + 1024 * 1024) throw Error("\u5907\u4EFD\u6587\u4EF6\u8D85\u8FC7\u4E0A\u9650");
  const entries = await unzip(await file.arrayBuffer(), { maxFiles: 1, maxFile: MAX, maxTotal: MAX });
  if (entries.length !== 1 || entries[0].path !== "backup.json") throw Error("\u4E0D\u662F\u672C\u535A\u5BA2\u7684\u5907\u4EFD ZIP");
  const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(entries[0].data));
  if (data.format !== "chat-blog-backup" || data.version !== 1 || !Array.isArray(data.posts) || !Array.isArray(data.media) || !Array.isArray(data.translations)) throw Error("\u5907\u4EFD\u683C\u5F0F\u65E0\u6548");
  if (data.posts.length + data.media.length + data.translations.length > 4e3) throw Error("\u5907\u4EFD\u9879\u76EE\u8FC7\u591A\uFF0C\u8BF7\u4F7F\u7528 D1 \u6570\u636E\u5E93\u5907\u4EFD\u6062\u590D");
  const fields = ["slug", "title", "summary", "tags", "cover", "content_md", "content_html", "toc", "draft", "words", "minutes", "views", "created_at", "updated_at"];
  const statements = [];
  const seen = /* @__PURE__ */ new Set();
  for (const m of data.media) {
    if (!m || !uuid.test(m.id) || seen.has(m.id) || typeof m.data !== "string" || m.data.length > 7e5) throw Error("\u5907\u4EFD\u56FE\u7247\u65E0\u6548");
    seen.add(m.id);
    const bytes = unbase64(m.data);
    if (bytes.length > 512e3 || imageType(bytes) !== m.type) throw Error("\u5907\u4EFD\u56FE\u7247\u683C\u5F0F\u65E0\u6548");
    const old = await readImage(env, m.id);
    if (old && (old.type !== m.type || base64(old.data) !== m.data)) throw Error("\u56FE\u7247 ID \u51B2\u7A81\uFF0C\u672A\u5199\u5165\u4EFB\u4F55\u6570\u636E");
    if (!old) statements.push(db.prepare("INSERT INTO media(id,type,data) VALUES(?,?,?)").bind(m.id, m.type, Array.from(bytes)));
  }
  const existing = new Set((await db.prepare("SELECT slug FROM posts").all()).results.map((x) => x.slug));
  let inserted = 0, skipped = 0;
  seen.clear();
  for (const p of data.posts) {
    if (!p || typeof p.slug !== "string" || !p.slug || p.slug.length > 200 || seen.has(p.slug) || fields.some((k) => p[k] === void 0 || p[k] === null) || ["slug", "title", "summary", "tags", "cover", "content_md", "content_html", "toc", "created_at", "updated_at"].some((k) => typeof p[k] !== "string") || ["draft", "words", "minutes", "views"].some((k) => !Number.isSafeInteger(p[k]))) throw Error("\u5907\u4EFD\u6587\u7AE0\u6570\u636E\u65E0\u6548");
    try {
      if (!Array.isArray(JSON.parse(p.tags)) || !Array.isArray(JSON.parse(p.toc))) throw Error();
    } catch {
      throw Error("\u5907\u4EFD\u6587\u7AE0\u5143\u6570\u636E\u65E0\u6548");
    }
    seen.add(p.slug);
    if (existing.has(p.slug)) {
      skipped++;
      continue;
    }
    inserted++;
    statements.push(db.prepare(`INSERT INTO posts (${fields.join(",")}) VALUES (${fields.map(() => "?").join(",")})`).bind(...fields.map((x) => p[x])));
  }
  for (const t of data.translations) {
    if (!t || !/^[a-f0-9]{64}$/.test(t.key) || typeof t.translated !== "string" || t.translated.length > 1400 || !Number.isSafeInteger(t.created_ms)) throw Error("\u8BD1\u6587\u7F13\u5B58\u65E0\u6548");
    statements.push(db.prepare("INSERT OR IGNORE INTO translation_cache(key,translated,created_ms) VALUES(?,?,?)").bind(t.key, t.translated, t.created_ms));
  }
  if (statements.length) await db.batch(statements);
  return { inserted, skipped, images: data.media.length, translations: data.translations.length };
}

// app/themes.js
var decoder2 = new TextDecoder("utf-8", { fatal: true });
async function installTheme(db, file) {
  if (file.size > 128 * 1024) throw Error("\u4E3B\u9898\u5305\u4E0D\u80FD\u8D85\u8FC7 128 KB");
  const entries = await unzip(await file.arrayBuffer(), { maxFiles: 2, maxFile: 65536, maxTotal: 1e5 });
  if (entries.length !== 2 || !entries.some((e) => e.path === "theme.json") || !entries.some((e) => e.path === "theme.css")) throw Error("\u4E3B\u9898\u5305\u6839\u76EE\u5F55\u5FC5\u987B\u53EA\u6709 theme.json \u548C theme.css");
  const config = JSON.parse(decoder2.decode(entries.find((e) => e.path === "theme.json").data));
  const css = decoder2.decode(entries.find((e) => e.path === "theme.css").data);
  if (typeof config.name !== "string" || !config.name.trim() || config.name.length > 80 || config.version !== 1) throw Error("\u4E3B\u9898\u540D\u79F0\u6216\u7248\u672C\u65E0\u6548");
  if (!css.trim() || /\\/.test(css) || /@(?!media\b|supports\b|keyframes\b|container\b)/i.test(css) || /url\s*\(|expression\s*\(|behavior\s*:|<\/?style/i.test(css)) throw Error("\u4E3B\u9898 CSS \u4E0D\u652F\u6301\u8BE5 @ \u89C4\u5219\u3001\u53CD\u659C\u6760\u6216 url()\uFF1B\u80CC\u666F\u56FE\u7247\u8BF7\u5728\u540E\u53F0\u8BBE\u7F6E");
  const id = crypto.randomUUID();
  await db.prepare("INSERT INTO themes(id,name,css,created_ms) VALUES(?,?,?,?)").bind(id, config.name.trim(), css, Date.now()).run();
  return { id, name: config.name.trim() };
}

// app/favicon.js
function safeWebsite(value) {
  try {
    const u = new URL(value), host = u.hostname.toLowerCase();
    if (u.protocol !== "https:" || u.username || u.password || u.port || !host.includes(".") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost") || /^[\d.]+$/.test(host) || host.includes(":")) return null;
    return u;
  } catch {
    return null;
  }
}
function faviconCandidates(html2, current, original) {
  const candidates = [];
  const fallback = `${original.origin}/favicon.ico`;
  let base = current;
  const baseTag = String(html2).match(/<base\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  if (baseTag) {
    try {
      const u = safeWebsite(new URL(baseTag[1] ?? baseTag[2] ?? baseTag[3], current).href);
      if (u && u.hostname === current.hostname) base = u;
    } catch {
    }
  }
  for (const m of String(html2).matchAll(/<link\b[^>]{0,4096}>/gi)) {
    const attrs = {};
    for (const a of m[0].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) attrs[a[1].toLowerCase()] = (a[2] ?? a[3] ?? a[4]).replace(/&amp;/g, "&");
    const rel = (attrs.rel || "").toLowerCase().split(/\s+/), normal = rel.includes("icon"), apple = rel.includes("apple-touch-icon") || rel.includes("apple-touch-icon-precomposed");
    if (!normal && !apple || !attrs.href) continue;
    try {
      const url = safeWebsite(new URL(attrs.href, base).href);
      if (!url) continue;
      const size = Math.max(0, ...Array.from((attrs.sizes || "").matchAll(/(\d+)x\d+/g), (v) => Number(v[1])));
      const score = (normal ? 1e3 : 0) + (attrs.type === "image/svg+xml" || /\.svg(?:[?#]|$)/i.test(url.href) ? 160 : 0) + (size >= 32 ? 100 : 0) + Math.min(size, 256);
      candidates.push({ url: url.href, score });
    } catch {
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const ordered = [...new Set(candidates.map((x) => x.url))].filter((x) => x !== fallback).slice(0, 5);
  return [...ordered, fallback];
}

// app/index.js
var json = (data, init = {}) => new Response(JSON.stringify(data), {
  ...init,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...init.headers || {} }
});
var fail = (message, status = 400) => json({ error: message }, { status });
async function handleApi({ request, env, waitUntil }) {
  const warm = (slugs) => {
    if (!env.AI || !waitUntil) return;
    waitUntil((async () => {
      for (const slug of slugs) await warmPublishedPost(env, slug);
    })().catch((e) => console.error("translation warmup failed", e)));
  };
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/, "").replace(/\/+$/, "");
  const seg = path ? path.split("/") : [];
  const method = request.method.toUpperCase();
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && request.headers.get("origin") !== url.origin) return fail("\u8BF7\u6C42\u6765\u6E90\u4E0D\u6B63\u786E", 403);
  if (method === "OPTIONS") return new Response(null, { status: 204 });
  if (!env.DB) return fail("\u6CA1\u6709\u7ED1\u5B9A D1 \u6570\u636E\u5E93\uFF08\u53D8\u91CF\u540D DB\uFF09\uFF0C\u8BF7\u68C0\u67E5 Cloudflare Pages \u63A7\u5236\u53F0\u7ED1\u5B9A", 500);
  await ensureSchema(env.DB);
  try {
    if (seg[0] === "theme.css" && method === "GET") {
      const setting = await getSettings(env.DB, "appearance");
      const theme = setting?.themeId ? await env.DB.prepare("SELECT css FROM themes WHERE id=?").bind(setting.themeId).first() : null;
      return new Response(theme?.css || "", { headers: { "content-type": "text/css; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    }
    if (seg[0] === "translation" && seg.length === 1 && method === "GET") {
      const result = await translatePublicPage(env, url.searchParams);
      return json(result);
    }
    if (seg[0] === "guestbook" && seg.length === 1 && method === "GET") {
      const { results } = await env.DB.prepare("SELECT id,name,body,created_ms FROM guest_messages WHERE approved=1 ORDER BY created_ms DESC LIMIT 50").all();
      return json({ messages: results || [], siteKey: env.TURNSTILE_SITE_KEY || "" });
    }
    if (seg[0] === "guestbook" && seg.length === 1 && method === "POST") {
      if (!env.TURNSTILE_SITE_KEY || !env.TURNSTILE_SECRET_KEY || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return fail("\u7559\u8A00\u529F\u80FD\u5C1A\u672A\u914D\u7F6E\uFF0C\u8BF7\u8054\u7CFB\u7AD9\u957F\u3002", 503);
      const ip = request.headers.get("CF-Connecting-IP");
      if (!ip) return fail("\u76EE\u524D\u6B63\u5FD9\uFF0C\u8BF7\u7A0D\u540E\u518D\u53D1\u3002", 429);
      if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return fail("\u8BF7\u6C42\u683C\u5F0F\u4E0D\u6B63\u786E", 415);
      let body;
      try {
        body = JSON.parse(await readLimited(request, 4096));
      } catch {
        return fail("\u8BF7\u6C42\u5185\u5BB9\u8FC7\u5927\u6216\u683C\u5F0F\u4E0D\u6B63\u786E", 400);
      }
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const text = typeof body.body === "string" ? body.body.trim() : "";
      const token = typeof body.token === "string" ? body.token : "";
      if (body.website || !name || Array.from(name).length > 30 || !text || Array.from(text).length > 500 || !token || token.length > 2048) return fail("\u8BF7\u586B\u5199\u6635\u79F0\u3001\u7559\u8A00\u5E76\u5B8C\u6210\u9A8C\u8BC1\u3002");
      const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token, remoteip: ip });
      let verified;
      try {
        const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form, signal: AbortSignal.timeout(5e3) });
        verified = await r.json();
      } catch {
        return fail("\u9A8C\u8BC1\u6682\u65F6\u4E0D\u53EF\u7528\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5\u3002", 503);
      }
      if (!verified.success || verified.hostname !== url.hostname) return fail("\u9A8C\u8BC1\u672A\u901A\u8FC7\uFF0C\u8BF7\u91CD\u65B0\u9A8C\u8BC1\u3002", 403);
      const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.SESSION_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const hash2 = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("guestbook:" + ip)))).map((x) => x.toString(16).padStart(2, "0")).join("");
      try {
        await env.DB.prepare("INSERT INTO guest_messages(id,name,body,created_ms,ip_hash) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(), name, text, Date.now(), hash2).run();
      } catch (e) {
        if (String(e).includes("guest_busy")) return fail("\u76EE\u524D\u6B63\u5FD9\uFF0C\u8BF7\u7A0D\u540E\u518D\u53D1\u3002", 429);
        throw e;
      }
      return json({ ok: true });
    }
    if (seg[0] === "link-icon" && seg.length === 2 && method === "GET") return await resolveLinkIcon(env, seg[1]);
    if (seg[0] === "login" && method === "POST") {
      let body;
      try {
        body = JSON.parse(await readLimited(request, 4096));
      } catch {
        return fail("\u767B\u5F55\u8BF7\u6C42\u683C\u5F0F\u9519\u8BEF\u6216\u8FC7\u5927", 400);
      }
      const expected = env.ADMIN_PASSWORD;
      if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return fail("\u8BF7\u8BBE\u7F6E\u81F3\u5C11 32 \u4F4D\u7684 SESSION_SECRET", 500);
      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      const now = Date.now();
      await env.DB.prepare(`INSERT INTO login_attempts (ip,attempts,until_ms) VALUES (?,1,?) ON CONFLICT(ip) DO UPDATE SET attempts=CASE WHEN until_ms < ? THEN 1 ELSE attempts+1 END, until_ms=CASE WHEN until_ms < ? THEN excluded.until_ms ELSE until_ms END`).bind(ip, now + 9e5, now, now).run();
      const attempt = await env.DB.prepare("SELECT attempts,until_ms FROM login_attempts WHERE ip=?").bind(ip).first();
      if (attempt.attempts > 8 && attempt.until_ms > now) return fail("\u5C1D\u8BD5\u6B21\u6570\u8FC7\u591A\uFF0C\u8BF7 15 \u5206\u949F\u540E\u518D\u8BD5", 429);
      if (!expected || expected.length < 16) return fail("\u8BF7\u8BBE\u7F6E\u81F3\u5C11 16 \u4F4D\u7684 ADMIN_PASSWORD", 500);
      if (!safeEqual(body.password, expected)) return fail("\u5BC6\u7801\u4E0D\u6B63\u786E", 401);
      await env.DB.prepare("DELETE FROM login_attempts WHERE ip=?").bind(ip).run();
      const secret = env.SESSION_SECRET;
      const token = await createSession(secret, { admin: true });
      return json({ ok: true }, { headers: { "set-cookie": sessionCookie(token) } });
    }
    if (seg[0] === "logout" && method === "POST") {
      return json({ ok: true }, { headers: { "set-cookie": sessionCookie("", { clear: true }) } });
    }
    if (seg[0] === "me") {
      return json({ admin: await isAuthed(request, env) });
    }
    if (seg[0] === "bootstrap") {
      const [site, sponsor] = await Promise.all([getSettings(env.DB, "site"), getSettings(env.DB, "sponsor")]);
      const tags = await tagStats(env.DB);
      const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM posts WHERE draft = 0").first();
      const links = await env.DB.prepare("SELECT * FROM links ORDER BY sort ASC, id ASC").all();
      return json({
        site,
        sponsor,
        tags,
        stats: { posts: count?.n || 0, tags: tags.length },
        links: (links.results || []).map(rowToLink)
      });
    }
    if (seg[0] === "posts" && seg.length === 1 && method === "GET") {
      const authed = await isAuthed(request, env);
      const tag2 = url.searchParams.get("tag");
      const q = url.searchParams.get("q");
      const includeDrafts = authed && url.searchParams.get("drafts") === "1";
      const limit = Math.min(Number(url.searchParams.get("limit") || 100), 200);
      let sql = "SELECT slug,title,summary,tags,cover,draft,words,minutes,views,created_at,updated_at FROM posts WHERE 1=1";
      const params = [];
      if (!includeDrafts) sql += " AND draft = 0";
      if (tag2) {
        sql += " AND EXISTS (SELECT 1 FROM json_each(posts.tags) WHERE value = ?)";
        params.push(tag2);
      }
      if (q && new TextEncoder().encode(q).length > 48) return fail("\u641C\u7D22\u8BCD\u8FC7\u957F\uFF0C\u8BF7\u7F29\u77ED\u5230 48 \u5B57\u8282\u4EE5\u5185");
      if (q) {
        sql += " AND (lower(title) LIKE ? OR lower(summary) LIKE ? OR lower(content_md) LIKE ?)";
        const like = `%${q.toLowerCase()}%`;
        params.push(like, like, like);
      }
      sql += " ORDER BY created_at DESC LIMIT ?";
      params.push(limit);
      const { results } = await env.DB.prepare(sql).bind(...params).all();
      return json({ posts: (results || []).map((r) => rowToPost(r)) });
    }
    if (seg[0] === "posts" && seg.length === 2 && method === "GET") {
      const slug = decodeURIComponent(seg[1]);
      const row = await env.DB.prepare("SELECT * FROM posts WHERE slug = ?").bind(slug).first();
      if (!row) return fail("\u6587\u7AE0\u4E0D\u5B58\u5728", 404);
      const authed = await isAuthed(request, env);
      if (row.draft && !authed) return fail("\u6587\u7AE0\u4E0D\u5B58\u5728", 404);
      const post = rowToPost(row, { withContent: true });
      const prev = await env.DB.prepare(
        "SELECT slug,title FROM posts WHERE draft = 0 AND created_at < ? ORDER BY created_at DESC LIMIT 1"
      ).bind(row.created_at).first();
      const next = await env.DB.prepare(
        "SELECT slug,title FROM posts WHERE draft = 0 AND created_at > ? ORDER BY created_at ASC LIMIT 1"
      ).bind(row.created_at).first();
      return json({ post, prev, next });
    }
    if (seg[0] === "posts" && seg.length === 3 && seg[2] === "view" && method === "POST") {
      await env.DB.prepare("UPDATE posts SET views = views + 1 WHERE slug = ?").bind(decodeURIComponent(seg[1])).run();
      return json({ ok: true });
    }
    if (!await isAuthed(request, env)) return fail("\u672A\u767B\u5F55", 401);
    if (seg[0] === "storage" && method === "GET") {
      const setting = await getSettings(env.DB, "storage");
      return json({ provider: setting?.provider || "d1", available: { d1: true, r2: storageAvailable(env, "r2"), github: storageAvailable(env, "github") } });
    }
    if (seg[0] === "storage" && method === "PUT") {
      const body = await request.json().catch(() => ({}));
      if (!["d1", "r2", "github"].includes(body.provider) || !storageAvailable(env, body.provider)) return fail("\u6240\u9009\u5B58\u50A8\u672A\u914D\u7F6E\uFF0C\u8BF7\u68C0\u67E5\u7ED1\u5B9A\u3001\u4ED3\u5E93\u53CA Secret");
      await putSettings(env.DB, "storage", { provider: body.provider });
      return json({ ok: true });
    }
    if (seg[0] === "export" && method === "GET") {
      try {
        return await exportData(env, url.searchParams.get("format"));
      } catch (e) {
        return fail(e.message, 400);
      }
    }
    if (seg[0] === "restore" && method === "POST") {
      if (Number(request.headers.get("content-length") || 0) > 42 * 1024 * 1024) return fail("\u5907\u4EFD\u8D85\u8FC7\u4E0A\u9650", 413);
      const form = await request.formData().catch(() => null), file = form?.get("file");
      if (!file || typeof file === "string") return fail("\u8BF7\u9009\u62E9\u5907\u4EFD ZIP");
      try {
        return json(await restoreData(env, file));
      } catch (e) {
        console.error("restore failed", e);
        return fail(e.message || "\u6062\u590D\u5931\u8D25", 400);
      }
    }
    if (seg[0] === "themes" && seg.length === 1 && method === "GET") {
      const list2 = await env.DB.prepare("SELECT id,name,created_ms FROM themes ORDER BY created_ms DESC").all();
      const active = await getSettings(env.DB, "appearance");
      return json({ themes: list2.results || [], active: active?.themeId || "" });
    }
    if (seg[0] === "themes" && seg.length === 1 && method === "POST") {
      const form = await request.formData().catch(() => null), file = form?.get("file");
      if (!file || typeof file === "string") return fail("\u8BF7\u9009\u62E9\u4E3B\u9898 ZIP");
      try {
        return json(await installTheme(env.DB, file));
      } catch (e) {
        return fail(e.message || "\u4E3B\u9898\u683C\u5F0F\u4E0D\u6B63\u786E");
      }
    }
    if (seg[0] === "themes" && seg.length === 2 && seg[1] === "activate" && method === "POST") {
      const body = await request.json().catch(() => ({}));
      const id = body.id || "";
      if (id && (!/^[0-9a-f-]{36}$/.test(id) || !await env.DB.prepare("SELECT id FROM themes WHERE id=?").bind(id).first())) return fail("\u4E3B\u9898\u4E0D\u5B58\u5728");
      await putSettings(env.DB, "appearance", { themeId: id });
      return json({ ok: true });
    }
    if (seg[0] === "themes" && seg.length === 2 && method === "DELETE") {
      const id = seg[1];
      if (!/^[0-9a-f-]{36}$/.test(id)) return fail("\u65E0\u6548\u4E3B\u9898");
      const active = await getSettings(env.DB, "appearance");
      if (active?.themeId === id) return fail("\u8BF7\u5148\u5207\u6362\u5230\u5176\u4ED6\u4E3B\u9898");
      await env.DB.prepare("DELETE FROM themes WHERE id=?").bind(id).run();
      return json({ ok: true });
    }
    if (seg[0] === "posts-bulk-delete" && method === "POST") {
      const b = await request.json().catch(() => ({}));
      if (!Array.isArray(b.slugs) || !b.slugs.length || b.slugs.length > 100 || b.slugs.some((x) => typeof x !== "string" || x.length > 200)) return fail("\u8BF7\u9009\u62E9 1 \u81F3 100 \u7BC7\u6587\u7AE0");
      const slugs = [...new Set(b.slugs)];
      const result = await env.DB.prepare(`DELETE FROM posts WHERE slug IN (${slugs.map(() => "?").join(",")})`).bind(...slugs).run();
      return json({ deleted: result.meta.changes || 0 });
    }
    if (seg[0] === "guestbook-admin" && seg.length === 1 && method === "GET") {
      const { results } = await env.DB.prepare("SELECT id,name,body,created_ms,approved FROM guest_messages ORDER BY created_ms DESC LIMIT 200").all();
      return json({ messages: results || [] });
    }
    if (seg[0] === "guestbook-admin" && seg.length === 2 && /^[a-f0-9-]{36}$/.test(seg[1])) {
      if (method === "DELETE") {
        await env.DB.prepare("DELETE FROM guest_messages WHERE id=?").bind(seg[1]).run();
        return json({ ok: true });
      }
      if (method === "POST") {
        await env.DB.prepare("UPDATE guest_messages SET approved=1 WHERE id=?").bind(seg[1]).run();
        return json({ ok: true });
      }
    }
    if (seg[0] === "import" && method === "POST") {
      const form = await request.formData().catch(() => null);
      const file = form?.get("file");
      if (!file || typeof file === "string") return fail("\u6CA1\u6709\u6536\u5230\u6587\u4EF6\uFF08\u5B57\u6BB5\u540D\u5E94\u4E3A file\uFF09");
      if (file.size > 5 * 1024 * 1024) return fail("\u538B\u7F29\u5305\u592A\u5927\u4E86\uFF08\u4E0A\u9650 5 MB\uFF09", 413);
      if (!/\.zip$/i.test(file.name || "")) return fail("\u8BF7\u4E0A\u4F20 .zip \u538B\u7F29\u5305");
      const result = await importZip(env, file, { skipExisting: form.get("skipExisting") === "1" });
      warm(result.imported.filter((p) => !p.draft).map((p) => p.slug));
      return json({ ...result, translation: env.AI ? "pending" : "unavailable" });
    }
    if (seg[0] === "media" && method === "POST") {
      const form = await request.formData().catch(() => null);
      if (!form) return fail("\u8BF7\u7528 multipart/form-data \u4E0A\u4F20");
      const files = form.getAll("file").filter((f) => typeof f !== "string");
      if (!files.length) return fail("\u6CA1\u6709\u6536\u5230\u6587\u4EF6");
      const out = [];
      for (const f of files) {
        if (f.size > 500 * 1024) return fail("\u5355\u5F20\u56FE\u7247\u4E0D\u80FD\u8D85\u8FC7 500 KB", 413);
        try {
          out.push({ url: await storeImage(env, await f.arrayBuffer()), name: f.name, size: f.size });
        } catch (err2) {
          return fail(err2.message);
        }
      }
      return json({ files: out });
    }
    if (seg[0] === "media" && method === "DELETE") {
      const id = (url.searchParams.get("url") || "").replace(/^\/media\//, "");
      if (!/^[0-9a-f-]{36}$/.test(id)) return fail("\u65E0\u6548\u56FE\u7247\u5730\u5740");
      const external = await env.DB.prepare("SELECT id FROM media_locations WHERE id=?").bind(id).first();
      if (external) return fail("\u5916\u90E8\u5B58\u50A8\u56FE\u7247\u8BF7\u5728\u5BF9\u5E94\u5B58\u50A8\u670D\u52A1\u4E2D\u7BA1\u7406\uFF0C\u907F\u514D\u8BEF\u5220\u5F15\u7528", 409);
      await env.DB.prepare("DELETE FROM media WHERE id=?").bind(id).run();
      return json({ ok: true });
    }
    if (seg[0] === "posts" && seg.length === 1 && method === "POST") {
      const body = await request.json().catch(() => ({}));
      const saved = await savePost(env, body);
      if (!saved.draft) warm([saved.slug]);
      return json({ post: saved, translation: saved.draft ? null : env.AI && waitUntil ? "pending" : "unavailable" });
    }
    if (seg[0] === "posts" && seg.length === 2 && (method === "PUT" || method === "PATCH")) {
      const slug = decodeURIComponent(seg[1]);
      const exists = await env.DB.prepare("SELECT slug FROM posts WHERE slug = ?").bind(slug).first();
      if (!exists) return fail("\u6587\u7AE0\u4E0D\u5B58\u5728", 404);
      const body = await request.json().catch(() => ({}));
      const saved = await savePost(env, { ...body, slug, isNew: false });
      if (!saved.draft) warm([saved.slug]);
      return json({ post: saved, translation: saved.draft ? null : env.AI && waitUntil ? "pending" : "unavailable" });
    }
    if (seg[0] === "posts" && seg.length === 2 && method === "DELETE") {
      const slug = decodeURIComponent(seg[1]);
      await env.DB.prepare("DELETE FROM posts WHERE slug = ?").bind(slug).run();
      return json({ ok: true });
    }
    if (seg[0] === "links-bulk" && method === "POST") {
      let data;
      try {
        data = JSON.parse(await readLimited(request, 65536));
      } catch {
        return fail("\u6279\u91CF\u6570\u636E\u8FC7\u5927\u6216\u683C\u5F0F\u4E0D\u6B63\u786E");
      }
      if (!Array.isArray(data.links) || !data.links.length || data.links.length > 100) return fail("\u6BCF\u6B21\u8BF7\u63D0\u4EA4 1 \u81F3 100 \u4E2A\u7AD9\u70B9");
      const seen = /* @__PURE__ */ new Set();
      const normalized = [];
      for (const item of data.links) {
        if (!item || typeof item.url !== "string" || typeof item.name !== "string" || typeof item.category !== "string" || typeof item.description !== "string") return fail("\u5B57\u6BB5\u683C\u5F0F\u4E0D\u6B63\u786E");
        let u;
        try {
          u = new URL(item.url);
          if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) throw Error();
        } catch {
          return fail("\u8BF7\u68C0\u67E5\u7F51\u5740\uFF0C\u53EA\u652F\u6301 http / https");
        }
        const name = item.name.trim() || u.hostname;
        if (name.length > 120 || item.url.length > 2048 || item.category.length > 100 || item.description.length > 500) return fail("\u5B57\u6BB5\u8FC7\u957F");
        if (seen.has(u.href)) return fail("\u672C\u6B21\u63D0\u4EA4\u4E2D\u5B58\u5728\u91CD\u590D\u7F51\u5740\uFF1A" + u.href);
        seen.add(u.href);
        normalized.push([name, u.href, item.description.trim(), item.category.trim()]);
      }
      const existing = await env.DB.prepare("SELECT url FROM links").all();
      const urls = new Set((existing.results || []).map((x) => {
        try {
          return new URL(x.url).href;
        } catch {
          return x.url;
        }
      }));
      const fresh = normalized.filter((x) => !urls.has(x[1]));
      if (fresh.length) await env.DB.batch(fresh.map((x) => env.DB.prepare("INSERT INTO links (name,url,description,icon,category,sort,created_at) VALUES (?,?,?,?,?,?,?)").bind(x[0], x[1], x[2], "", x[3], 0, (/* @__PURE__ */ new Date()).toISOString())));
      return json({ added: fresh.length, skipped: normalized.length - fresh.length });
    }
    if (seg[0] === "links" && seg.length === 1 && method === "GET") {
      const { results } = await env.DB.prepare("SELECT * FROM links ORDER BY sort ASC, id ASC").all();
      return json({ links: (results || []).map(rowToLink) });
    }
    if (seg[0] === "links" && seg.length === 1 && method === "POST") {
      const b = await request.json().catch(() => ({}));
      if (!b.name || !b.url) return fail("\u540D\u79F0\u548C\u7F51\u5740\u5FC5\u586B");
      const { meta: meta2 } = await env.DB.prepare(
        "INSERT INTO links (name,url,description,icon,category,sort,created_at) VALUES (?,?,?,?,?,?,?)"
      ).bind(b.name, b.url, b.description || "", b.icon || "", b.category || "", Number(b.sort) || 0, (/* @__PURE__ */ new Date()).toISOString()).run();
      const row = await env.DB.prepare("SELECT * FROM links WHERE id = ?").bind(meta2.last_row_id).first();
      return json({ link: rowToLink(row) });
    }
    if (seg[0] === "links" && seg.length === 2 && (method === "PUT" || method === "PATCH")) {
      const id = Number(seg[1]);
      const b = await request.json().catch(() => ({}));
      await env.DB.prepare("UPDATE links SET name=?,url=?,description=?,icon=?,category=?,sort=? WHERE id=?").bind(b.name, b.url, b.description || "", b.icon || "", b.category || "", Number(b.sort) || 0, id).run();
      const row = await env.DB.prepare("SELECT * FROM links WHERE id = ?").bind(id).first();
      return json({ link: rowToLink(row) });
    }
    if (seg[0] === "links" && seg.length === 2 && method === "DELETE") {
      await env.DB.prepare("DELETE FROM links WHERE id = ?").bind(Number(seg[1])).run();
      return json({ ok: true });
    }
    if (seg[0] === "settings" && seg.length === 2) {
      const key = seg[1];
      if (!["site", "sponsor"].includes(key)) return fail("\u672A\u77E5\u8BBE\u7F6E\u9879");
      if (method === "GET") return json({ value: await getSettings(env.DB, key) });
      if (method === "PUT") {
        const body = await request.json().catch(() => ({}));
        const current = await getSettings(env.DB, key);
        const merged = { ...DEFAULT_SETTINGS[key] || {}, ...current, ...body };
        return json({ value: await putSettings(env.DB, key, merged) });
      }
    }
    return fail(`\u672A\u77E5\u63A5\u53E3: ${request.method} /api/${path}`, 404);
  } catch (err2) {
    console.error("[api error]", err2 && err2.stack ? err2.stack : err2);
    return fail("\u670D\u52A1\u5668\u6682\u65F6\u4E0D\u53EF\u7528\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5\u3002", 500);
  }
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
    sort: row.sort
  };
}
async function tagStats(db) {
  const { results } = await db.prepare(
    `SELECT value AS tag, COUNT(*) AS count
       FROM posts, json_each(posts.tags)
       WHERE posts.draft = 0
       GROUP BY value ORDER BY count DESC, value ASC`
  ).all();
  return (results || []).map((r) => ({ tag: r.tag, count: r.count }));
}
async function savePost(env, body) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const markdown = String(body.markdown ?? body.content ?? "");
  if (!body.title) throw new Error("\u6807\u9898\u5FC5\u586B");
  const slug = slugify(body.slug || `${body.title}-${crypto.randomUUID().slice(0, 8)}`, "post");
  const rendered = renderMarkdown(markdown);
  const tags = Array.isArray(body.tags) ? body.tags : String(body.tags || "").split(/[,，、;；]/).map((t) => t.trim()).filter(Boolean);
  const existing = await env.DB.prepare("SELECT created_at FROM posts WHERE slug = ?").bind(slug).first();
  const createdAt = body.createdAt || existing?.created_at || now;
  const cover = body.cover || guessCover(markdown);
  const summary = body.summary || autoSummary2(markdown);
  const draft = body.draft ? 1 : 0;
  await env.DB.prepare(
    `INSERT INTO posts (slug,title,summary,tags,cover,content_md,content_html,toc,draft,words,minutes,views,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,0,?,?)
     ON CONFLICT(slug) DO UPDATE SET
       title=excluded.title, summary=excluded.summary, tags=excluded.tags, cover=excluded.cover,
       content_md=excluded.content_md, content_html=excluded.content_html, toc=excluded.toc,
       draft=excluded.draft, words=excluded.words, minutes=excluded.minutes, created_at=excluded.created_at,
       updated_at=excluded.updated_at`
  ).bind(
    slug,
    body.title,
    summary,
    JSON.stringify(tags),
    cover,
    markdown,
    rendered.html,
    JSON.stringify(rendered.toc),
    draft,
    rendered.words,
    rendered.minutes,
    createdAt,
    now
  ).run();
  const row = await env.DB.prepare("SELECT * FROM posts WHERE slug = ?").bind(slug).first();
  return rowToPost(row, { withContent: true });
}
function autoSummary2(markdown) {
  const plain = String(markdown).replace(/```[\s\S]*?```/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/[#>*_`~]/g, " ").replace(/\s+/g, " ").trim();
  return plain.length > 140 ? `${plain.slice(0, 140)}\u2026` : plain;
}
async function readLimited(request, max) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("empty");
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > max) {
      await reader.cancel();
      throw new Error("large");
    }
    chunks.push(value);
  }
  const all = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(all);
}
async function resolveLinkIcon(env, id) {
  if (!/^\d{1,10}$/.test(id)) return fail("\u65E0\u6548\u7AD9\u70B9", 400);
  const row = await env.DB.prepare("SELECT url FROM links WHERE id=?").bind(Number(id)).first();
  let raw = row?.url || "";
  try {
    const u = new URL(raw);
    if (u.protocol === "http:") {
      u.protocol = "https:";
      u.port = "";
      raw = u.href;
    }
  } catch {
  }
  const original = safeWebsite(raw);
  if (!original) return json({ icon: "" });
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(original.href)))).map((x) => x.toString(16).padStart(2, "0")).join("");
  const cache = globalThis.caches?.default;
  const cacheKey = new Request(`https://icon-cache.invalid/v2/${id}/${digest}`);
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }
  let icons = [`${original.origin}/favicon.ico`];
  try {
    let current = original;
    for (let i = 0; i < 3; i++) {
      const res = await fetch(current.href, { redirect: "manual", signal: AbortSignal.timeout(4e3), headers: { "accept": "text/html" } });
      if (res.status >= 300 && res.status < 400) {
        const next = safeWebsite(new URL(res.headers.get("location") || "", current).href);
        if (!next || next.hostname.replace(/^www\./, "") !== original.hostname.replace(/^www\./, "")) break;
        current = next;
        continue;
      }
      if (!res.ok || !res.headers.get("content-type")?.toLowerCase().includes("text/html")) break;
      const reader = res.body?.getReader();
      const decoder3 = new TextDecoder();
      let html2 = "", size = 0;
      if (!reader) break;
      while (size < 131072) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        html2 += decoder3.decode(value, { stream: true });
        if (/<\/head\s*>/i.test(html2)) break;
      }
      await reader.cancel().catch(() => {
      });
      icons = faviconCandidates(html2, current, original);
      break;
    }
  } catch (e) {
    console.log("icon fetch failed");
  }
  const result = new Response(JSON.stringify({ icon: icons[0] || "", icons }), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=21600" } });
  if (cache) {
    try {
      await cache.put(cacheKey, result.clone());
    } catch {
    }
  }
  return result;
}

// app/seo.js
var esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function siteOrigin(request, site) {
  try {
    const u = new URL(site?.canonicalOrigin);
    if (u.protocol === "https:" && !u.username && !u.password && u.pathname === "/" && !u.search && !u.hash) return u.origin;
  } catch {
  }
  return new URL(request.url).origin;
}
var meta = (property, content) => `<meta property="${esc(property)}" content="${esc(content)}">`;
function jsonLd(data) {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")}<\/script>`;
}
function fmtDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso || "");
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function postArtwork(post) {
  let hash2 = 0;
  for (const c of String(post.slug || post.title || "")) hash2 = hash2 * 31 + c.charCodeAt(0) >>> 0;
  const n = hash2 % 4;
  const forms = [
    '<circle cx="150" cy="90" r="54" fill="none" stroke="currentColor" stroke-width="1"/><circle cx="150" cy="90" r="31" fill="none" stroke="currentColor" stroke-width="1"/><circle cx="201" cy="71" r="9" fill="currentColor"/>',
    '<path d="M68 128 144 46 226 128Z" fill="none" stroke="currentColor" stroke-width="1"/><path d="M91 128 144 71 202 128" fill="none" stroke="currentColor" stroke-width="1"/><circle cx="144" cy="46" r="8" fill="currentColor"/>',
    '<path d="M61 88c34-67 66 67 99 0s63 66 98 0" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M61 108c34-67 66 67 99 0s63 66 98 0" fill="none" stroke="currentColor" stroke-width="1"/><circle cx="160" cy="88" r="8" fill="currentColor"/>',
    '<rect x="99" y="41" width="100" height="100" rx="50" fill="none" stroke="currentColor" stroke-width="1"/><rect x="99" y="41" width="100" height="100" transform="rotate(45 149 91)" fill="none" stroke="currentColor" stroke-width="1"/><circle cx="149" cy="91" r="9" fill="currentColor"/>'
  ];
  const topic = esc(post.tags && post.tags[0] || "NOTES");
  return `<div class="generated-cover cover-${n}" aria-hidden="true"><span class="cover-index">FIELD NOTE / ${String(n + 1).padStart(2, "0")}</span><svg viewBox="0 0 300 180" focusable="false">${forms[n]}</svg><span class="cover-topic">${topic}</span><span class="cover-symbol">\u2197</span></div>`;
}
function postCard(post) {
  const art = postArtwork(post);
  const cover = post.cover ? `${art}<img src="${esc(post.cover)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : art;
  return `
      <a class="card post-card ${post.cover ? "has-cover" : "no-cover"}" href="/post?slug=${encodeURIComponent(post.slug)}">
        ${post.draft ? '<span class="badge-draft">\u8349\u7A3F</span>' : ""}
        <div class="thumb">${cover}</div>
        <div class="body">
          <div class="post-meta"><span>${fmtDate(post.createdAt)}</span><span class="sep">/</span><span>${post.minutes} \u5206\u949F\u9605\u8BFB</span></div>
          <h3>${esc(post.title)}</h3>
          ${post.summary ? `<p class="summary">${esc(post.summary)}</p>` : ""}
          <div class="post-tags">${(post.tags || []).slice(0, 3).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>
          <span class="card-more">\u9605\u8BFB\u6587\u7AE0 <span>\u2197</span></span>
        </div>
      </a>`;
}
async function asset(env, request, file) {
  const u = new URL(request.url);
  u.pathname = file;
  u.search = "";
  return env.ASSETS.fetch(new Request(u.toString(), { method: "GET" }));
}
function response2(html2, base, status = 200, extra = {}) {
  const headers = new Headers(base.headers);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "no-cache");
  headers.delete("content-length");
  headers.delete("etag");
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  return new Response(html2, { status, headers });
}
function addHead(html2, { title, desc, canonical, type = "website", schema = "", noindex = false }) {
  html2 = html2.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${esc(title)}</title>`).replace(/<meta\s+name="description"[^>]*>/i, () => `<meta name="description" content="${esc(desc)}" />`);
  const additions = `${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ""}${noindex ? '<meta name="robots" content="noindex,follow">' : ""}${meta("og:type", type)}${meta("og:title", title)}${meta("og:description", desc)}${canonical ? meta("og:url", canonical) : ""}<meta name="twitter:card" content="summary">${schema}`;
  return html2.replace("</head>", () => `${additions}
</head>`);
}
async function renderSeoPage(request, env) {
  await ensureSchema(env.DB);
  const u = new URL(request.url);
  const site = await getSettings(env.DB, "site");
  const origin = siteOrigin(request, site);
  const isPost = u.pathname === "/post" || u.pathname === "/post.html";
  const shell = await asset(env, request, isPost ? "/post.html" : u.pathname === "/blog" ? "/blog.html" : u.pathname === "/nav" ? "/nav.html" : u.pathname === "/sponsor" ? "/sponsor.html" : u.pathname === "/guestbook" ? "/guestbook.html" : u.pathname === "/" ? "/index.html" : u.pathname);
  if (!shell.ok) return shell;
  let html2 = await shell.text();
  if (isPost) {
    const slug = u.searchParams.get("slug");
    const row = slug && await env.DB.prepare("SELECT * FROM posts WHERE slug=?").bind(slug).first();
    const draftAllowed = row?.draft && await isAuthed(request, env);
    if (!row || row.draft && !draftAllowed) {
      const missing = await asset(env, request, "/404.html");
      let notFound = await missing.text();
      notFound = notFound.replace("</head>", '<meta name="robots" content="noindex">\n</head>');
      return response2(notFound, missing, 404, { "x-robots-tag": "noindex" });
    }
    const canonical2 = `${origin}/post?slug=${encodeURIComponent(row.slug)}`;
    const title = `${row.title} \xB7 ${site.title || "\u6211\u7684\u535A\u5BA2"}`;
    const desc2 = String(row.summary || row.title).slice(0, 200);
    const ld = { "@context": "https://schema.org", "@type": "BlogPosting", "headline": row.title, "description": desc2, "mainEntityOfPage": canonical2, "datePublished": row.created_at, "dateModified": row.updated_at };
    if (site.name && site.name !== "\u4F60\u7684\u540D\u5B57") ld.author = { "@type": "Person", "name": site.name };
    if (row.cover) {
      try {
        const cover = new URL(row.cover, origin);
        if (["https:", "http:"].includes(cover.protocol)) ld.image = cover.href;
      } catch {
      }
    }
    html2 = addHead(html2, { title, desc: desc2, canonical: row.draft ? "" : canonical2, type: "article", schema: row.draft ? "" : jsonLd(ld), noindex: !!row.draft });
    html2 = html2.replace(/<div class="post-header" id="post-header">[\s\S]*?<\/div>\s*<\/div>/, () => `<div class="post-header" id="post-header"><h1>${esc(row.title)}</h1><div class="post-meta"><time datetime="${esc(row.created_at)}">${esc(String(row.created_at).slice(0, 10))}</time><span>\xB7</span><span>${Number(row.minutes) || 1} \u5206\u949F\u9605\u8BFB</span></div></div>`);
    html2 = html2.replace('<div class="prose" id="post-content"></div>', () => `<div class="prose" id="post-content">${row.content_html || ""}</div>`);
    return response2(html2, shell, 200, row.draft ? { "x-robots-tag": "noindex, nofollow", "cache-control": "private, no-store" } : {});
  }
  const paths = { "/": "\u9996\u9875", "/index.html": "\u9996\u9875", "/blog": "\u535A\u5BA2", "/blog.html": "\u535A\u5BA2", "/nav": "\u5BFC\u822A", "/nav.html": "\u5BFC\u822A", "/sponsor": "\u8D5E\u52A9", "/sponsor.html": "\u8D5E\u52A9", "/guestbook": "\u7559\u8A00", "/guestbook.html": "\u7559\u8A00" };
  const display = paths[u.pathname];
  if (!display) return shell;
  const path = { "/index.html": "/", "/blog.html": "/blog", "/nav.html": "/nav", "/sponsor.html": "/sponsor", "/guestbook.html": "/guestbook" }[u.pathname] || u.pathname;
  const canonical = origin + path;
  const desc = (path === "/" ? site.bio || site.tagline : path === "/blog" ? site.tagline : path === "/nav" ? "\u7F51\u7AD9\u5BFC\u822A\u4E0E\u9879\u76EE\u4F5C\u54C1" : path === "/guestbook" ? "\u6B22\u8FCE\u7559\u4E0B\u60F3\u6CD5\uFF0C\u7559\u8A00\u7ECF\u5BA1\u6838\u540E\u516C\u5F00\u3002" : "\u652F\u6301\u8FD9\u4E2A\u4E2A\u4EBA\u7F51\u7AD9") || "\u4E2A\u4EBA\u535A\u5BA2\u4E0E\u6280\u672F\u7B14\u8BB0";
  const filtered = path === "/blog" && (u.searchParams.has("q") || u.searchParams.has("tag"));
  html2 = addHead(html2, { title: `${display} \xB7 ${site.title || "\u6211\u7684\u535A\u5BA2"}`, desc: String(desc).replace(/\s+/g, " ").slice(0, 200), canonical, noindex: filtered });
  if ((path === "/" || path === "/blog") && !filtered) {
    const { results } = await env.DB.prepare(`SELECT slug,title,summary,tags,cover,minutes,created_at,updated_at FROM posts WHERE draft=0 ORDER BY created_at DESC LIMIT ${path === "/" ? 3 : 200}`).all();
    const posts = (results || []).map((p) => {
      let tags = [];
      try {
        const t = JSON.parse(p.tags);
        if (Array.isArray(t)) tags = t;
      } catch {
      }
      return { ...p, tags, createdAt: p.created_at, updatedAt: p.updated_at };
    });
    const links = posts.map(postCard).join("");
    const signature = esc(JSON.stringify(posts.map((p) => [p.slug, p.updatedAt])));
    if (path === "/blog") html2 = html2.replace('<div class="post-grid" id="post-list"></div>', () => `<div class="post-grid" id="post-list" data-snapshot="${signature}">${links}</div>`);
    else html2 = html2.replace(/<div class="post-grid" id="recent-posts">[\s\S]*?\n        <\/div>/, () => `<div class="post-grid" id="recent-posts" data-snapshot="${signature}">${links}</div>`);
  }
  return response2(html2, shell);
}

// functions/media/[[path]].js
async function onRequest({ request, env }) {
  if (!["GET", "HEAD"].includes(request.method)) return new Response("Method not allowed", { status: 405 });
  const id = new URL(request.url).pathname.slice("/media/".length);
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  await ensureSchema(env.DB);
  try {
    const row = await readImage(env, id);
    if (!row) return new Response("Not found", { status: 404 });
    return new Response(request.method === "HEAD" ? null : row.data, { headers: { "content-type": row.type, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" } });
  } catch (e) {
    console.error("media read failed", e.message);
    return new Response("Image temporarily unavailable", { status: 503, headers: { "cache-control": "no-store" } });
  }
}

// functions/rss.xml.js
async function onRequestGet({ request, env }) {
  await ensureSchema(env.DB);
  const site = await getSettings(env.DB, "site");
  const origin = siteOrigin(request, site);
  const { results } = await env.DB.prepare(
    "SELECT slug,title,summary,created_at,content_html FROM posts WHERE draft = 0 ORDER BY created_at DESC LIMIT 30"
  ).all();
  const items = (results || []).map(
    (p) => `    <item>
      <title>${esc2(p.title)}</title>
      <link>${origin}/post?slug=${encodeURIComponent(p.slug)}</link>
      <guid isPermaLink="true">${origin}/post?slug=${encodeURIComponent(p.slug)}</guid>
      <description>${esc2(p.summary)}</description>
      <pubDate>${new Date(p.created_at).toUTCString()}</pubDate>
    </item>`
  ).join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${esc2(site.title)}</title>
    <link>${origin}/</link>
    <description>${esc2(site.tagline || site.title)}</description>
    <language>zh-CN</language>
${items}
  </channel>
</rss>`;
  return new Response(xml, {
    headers: { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "public, max-age=1800" }
  });
}
var esc2 = (s) => String(s ?? "").replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]);

// functions/sitemap.xml.js
async function onRequestGet2({ request, env }) {
  await ensureSchema(env.DB);
  const origin = siteOrigin(request, await getSettings(env.DB, "site"));
  const { results } = await env.DB.prepare("SELECT slug, updated_at FROM posts WHERE draft = 0 ORDER BY created_at DESC").all();
  const urls = [
    { loc: `${origin}/`, lastmod: null },
    { loc: `${origin}/blog`, lastmod: null },
    { loc: `${origin}/nav`, lastmod: null },
    { loc: `${origin}/sponsor`, lastmod: null },
    { loc: `${origin}/guestbook`, lastmod: null },
    ...(results || []).map((r) => ({ loc: `${origin}/post?slug=${encodeURIComponent(r.slug)}`, lastmod: r.updated_at }))
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${escapeXml(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod.slice(0, 10)}</lastmod>` : ""}</url>`).join("\n")}
</urlset>`;
  return new Response(xml, {
    headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" }
  });
}
var escapeXml = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]);

// functions/robots.txt.js
async function onRequestGet3({ request, env }) {
  await ensureSchema(env.DB);
  const origin = siteOrigin(request, await getSettings(env.DB, "site"));
  const body = `User-agent: *
Disallow: /admin/
Disallow: /api/
Allow: /

Sitemap: ${origin}/sitemap.xml
`;
  return new Response(body, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=86400" }
  });
}

// tools/worker-entry.js
var worker_entry_default = { async fetch(request, env, ctx) {
  const path = new URL(request.url).pathname;
  const context = { request, env, waitUntil: ctx.waitUntil.bind(ctx) };
  try {
    if (path.startsWith("/api/")) return await handleApi(context);
    if (path.startsWith("/media/")) return await onRequest(context);
    if (path === "/rss.xml") return await onRequestGet(context);
    if (path === "/sitemap.xml") return await onRequestGet2(context);
    if (path === "/robots.txt") return await onRequestGet3(context);
    if (["GET", "HEAD"].includes(request.method) && ["/", "/index.html", "/blog", "/blog.html", "/post", "/post.html", "/nav", "/nav.html", "/sponsor", "/sponsor.html", "/guestbook", "/guestbook.html"].includes(path)) return await renderSeoPage(request, env);
    return env.ASSETS.fetch(request);
  } catch (e) {
    console.error(e);
    return new Response("\u670D\u52A1\u6682\u65F6\u4E0D\u53EF\u7528\uFF0C\u8BF7\u68C0\u67E5 D1 \u7ED1\u5B9A\u548C\u6570\u636E\u5E93\u72B6\u6001\u3002", { status: 500 });
  }
} };
export {
  worker_entry_default as default
};
