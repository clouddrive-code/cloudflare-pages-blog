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
function safeEqual(a3, b) {
  const x2 = String(a3 ?? "");
  const y = String(b ?? "");
  if (x2.length !== y.length) return false;
  let diff = 0;
  for (let i2 = 0; i2 < x2.length; i2++) diff |= x2.charCodeAt(i2) ^ y.charCodeAt(i2);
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
  const a3 = new Uint8Array(bytes), match = (sig, off = 0) => sig.every((x2, i2) => a3[i2 + off] === x2);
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
function toBase64(a3) {
  let s = "";
  for (let i2 = 0; i2 < a3.length; i2 += 8192) s += String.fromCharCode(...a3.subarray(i2, i2 + 8192));
  return btoa(s);
}
async function storeImage(env, bytes) {
  const a3 = new Uint8Array(bytes);
  if (!a3.length || a3.length > MAX_IMAGE) throw new Error("\u5355\u5F20\u56FE\u7247\u4E0D\u80FD\u8D85\u8FC7 500 KB");
  const type = imageType(a3), id = crypto.randomUUID(), key = `blog-media/${id}.${EXT[type]}`;
  const provider = (await getSettings(env.DB, "storage"))?.provider || "d1";
  if (!storageAvailable(env, provider)) throw new Error("\u6240\u9009\u56FE\u7247\u5B58\u50A8\u672A\u914D\u7F6E\uFF0C\u8BF7\u68C0\u67E5\u7ED1\u5B9A\u53CA\u5BC6\u94A5");
  if (provider === "d1") {
    await env.DB.prepare("INSERT INTO media (id,type,data) VALUES (?,?,?)").bind(id, type, Array.from(a3)).run();
    return `/media/${id}`;
  }
  let repo = "", branch = "";
  if (provider === "r2") await env.MEDIA_BUCKET.put(key, a3, { httpMetadata: { contentType: type } });
  else if (provider === "github") {
    ({ repo, branch } = ghConfig(env));
    const r = await fetch(githubUrl(repo, key, branch), { method: "PUT", redirect: "error", headers: { ...ghHeaders(env), "Content-Type": "application/json" }, body: JSON.stringify({ message: `Add blog image ${id}`, content: toBase64(a3), branch }), signal: AbortSignal.timeout(15e3) });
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
      const x2 = await reader.read();
      if (x2.done) break;
      n += x2.value.length;
      if (n > MAX_IMAGE) {
        await reader.cancel();
        throw new Error("\u56FE\u7247\u8FC7\u5927");
      }
      chunks.push(x2.value);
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
  for (let i2 = bytes.length - 22; i2 >= minPos; i2--) {
    if (view.getUint32(i2, true) === SIG_EOCD) {
      eocd = i2;
      break;
    }
  }
  if (eocd < 0) throw new Error("\u4E0D\u662F\u6709\u6548\u7684 zip \u6587\u4EF6\uFF08\u627E\u4E0D\u5230\u76EE\u5F55\u7ED3\u5C3E\u6807\u8BB0\uFF09");
  const count = view.getUint16(eocd + 10, true);
  if (count > maxFiles) throw new Error("\u538B\u7F29\u5305\u6587\u4EF6\u6570\u91CF\u8FC7\u591A");
  let totalRaw = 0;
  let offset = view.getUint32(eocd + 16, true);
  const entries = [];
  for (let i2 = 0; i2 < count; i2++) {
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
function ne() {
  return { async: false, breaks: false, extensions: null, gfm: true, hooks: null, pedantic: false, renderer: null, silent: false, tokenizer: null, walkTokens: null };
}
var E = ne();
function Se(a3) {
  E = a3;
}
var J = { exec: () => null };
function V(a3) {
  let e = [];
  return (t) => {
    let n = Math.max(0, Math.min(3, t - 1)), r = e[n];
    return r || (r = a3(n), e[n] = r), r;
  };
}
function g(a3, e = "") {
  let t = typeof a3 == "string" ? a3 : a3.source, n = { replace: (r, s) => {
    let i2 = typeof s == "string" ? s : s.source;
    return i2 = i2.replace(O.caret, "$1"), t = t.replace(r, i2), n;
  }, getRegex: () => new RegExp(t, e) };
  return n;
}
var _e = ((a3 = "") => {
  try {
    return !!new RegExp("(?<=1)(?<!1)" + a3);
  } catch {
    return false;
  }
})();
var Ve = "^ *([^\\n ].*)\\n {0,3}((?:\\| *)?:?-+:? *(?:\\| *:?-+:? *)*(?:\\| *)?)";
var O = { codeRemoveIndent: /^(?: {0,3}\t| {1,4})/gm, listInterruptsParagraph: /^ {0,3}(?:[*+-]|0{0,8}1[.)])[ \t]+[^ \t\n]/, indentCodeCompensation: /^( {1,3})(?:`{3}|~{3})/, beginningSpace: /^[ \t]{1,3}/, endingHash: /#$/, startingSpaceChar: /^ /, endingSpaceChar: / $/, endingSpaceTabChar: /[ \t]$/, nonSpaceChar: /[^ ]/, newLineCharGlobal: /\n/g, tabCharGlobal: /\t/g, leadingSpaceTab: /^[ \t]+/, leadingSpaceTabGlobal: /^[ \t]+/gm, multipleSpaceGlobal: /\s+/g, multipleSpaceTabGlobal: /[ \t\r\n]+/g, blankLine: /^[ \t]*$/, doubleBlankLine: /\n[ \t]*\n[ \t]*$/, textIndentedContinuation: /^(?:\n(?: {4}| {0,3}\t)[ \t]*[^ \t\n][^\n]*)+/, blockquoteStart: /^ {0,3}>/, blockquoteSetextReplace: /\n {0,3}((?:=+|-+)[ \t]*)(?=\n|$)/g, blockquoteSetextReplace2: /^ {0,3}>[ \t]?/gm, blockquoteMarkerWhitespace: /^( {0,3}>)(\t[ \t]*)/gm, blockquoteFenceOpen: /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/, blockquoteFenceClose: /^ {0,3}(`{3,}|~{3,})[ \t]*$/, blockquoteListItemStart: /^ {0,3}(?:[*+-]|\d{1,9}[.)])(?:[ \t]|$)/, nestedBlockMarker: /^ {0,3}(?:(?:[*+-]|\d{1,9}[.)])(?: |$)|> ?)/, listSetextUnderline: /^ {0,3}(?:=+|-+)[ \t]*$/, setextContinuationIndent: /\n[ \t]+/g, listReplaceNesting: /^ {1,4}(?=( {4})*[^ ])/g, listIsTask: /^\[[ xX]\][ \t]+\S/, listReplaceTask: /^\[[ xX]\][ \t]+/, listTaskCheckbox: /\[[ xX]\]/, anyLine: /\n.*\n/, hrefBrackets: /^<(.*)>$/, tableHeader: new RegExp(Ve + "(?:\\n|$)"), tableDelimiter: /[:|]/, tableContent: /[^ \t\r\n]/, tableAlignChars: /^\||\| *$/g, tableRowBlankLine: /\n[ \t]*$/, tableAlignRight: /^ *-+: *$/, tableAlignCenter: /^ *:-+: *$/, tableAlignLeft: /^ *:-+ *$/, startATag: /^<a /i, endATag: /^<\/a>/i, startPreScriptTag: /^<(pre|code|kbd|script)(\s|>)/i, endPreScriptTag: /^<\/(pre|code|kbd|script)(\s|>)/i, startAngleBracket: /^</, endAngleBracket: />$/, pedanticHrefTitle: /^([^'"]*[^\s])\s+(['"])(.*)\2/, unicodeAlphaNumeric: /[\p{L}\p{N}]/u, numericCharacterReference: /&#(?:(\d{1,7})|[Xx]([A-Fa-f0-9]{1,6}));/, numericCharacterReferenceOrAmpersand: /&#(?:(\d{1,7})|[Xx]([A-Fa-f0-9]{1,6}));|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/g, escapeTest: /[&<>"']/, escapeReplace: /[&<>"']/g, escapeTestNoEncode: /[<>"']|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/, escapeReplaceNoEncode: /[<>"']|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/g, caret: /(^|[^\[])\^/g, percentDecode: /%25/g, findPipe: /\|/g, splitPipe: / \|/, slashPipe: /\\\|/g, carriageReturn: /\r\n|\r/g, spaceLine: /^ +$/gm, notSpaceStart: /^\S*/, endingNewline: /\n$/, listItemRegex: (a3) => new RegExp(`^( {0,3}${a3})((?:[	 ][^\\n]*)?(?:\\n|$))`), nextBulletRegex: V((a3) => new RegExp(`^ {0,${a3}}(?:[*+-]|\\d{1,9}[.)])((?:[ 	][^\\n]*)?(?:\\n|$))`)), hrRegex: V((a3) => new RegExp(`^ {0,${a3}}((?:-[ 	]*){3,}|(?:_[ 	]*){3,}|(?:\\*[ 	]*){3,})(?:\\n+|$)`)), fencesBeginRegex: V((a3) => new RegExp(`^ {0,${a3}}(?:\`{3,}(?=[^\`\\n]*(?:\\n|$))|~~~)`)), headingBeginRegex: V((a3) => new RegExp(`^ {0,${a3}}#{1,6}(?:[ \\t\\n]|$)`)), pedanticHeadingBeginRegex: V((a3) => new RegExp(`^ {0,${a3}}#`)), htmlBeginRegex: V((a3) => new RegExp(`^ {0,${a3}}(?:</?(?:${$e})(?:[ \\t]+|\\n|$|/?>)|<(?:(?:script|pre|style|textarea)(?:[\\s>]|$)|!--)|<\\?|<![A-Za-z]|<!\\[CDATA\\[)`, "i")), blockquoteBeginRegex: V((a3) => new RegExp(`^ {0,${a3}}>`)), nestedContainerMarkers: /^(?: {0,3}(?:(?:[*+-]|\d{1,9}[.)])[ \t]+|>[ \t]?))+/, listTextInterrupt: /^(?:[><]|#{1,6}(?:[ \t]|$)|```|~~~|(?:[*+-]|\d{1,9}[.)])(?:[ \t]|$)|(?:=+|-+)[ \t]*$|(?:[-*_][ \t]*){3,}$)|\|/ };
var Tt = /^(?:[ \t]*(?:\n|$))+/;
var wt = /^((?: {4}| {0,3}\t)[^\n]+(?:\n(?:[ \t]*(?:\n|$))*)?)+/;
var Pt = /^ {0,3}(`{3,}(?=[^`\n]*(?:\n|$))|~{3,})([^\n]*)(?:\n|$)(?:|([\s\S]*?)(?:\n|$))(?: {0,3}(?:(?=`)\1`*|(?=~)\1~*)[ \t]*(?=\n|$)|$)/;
var ce = /^ {0,3}((?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n+|$)/;
var yt = /^ {0,3}(#{1,6})(?=[ \t\n]|$)(.*)(?:\n+|$)/;
var he = / {0,3}#{1,6}(?:[ \t\n]|$)/;
var Ce = / {0,3}(?:[*+-]|\d{1,9}[.)])/;
var $e = "address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|meta|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul";
var de = g(" {0,3}(?:</?(?:tag)(?:[ \\t]+|\\n|/?>)|<(?:(?:script|pre|style|textarea)(?:[\\s>]|$)|!--)|<\\?|<![A-Za-z]|<!\\[CDATA\\[)").replace("tag", $e).getRegex();
var Je = /^(?!bull |blockCode|fences|blockquote|heading|html|table)((?:.|\n(?![ \t]*\n|listInterrupt|fences|blockquote|heading|hr|html|table))+?)\n {0,3}(=+|-+)[ \t]*(?:\n+|$)/;
var Ye = (a3, e = O.listInterruptsParagraph) => g(Je).replace("listInterrupt", e).replace(/bull/g, Ce).replace(/blockCode/g, /(?: {4}| {0,3}\t)/).replace(/fences/g, / {0,3}(?:`{3,}(?=[^`\n]*(?:\n|$))|~{3,})/).replace(/blockquote/g, / {0,3}>/).replace(/heading/g, a3).replace(/hr/g, / {0,3}(?:(?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n+|$)/).replace(/\|table/g, "").replace(/html/g, de).getRegex();
var Qe = Ye(he);
var Ue = g(Je).replace("listInterrupt", O.listInterruptsParagraph).replace(/bull/g, Ce).replace(/blockCode/g, /(?: {4}| {0,3}\t)/).replace(/fences/g, / {0,3}(?:`{3,}(?=[^`\n]*(?:\n|$))|~{3,})/).replace(/blockquote/g, / {0,3}>/).replace(/heading/g, he).replace(/hr/g, / {0,3}(?:(?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n+|$)/).replace(/table/g, / {0,3}\|?(?:[:\- ]*\|)+[\:\- ]*\n/).replace(/html/g, de).getRegex();
var Le = /^([^\n]+(?:\n(?!hr|heading|lheading|blockquote|fences|list|html|table|[ \t]+\n)[^\n]+)*)/;
var St = /^[^\n]+/;
var Ae = /(?!\s*\])(?:\\[\s\S]|[^\[\]\\\n]|\n(?![ \t]*\n))+/;
var _t = g(/^ {0,3}\[(label)\]: *(?:\n[ \t]*)?([^<\s][^\s]*|<(?:\\.|[^\n<>\\])*>)(?:(?: +(?:\n[ \t]*)?| *\n[ \t]*)(title))? *(?:\n+|$)/).replace("label", Ae).replace("title", /(?:"(?:\\[^\n]|\\(?=\n)|[^"\\\n]|\n(?![ \t]*\n))*"|'(?:\\[^\n]|\\(?=\n)|[^'\\\n]|\n(?![ \t]*\n))*'|\((?:\\[^\n]|\\(?=\n)|[^()\\\n]|\n(?![ \t]*\n))*\))/).getRegex();
var It = g(/^(bull)([ \t][^\n]*?)?(?:\n|$)/).replace(/bull/g, Ce).getRegex();
var Ee = /<!--(?:-?>|[\s\S]*?(?:-->|$))/;
var Ct = g("^ {0,3}(?:<(script|pre|style|textarea)(?:[\\s>]|$)[\\s\\S]*?(?:</(?:script|pre|style|textarea)>[^\\n]*\\n*|$)|comment[^\\n]*(\\n+|$)|<(?=\\?)[\\s\\S]*?(?:\\?>[^\\n]*\\n*|$)|<![A-Z][\\s\\S]*?(?:>[^\\n]*\\n*|$)|<!\\[CDATA\\[[\\s\\S]*?(?:\\]\\]>[^\\n]*\\n*|$)|</?(tag)(?:[ \\t]+|\\n|/?>|$)[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$)|<(?!(?:script|pre|style|textarea)(?![a-z0-9-]))([a-z][a-z0-9-]*)(?:attribute)*?[ \\t]*/?>(?=[ \\t]*(?:\\n|$))[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$)|</[a-z][a-z0-9-]*[ \\t]*>(?=[ \\t]*(?:\\n|$))[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$))", "i").replace("comment", Ee).replace("tag", $e).replace("attribute", /[ \t]+[a-zA-Z:_][\w.:-]*(?:[ \t]*=[ \t]*"[^"\n]*"|[ \t]*=[ \t]*'[^'\n]*'|[ \t]*=[ \t]*[^\s"'=<>`]+)?/).getRegex();
var ze = (a3, e = he) => g(Le).replace("hr", ce).replace("heading", e).replace("|lheading", "").replace("|table", "").replace("blockquote", " {0,3}>").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*(?:\\n|$))|~~~)[^\\n]*(?:\\n|$)").replace("list", a3).replace("html", de).getRegex();
var $t = ze(O.listInterruptsParagraph);
var Me = / {0,3}(?:[*+-]|\d{1,9}[.)])(?:[ \t]|\n|$)/;
var Lt = ze(Me);
var Ke = / {0,3}> ?(?:(?!blank)(paragraph)|[^\n]*)(?:\n|$)/;
var et = (a3) => g(/^(first)(?:next)*/).replace("first", g(Ke).replace("blank", /[ \t]*(?:\n|$)| {4}/).getRegex()).replace("next", g(Ke).replace("blank", /[ \t]*(?:\n|$)/).getRegex()).replace(/paragraph/g, a3).getRegex();
var At = et(Lt);
var Be = { blockquote: At, code: wt, def: _t, fences: Pt, heading: yt, hr: ce, html: Ct, lheading: Qe, lheadingAfterDef: g(Qe).replace("(?: {4}| {0,3}\\t)|", "").getRegex(), list: It, newline: Tt, paragraph: $t, table: J, text: St };
var Et = g(Ve + "(?:\\n((?:(?! *\\n|hr|heading|blockquote|code|fences|list|html).*(?:\\n|$))*)\\n*|$)").replace("hr", ce).replace("heading", he).replace("blockquote", " {0,3}>").replace("code", "(?: {4}| {0,3}	)[^\\n]").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*(?:\\n|$))|~~~)[^\\n]*(?:\\n|$)").replace("list", Me).replace("html", de).getRegex();
var zt = { ...Be, lheading: Ue, lheadingAfterDef: g(Ue).replace("(?: {4}| {0,3}\\t)|", "").getRegex(), table: Et, paragraph: g(Le).replace("hr", ce).replace("heading", he).replace("|lheading", "").replace("table", O.tableHeader).replace("blockquote", " {0,3}>").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*(?:\\n|$))|~~~)[^\\n]*(?:\\n|$)").replace("list", O.listInterruptsParagraph).replace("html", de).getRegex() };
var tt = / {0,3}#{1,6}(?:\s|$)/;
var Mt = Ye(tt, /bull /);
var Bt = { ...Be, blockquote: et(ze(Me, tt)), html: g(`^ *(?:comment(?: *\\n|\\s*$)|<(tag)[\\s\\S]+?</\\1>(?: *\\n{2,}|\\s*$)|<tag(?:"[^"]*"|'[^']*'|\\s[^'"/>\\s]*)*?/?>(?: *\\n{2,}|\\s*$))`).replace("comment", Ee).replace(/tag/g, "(?!(?:a|em|strong|small|s|cite|q|dfn|abbr|data|time|code|var|samp|kbd|sub|sup|i|b|u|mark|ruby|rt|rp|bdi|bdo|span|br|wbr|ins|del|img)\\b)\\w+(?!:|[^\\w\\s@]*@)\\b").getRegex(), def: /^ *\[([^\]]+)\]: *<?([^\s>]+)>?(?: +(["(][^\n]+[")]))? *(?:\n+|$)/, heading: /^(#{1,6})(.*)(?:\n+|$)/, fences: J, lheading: /^(.+?)\n {0,3}(=+|-+) *(?:\n+|$)/, paragraph: g(Le).replace("hr", ce).replace("heading", ` *#{1,6} *[^
]`).replace("|table", "").replace("blockquote", " {0,3}>").replace("|fences", "").replace("|list", "").replace("|html", "").replace("lheading", Mt).getRegex() };
var Dt = /^\\([!"#$%&'()*+,\-./:;<=>?@\[\]\\^_`{|}~])/;
var qt = /^(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/;
var nt = /^( {2,}|\\)\n(?!\s*$)[ \t]*/;
var Ht = /^(`+|[^`])(?:(?= {2,}\n)|[\s\S]*?(?:(?=[\\<!\[`*_]|\b_|$)|[^ ](?= {2,}\n)))/;
var W = /[\p{P}\p{S}]/u;
var re = /[\s\p{P}\p{S}]/u;
var se = /[^\s\p{P}\p{S}]/u;
var jt = g(/^((?![*_])punctSpace)/, "u").replace(/punctSpace/g, re).getRegex();
var Nt = /[\p{Pi}\p{Ps}"']/u;
var rt = /(?!~)[\p{P}\p{S}]/u;
var Zt = /(?!~)[\s\p{P}\p{S}]/u;
var vt = /(?:[^\s\p{P}\p{S}]|~)/u;
var Wt = g(/link|precode-code|html/, "g").replace("link", /\[(?:[^\[\]`]|(?<a>`+)[^`]+\k<a>(?!`))*?\]\((?:\\[\s\S]|[^\\\(\)]|\((?:\\[\s\S]|[^\\\(\)])*\))*\)/).replace("precode-", _e ? "(?<!`)()" : "(^^|[^`])").replace("code", /(?<b>`+)[^`]+\k<b>(?!`)/).replace("html", /<(?! )(?:[^<>]*?>|(?=[^<>]*<))/).getRegex();
var st = /^(?:\*+(?:((?!\*)punct)|([^\s*]))?)|^_+(?:((?!_)punct)|([^\s_]))?/;
var Ft = g(st, "u").replace(/punct/g, W).getRegex();
var Gt = g(st, "u").replace(/punct/g, rt).getRegex();
var Qt = /^(?:\*+(?:((?!\*)(?!openQuote)punct)|([^\s*]))?)|^_+(?:((?!_)(?!openQuote)punct)|([^\s_]))?/;
var Ut = g(Qt, "u").replace(/openQuote/g, Nt).replace(/punct/g, W).getRegex();
var it = "^[^_*]*?__[^_*]*?\\*[^_*]*?(?=__)|[^*]+(?=[^*])|(?!\\*)punct(\\*+)(?=[\\s]|$)|notPunctSpace(\\*+)(?!\\*)(?=punctSpace|$)|(?!\\*)punctSpace(\\*+)(?=notPunctSpace)|[\\s](\\*+)(?!\\*)(?=punct)|(?!\\*)punct(\\*+)(?!\\*)(?=punct)|notPunctSpace(\\*+)(?=notPunctSpace)";
var Kt = g(it, "gu").replace(/notPunctSpace/g, se).replace(/punctSpace/g, re).replace(/punct/g, W).getRegex();
var Xt = g(it, "gu").replace(/\(\?=\[\\s\]\|\$\)/g, "(?=~*(?:[\\s]|$))").replace(/\(\?=punctSpace\|\$\)/g, "(?=~*(?:punctSpace|$))").replace(/\(\?=notPunctSpace\)/g, `(?=~*${se.source})`).replace(/\(\?=punct\)/g, "(?=~*punct)").replace(/notPunctSpace/g, vt).replace(/punctSpace/g, Zt).replace(/punct/g, rt).getRegex();
var Vt = "^[^_*]*?__[^_*]*?\\*[^_*]*?(?=__)|[^*]+(?=[^*])|(?!\\*)punct(\\*+)(?=[\\s]|$)|notPunctSpace(\\*+)(?!\\*)(?=punctSpace|$)|(?!\\*)[\\s](\\*+)(?=notPunctSpace)|[\\s](\\*+)(?!\\*)(?=punct)|(?!\\*)punct(\\*+)(?!\\*)(?=punct)|(?:(?!\\*)punct|notPunctSpace)(\\*+)(?!\\*)(?=notPunctSpace)";
var Jt = g(Vt, "gu").replace(/notPunctSpace/g, se).replace(/punctSpace/g, re).replace(/punct/g, W).getRegex();
var Yt = g("^[^_*]*?\\*\\*[^_*]*?_[^_*]*?(?=\\*\\*)|[^_]+(?=[^_])|(?!_)punct(_+)(?=[\\s]|$)|notPunctSpace(_+)(?!_)(?=punctSpace|$)|(?!_)punctSpace(_+)(?=notPunctSpace)|[\\s](_+)(?!_)(?=punct)|(?!_)punct(_+)(?!_)(?=punct)", "gu").replace(/notPunctSpace/g, se).replace(/punctSpace/g, re).replace(/punct/g, W).getRegex();
var en = "^[^_*]*?\\*\\*[^_*]*?_[^_*]*?(?=\\*\\*)|[^_]+(?=[^_])|(?!_)punct(_+)(?=[\\s]|$)|notPunctSpace(_+)(?!_)(?=punctSpace|$)|(?!_)[\\s](_+)(?=notPunctSpace)|[\\s](_+)(?!_)(?=punct)|(?!_)punct(_+)(?!_)(?=punct)|(?:(?!_)punct|notPunctSpace)(_+)(?!_)(?=notPunctSpace)";
var tn = g(en, "gu").replace(/notPunctSpace/g, se).replace(/punctSpace/g, re).replace(/punct/g, W).getRegex();
var nn = g(/^~~?(?:((?!~)punct)|[^\s~])/, "u").replace(/punct/g, W).getRegex();
var rn = "^[^~]+(?=[^~])|(?!~)punct(~~?)(?=[\\s]|$)|notPunctSpace(~~?)(?!~)(?=punctSpace|$)|(?!~)punctSpace(~~?)(?=notPunctSpace)|[\\s](~~?)(?!~)(?=punct)|(?!~)punct(~~?)(?!~)(?=punct)|notPunctSpace(~~?)(?=notPunctSpace)";
var sn = g(rn, "gu").replace(/notPunctSpace/g, se).replace(/punctSpace/g, re).replace(/punct/g, W).getRegex();
var on = /\\([!"#$%&'()*+,\-./:;<=>?@\[\]\\^_`{|}~])/g;
var an = g(/(`+)(?:[^`]|[^`][\s\S]*?[^`])\1(?!`)|`+|\\(punct)/, "gu").replace(/punct/g, W).getRegex();
var ln = g(/^<(scheme:[^ \x00-\x1f<>]*|email)>/).replace("scheme", /[a-zA-Z][a-zA-Z0-9+.-]{1,31}/).replace("email", /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+(@)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+(?![-_])/).getRegex();
var un = g(Ee).replace("(?:-->|$)", "-->").getRegex();
var pn = g("^comment|^</[a-zA-Z][a-zA-Z0-9-]*\\s*>|^<[a-zA-Z][a-zA-Z0-9-]*(?:attribute)*?\\s*/?>|^<\\?[\\s\\S]*?\\?>|^<![a-zA-Z]+\\s[\\s\\S]*?>|^<!\\[CDATA\\[[\\s\\S]*?\\]\\]>").replace("comment", un).replace("attribute", /\s+[a-zA-Z:_][\w.:-]*(?:\s*=\s*"[^"]*"|\s*=\s*'[^']*'|\s*=\s*[^\s"'=<>`]+)?/).getRegex();
var ot = /\[(?:\\[\s\S]|[^\[\]\\])*\]/;
var ke = g(/(?:\[(?:brackets|\\[\s\S]|[^\[\]\\])*\]|\\[\s\S]|`+(?!`)[^`]*?`+(?!`)|``+(?=\])|[^\[\]\\`])*?/).replace("brackets", ot).getRegex();
var xe = /\\[^ \t\n\x00-\x1f]|\\(?=[ \t\n])|[^ \t\n\x00-\x1f\\()]/;
var cn = g(/\((?:char)*\)/).replace("char", xe).getRegex();
var hn = g(/\((?:char|p1)*\)/).replace("char", xe).replace("p1", cn).getRegex();
var dn = g(/\((?:char|p2)*\)/).replace("char", xe).replace("p2", hn).getRegex();
var gn = g(/(?!<)(?:char|p3)+/).replace("char", xe).replace("p3", dn).getRegex();
var fn = g(/^!?\[(label)\]\([ \t\n]*(href)(?:(?:[ \t]+(?:\n[ \t]*)?|\n[ \t]*)(title))?[ \t\n]*\)/).replace("label", ke).replace("href", g(/<(?:\\.|[^\n<>\\])*>|bareHref|(?=\))/).replace("bareHref", gn).getRegex()).replace("title", /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\((?:\\[\s\S]|[^()\\])*\)/).getRegex();
var kn = g(/^!?\[(label)\]\[(ref)\]/).replace("label", ke).replace("ref", Ae).getRegex();
var xn = g(/^!?\[(ref)\](?:\[\])?/).replace("ref", Ae).getRegex();
var Xe = /(?!\s*\])(?:\\[\s\S]|[^\[\]\\]){1,999}/;
var mn = g(/(?:[^\[\]\\`]*(?:\[(?:brackets|\\[\s\S]|[^\[\]\\])*\]|\\[\s\S]|`+(?!`)[^`]*?`+(?!`)|``+(?=\]))){0,999}?[^\[\]\\`]*?/).replace("brackets", ot).getRegex();
var bn = g("reflink|nolink(?!\\()", "g").replace("reflink", g(/^!?\[(label)\]\[(ref)\]/).replace("label", mn).replace("ref", Xe).getRegex()).replace("nolink", g(/^!?\[(ref)\](?:\[\])?/).replace("ref", Xe).getRegex()).getRegex();
var De = /[hH][tT][tT][pP][sS]?|[fF][tT][pP]/;
var at = /[a-zA-Z0-9-_]+(?:\.[a-zA-Z0-9-_]*[a-zA-Z0-9])+(?![\w-])/;
var lt = g(/[A-Za-z0-9._+-]+@domain/).replace("domain", at).getRegex();
var Rn = g(/(?:mailto:email|xmpp:email(?:\/[A-Za-z0-9@.]+)?)/).replace(/email/g, lt).getRegex();
var qe = { _backpedal: J, anyPunctuation: on, anyPunctuationOutsideCode: an, autolink: ln, blockSkip: Wt, br: nt, code: qt, del: J, delLDelim: J, delRDelim: J, emStrongLDelim: Ft, emStrongRDelimAst: Kt, emStrongRDelimUnd: Yt, escape: Dt, link: fn, nolink: xn, punctuation: jt, reflink: kn, reflinkSearch: bn, tag: pn, text: Ht, url: J };
var On = { ...qe, emStrongLDelim: Ut, emStrongRDelimAst: Jt, emStrongRDelimUnd: tn, link: g(/^!?\[(label)\]\((.*?)\)/).replace("label", ke).getRegex(), reflink: g(/^!?\[(label)\]\s*\[([^\]]*)\]/).replace("label", ke).getRegex() };
function ut(a3) {
  return g(/^(?:emailHead[^a-zA-Z0-9](?=emailProtocol)|(`+|~+|[^`~])(?:(?=[`~])|(?= {2,}\n)|emailAhead[\s\S]*?(?:(?=[\\<!\[`*~_]|\b_|protocolStart(?:protocol):\/\/|wwwStart|$)|[^ ](?= {2,}\n)|[^a-zA-Z0-9](?=emailProtocol)emailTail)))/).replace("emailHead", a3 ? /[A-Za-z0-9.+-]+(?=@)|/ : "").replace("emailAhead", a3 ? /(?=[a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-]+@)|/ : "").replace("emailTail", a3 ? /|[^a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-](?=[a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-]+@)/ : "").replace("protocolStart", _e ? "(?<![a-zA-Z])" : "").replace("protocol", De).replace(/emailProtocol/g, /(?:mailto|xmpp):/).replace("wwwStart", _e ? "(?<![^\\s*_~(])www\\." : "www\\.").getRegex();
}
function pt(a3) {
  return g(a3).replace("\\b_", "\\b_| {2,}\\n").replace(/\{2,\}/g, "*").getRegex();
}
var pe = { ...qe, emStrongRDelimAst: Xt, emStrongLDelim: Gt, delLDelim: nn, delRDelim: sn, url: g(/^emailProtocol|^((?:protocol):\/\/|www\.)(?:[a-zA-Z0-9\-]+\.?)+[^\s<]*|^email/).replace("emailProtocol", Rn).replace("protocol", De).replace("email", g(lt).replace("@", "(@)").getRegex()).getRegex(), _backpedal: /(?:[^?!.,:;*_'"~()&]+|\([^)]*\)|&(?![a-zA-Z0-9]+;$)|[?!.,:;*_'"~)]+(?!$))+/, del: /^(~~?)(?=[^\s~])((?:\\[\s\S]|[^\\])*?(?:\\[\s\S]|[^\s~\\]))\1(?=[^~]|$)/, text: ut(true) };
var ct = { ...pe, br: g(nt).replace("{2,}", "*").getRegex(), text: pt(pe.text) };
var Ie = { bare: g(/(^|[^A-Za-z0-9._+-])[A-Za-z0-9._+-]+(?=@domain)/, "g").replace("domain", at).getRegex(), urlStart: g(/^(?:(?:protocol):\/\/|www\.[a-zA-Z0-9-]|(?:mailto|xmpp):)/).replace("protocol", De).getRegex(), text: ut(false) };
var Tn = { ...Ie, text: pt(Ie.text) };
function ht(a3) {
  if (a3.url === pe.url) {
    if (a3.text === pe.text) return Ie;
    if (a3.text === ct.text) return Tn;
  }
}
var ge = { normal: Be, gfm: zt, pedantic: Bt };
var ie = { normal: qe, gfm: pe, breaks: ct, pedantic: On };
var wn = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
var dt = (a3) => wn[a3];
function S(a3, e) {
  if (e) {
    if (O.escapeTest.test(a3)) return a3.replace(O.escapeReplace, dt);
  } else if (O.escapeTestNoEncode.test(a3)) return a3.replace(O.escapeReplaceNoEncode, dt);
  return a3;
}
function ft(a3) {
  return O.numericCharacterReference.test(a3) ? a3.replace(O.numericCharacterReferenceOrAmpersand, (e, t, n) => {
    if (t === void 0 && n === void 0) return "&amp;";
    let r = t === void 0 ? Number.parseInt(n, 16) : Number.parseInt(t, 10);
    return r === 0 || r > 1114111 || r >= 55296 && r <= 57343 ? "\uFFFD" : r === 38 ? "&amp;" : String.fromCodePoint(r);
  }) : a3;
}
function He(a3) {
  try {
    a3 = encodeURI(a3).replace(O.percentDecode, "%");
  } catch {
    return null;
  }
  return a3;
}
function me(a3, e) {
  let n = a3.replace(O.findPipe, (r, s, i2) => {
    let o = false, l = s;
    for (; --l >= 0 && i2[l] === "\\"; ) o = !o;
    return o ? "|" : " |";
  }).split(O.splitPipe);
  if (O.tableContent.test(n[0]) || n.shift(), n.length > 0 && !O.tableContent.test(n[n.length - 1]) && n.pop(), e) if (n.length > e) n.splice(e);
  else for (; n.length < e; ) n.push("");
  for (let r = 0; r < n.length; r++) {
    let s = n[r], i2 = s.search(O.tableContent);
    if (i2 === -1) {
      n[r] = "";
      continue;
    }
    let o = s.length;
    for (; !O.tableContent.test(s[o - 1]); ) o--;
    n[r] = s.slice(i2, o).replace(O.slashPipe, "|");
  }
  return n;
}
function H(a3, e, t) {
  let n = a3.length;
  if (n === 0) return "";
  let r = 0;
  for (; r < n; ) {
    let s = a3.charAt(n - r - 1);
    if (s === e && !t) r++;
    else if (s !== e && t) r++;
    else break;
  }
  return a3.slice(0, n - r);
}
function be(a3) {
  let e = a3.length;
  for (; e > 0; ) {
    let t = a3.charCodeAt(e - 1);
    if (t !== 32 && t !== 9 && t !== 10) break;
    e--;
  }
  return a3.slice(0, e);
}
function je(a3) {
  let e = a3.split(`
`), t = e.length - 1;
  for (; t >= 0 && O.blankLine.test(e[t]); ) t--;
  return e.length - t <= 2 ? a3 : e.slice(0, t + 1).join(`
`);
}
function ae(a3, e = false) {
  let t = e ? O.multipleSpaceGlobal : O.multipleSpaceTabGlobal;
  return a3.trim().replace(t, " ").toLowerCase().toUpperCase().toLowerCase();
}
function Ne(a3, e) {
  if (a3.indexOf(e[0]) === -1 && a3.indexOf(e[1]) === -1) return -1;
  let t = 0;
  for (let n = 0; n < a3.length; n++) if (a3[n] === "\\") n++;
  else if (a3[n] === e[0]) t++;
  else if (a3[n] === e[1] && (t--, t < 0)) return n;
  return t > 0 ? -2 : -1;
}
var oe = /* @__PURE__ */ new WeakMap();
function Ze(a3) {
  let e = { "*": -1, _: -1 }, t = -1, n = a3.length;
  for (let r = 0; r < n; r++) {
    let s = a3[r];
    if (s !== "*" && s !== "_" && s !== "~") continue;
    let i2 = r === 0 ? `
` : a3[r - 1], o = r + 1;
    for (; o < n && a3[o] === s; ) o++;
    i2 !== " " && i2 !== "	" && i2 !== `
` && i2 !== "\r" && i2 !== "\f" && (s === "~" ? t = r : e[s] = r), r = o - 1;
  }
  return { maskedSrc: a3, lastPossibleEmStrongCloserIndex: e, lastPossibleDelCloserIndex: t };
}
function kt(a3, e) {
  let t = Ze(e), n = oe.get(a3);
  n ? n.push(t) : oe.set(a3, [t]);
}
function xt(a3) {
  let e = oe.get(a3);
  e && (e.pop(), e.length === 0 && oe.delete(a3));
}
function Re(a3, e, t) {
  let n = oe.get(a3)?.at(-1);
  return n && n.maskedSrc === e ? n.lastPossibleEmStrongCloserIndex[t] : Ze(e).lastPossibleEmStrongCloserIndex[t];
}
function Oe(a3, e) {
  let t = oe.get(a3)?.at(-1);
  return t && t.maskedSrc === e ? t.lastPossibleDelCloserIndex : Ze(e).lastPossibleDelCloserIndex;
}
function Y(a3, e = 0) {
  let t = e, n = "";
  for (let r of a3) if (r === "	") {
    let s = 4 - t % 4;
    n += " ".repeat(s), t += s;
  } else n += r, t++;
  return n;
}
function mt(a3) {
  let e, t = false;
  return a3.map((n) => {
    if (t) return n;
    let { depth: r, expanded: s, keptIndent: i2, content: o } = Pn(n, e?.depth ?? 1 / 0);
    if (e?.depth !== r && (e = void 0), e) {
      let c = O.blockquoteFenceClose.exec(o)?.[1];
      return !c || c[0] !== e.marker[0] || c.length < e.marker.length ? i2 : (e = void 0, s);
    }
    if (t = O.blockquoteListItemStart.test(o), t) return n;
    let l = O.blockquoteFenceOpen.exec(o)?.[1];
    return l && (e = { marker: l, depth: r }), s;
  }).join(`
`);
}
function Pn(a3, e) {
  let t = 0, n = 0, r = 0, s = 0, i2 = "";
  for (; r < e; ) {
    let p = t, u = n;
    for (; a3[p] === " " || a3[p] === "	"; ) u += gt(a3[p], u), p++;
    if (a3[p] !== ">" || u - s > 3) break;
    i2 += " ".repeat(u - n) + ">", r++, t = p + 1, n = u + 1, s = a3[t] === " " || a3[t] === "	" ? n + 1 : n;
  }
  if (r === 0) return { depth: r, expanded: a3, keptIndent: a3, content: a3 };
  let o = "", l = "";
  for (; (a3[t] === " " || a3[t] === "	") && n < s + 4; ) {
    let p = gt(a3[t], n);
    o += " ".repeat(p), l += n < s && p > 1 ? " ".repeat(p) : a3[t], n += p, t++;
  }
  let c = a3.slice(t);
  return { depth: r, expanded: i2 + o + c, keptIndent: i2 + l + c, content: " ".repeat(Math.max(0, n - s)) + c };
}
function gt(a3, e) {
  return a3 === "	" ? 4 - e % 4 : 1;
}
function yn(a3, e) {
  let t = "";
  for (let n = 0; n < a3.length; n++) {
    if (a3[n] === "`") {
      let r = e.inline.code.exec(a3.slice(n));
      if (r) {
        t += r[0], n += r[0].length - 1;
        continue;
      }
    }
    if (a3[n] === "\\" && (a3[n + 1] === "[" || a3[n + 1] === "]")) {
      t += a3[n + 1], n++;
      continue;
    }
    t += a3[n];
  }
  return t;
}
function bt(a3, e, t, n, r) {
  let s = e.href, i2 = e.title || null, o = yn(a3[1], r), l = a3[0].charAt(0) === "!", c = n.state.inLink, p = n.state.linkEmitted, u = n.state.inRawBlock;
  n.state.inLink = true, n.state.linkEmitted = false;
  let x2 = n.inlineTokens(a3[1]), b = n.state.linkEmitted;
  if (n.state.linkEmitted = p, n.state.inLink = c, !l) {
    if (b) {
      n.state.inRawBlock = u;
      return;
    }
    n.state.linkEmitted = true;
  }
  return { type: l ? "image" : "link", raw: t, href: s, title: i2, text: o, tokens: x2 };
}
function Sn(a3, e, t, n) {
  let r = t.other.indentCodeCompensation.exec(a3);
  if (r === null) return e;
  let s = r[1].length;
  return e.split(`
`).map((i2) => {
    let o = t.other.beginningSpace.exec(i2);
    if (o === null) return i2;
    let [l] = o, c = l.indexOf("	");
    if (c !== -1 && c < s) {
      if (n) return " ".repeat(4 - s) + i2.slice(c + 1);
      if (a3[s] === "~") return i2;
    }
    return i2.slice(Math.min(l.length, s));
  }).join(`
`);
}
function _n(a3, e, t) {
  if (a3 === "?") return a3;
  if (a3) {
    let r = t.other.blockquoteFenceClose.exec(e);
    return r && r[1][0] === a3[0] && r[1].length >= a3.length ? "" : a3;
  }
  let n = 0;
  for (; n < 3 && e[n] === " "; ) n++;
  return e[n] === "<" || t.other.blockquoteStart.test(e) || t.other.blockquoteListItemStart.test(e) ? "?" : e[n] !== "`" && e[n] !== "~" ? "" : t.other.blockquoteFenceOpen.exec(e)?.[1] ?? "";
}
function Rt(a3, e, t) {
  let n = a3, r;
  for (; !e.test(n) && (r = t.other.nestedBlockMarker.exec(n)); ) n = n.slice(r[0].length);
  return n;
}
function Ot(a3, e, t, n) {
  if (!e.includes("<")) return false;
  for (let r = 0; r < e.length; r++) {
    if (e[r] === "\\") {
      r++;
      continue;
    }
    if (e[r] === "`") {
      let o = n.inline.code.exec(e.slice(r));
      if (o) {
        r += o[0].length - 1;
        continue;
      }
    }
    if (e[r] !== "<") continue;
    let s = a3.slice(t + r), i2 = n.inline.tag.exec(s) || n.inline.autolink.exec(s);
    if (i2) {
      if (i2[0].length > e.length - r) return true;
      r += i2[0].length - 1;
    }
  }
  return false;
}
var L = class {
  options;
  rules;
  lexer;
  constructor(e) {
    this.options = e || E;
  }
  space(e) {
    let t = this.rules.block.newline.exec(e);
    if (t && t[0].length > 0) return { type: "space", raw: t[0] };
  }
  code(e) {
    if (!this.options.pedantic && this.lexer?.state.lastToken?.type === "def") return;
    let t = this.rules.block.code.exec(e);
    if (t) {
      let n = this.options.pedantic ? t[0] : je(t[0]), r = n.replace(this.rules.other.codeRemoveIndent, "");
      return { type: "code", raw: n, codeBlockStyle: "indented", text: r };
    }
  }
  fences(e) {
    let t = this.rules.block.fences.exec(e);
    if (t) {
      let n = t[0], r = Sn(n, t[3] || "", this.rules, this.lexer.state.top && !this.lexer.state.inBlockquote);
      t[3] !== void 0 && (r === "" || r.endsWith(`
`)) && (r += `
`);
      let s = t[2];
      if (s) {
        let i2 = 0, o = s.length;
        for (; i2 < o && (s[i2] === " " || s[i2] === "	"); ) i2++;
        for (; o > i2 && (s[o - 1] === " " || s[o - 1] === "	"); ) o--;
        s = s.slice(i2, o).replace(this.rules.inline.anyPunctuation, "$1");
      }
      return { type: "code", raw: n, lang: s, text: r };
    }
  }
  heading(e) {
    let t = this.rules.block.heading.exec(e);
    if (t) {
      let n = t[2].trim();
      if (this.rules.other.endingHash.test(n)) {
        let r = H(n, "#");
        (this.options.pedantic || !r || this.rules.other.endingSpaceTabChar.test(r)) && (n = r.trim());
      }
      return { type: "heading", raw: H(t[0], `
`), depth: t[1].length, text: n, tokens: this.lexer.inline(n) };
    }
  }
  hr(e) {
    let t = this.rules.block.hr.exec(e);
    if (t) return { type: "hr", raw: H(t[0], `
`) };
  }
  blockquote(e) {
    let t = this.rules.block.blockquote.exec(e);
    if (t) {
      let n = H(t[0], `
`).split(`
`), r = "", s = "", i2 = [];
      for (; n.length > 0; ) {
        let o = false, l = [], c;
        for (c = 0; c < n.length; c++) if (this.rules.other.blockquoteStart.test(n[c])) l.push(n[c]), o = true;
        else if (!o) l.push(n[c]);
        else break;
        n = n.slice(c);
        let p = l.join(`
`), x2 = (this.lexer.state.top && !this.lexer.state.inBlockquote && p.includes("	") ? mt(l) : p).replace(this.rules.other.blockquoteMarkerWhitespace, (m, w, T) => T.startsWith(" ") ? w + " " + T.slice(1) : w + Y(T, w.length)).replace(this.rules.other.blockquoteSetextReplace, `
    $1`).replace(this.rules.other.blockquoteSetextReplace2, "");
        r = r ? `${r}
${p}` : p, s = s ? `${s}
${x2}` : x2;
        let b = this.lexer.state.top, f = this.lexer.state.inBlockquote, k = this.lexer.state.lastToken;
        if (this.lexer.state.top = true, this.lexer.state.inBlockquote = true, this.lexer.blockTokens(x2, i2, true), this.lexer.state.top = b, this.lexer.state.inBlockquote = f, n.length === 0) break;
        let h = i2.length - 1;
        for (; !this.options.pedantic && h >= 0 && i2[h].type === "space"; ) h--;
        let R = i2[h], d = i2.slice(h + 1).map((m) => m.raw).join("");
        if (R?.type === "code" || R?.type === "heading" || R?.type === "hr" || R?.type === "html" || R?.type === "table") break;
        if (R?.type === "blockquote") {
          let m = R, w = n.join(`
`), T = m.raw + d + `
` + w.replace(this.rules.other.blockquoteSetextReplace2, "");
          this.lexer.state.inBlockquote = true, this.lexer.state.lastToken = i2[h - 1];
          let z = this.blockquote(T);
          this.lexer.state.inBlockquote = f, this.lexer.state.lastToken = k, i2.splice(h, i2.length - h, z);
          let M = T.slice(z.raw.length), A = M.startsWith(`
`) ? M.slice(1) : M, $ = A ? A.split(`
`).length : 0, q = $ ? n.slice(0, -$) : n;
          if (q.length > 0 && (r = `${r}
${q.join(`
`)}`), s = s.substring(0, s.length - d.length - m.text.length) + z.text, n = n.slice(q.length), n.length > 0 && this.rules.other.blockquoteStart.test(n[0])) continue;
          break;
        } else if (R?.type === "list") {
          let m = R, w = ($) => ($.includes("	") ? $.replace(this.rules.other.blockquoteMarkerWhitespace, (le, G, C) => C.startsWith(" ") ? G + " " + C.slice(1) : G + Y(C, G.length)) : $).replace(this.rules.other.blockquoteSetextReplace2, ""), T = m.raw + d + `
` + w(n.join(`
`));
          this.lexer.state.inBlockquote = true, this.lexer.state.lastToken = i2[h - 1];
          let z = this.list(T);
          this.lexer.state.top = b, this.lexer.state.inBlockquote = f, this.lexer.state.lastToken = k, i2.splice(h, i2.length - h, z);
          let M = m.raw.length + d.length, A = z.raw.length > M ? T.slice(M + 1, z.raw.length).split(`
`).length : 0;
          if (A > 0) {
            let $ = n.slice(0, A).join(`
`);
            r = `${r}
${$}`, s = `${s}
${w($)}`;
          }
          if (n = n.slice(A), n.length > 0 && !this.rules.other.blockquoteStart.test(n[0])) break;
          continue;
        }
      }
      return { type: "blockquote", raw: r, tokens: i2, text: s };
    }
  }
  list(e) {
    let t = this.rules.block.list.exec(e);
    if (t) {
      if (!this.options.pedantic && this.lexer.state.lastToken?.type === "text" && !this.rules.other.listInterruptsParagraph.test(e)) return;
      let n = e, r = () => n.length - e.length, s = t[1].trim(), i2 = s.length > 1, o = { type: "list", raw: "", ordered: i2, start: i2 ? +s.slice(0, -1) : "", loose: false, items: [] };
      s = i2 ? `\\d{1,9}\\${s.slice(-1)}` : `\\${s}`, this.options.pedantic && (s = i2 ? s : "[*+-]");
      let l = this.rules.other.listItemRegex(s), c = false;
      for (; e; ) {
        let b = false, f = "";
        if (!(t = l.exec(e)) || this.rules.block.hr.test(e)) break;
        let k = r();
        e = e.substring(t[0].length);
        let h = t[2].split(`
`, 1)[0], R = t[1].length, d = this.options.pedantic ? Y(h, R) : h.replace(this.rules.other.leadingSpaceTab, (M) => Y(M, R)), m = e.split(`
`, 1)[0], w = this.rules.other.blankLine.test(d), T = 0;
        if (this.options.pedantic ? (T = 2, f = d.replace(this.rules.other.leadingSpaceTab, "")) : w ? T = R + 1 : (T = d.search(this.rules.other.nonSpaceChar), T = T > 4 ? 1 : T, f = d.slice(T), d = f, T += R), w && this.rules.other.blankLine.test(m)) {
          do
            e = e.substring(m.length + 1), m = e.split(`
`, 1)[0];
          while (e && this.rules.other.blankLine.test(m));
          b = true;
        }
        if (!b) {
          let M = this.rules.other.nextBulletRegex(T), A = this.rules.other.hrRegex(T), $ = this.rules.other.fencesBeginRegex(T), q = this.options.pedantic ? this.rules.other.pedanticHeadingBeginRegex(T) : this.rules.other.headingBeginRegex(T), le = this.rules.other.htmlBeginRegex(T), G = this.rules.other.blockquoteBeginRegex(T), C = false, D = this.options.pedantic ? -2 : -1, Q = 0, U = 0, K = "", Te = 0;
          for (; e; ) {
            let Fe = e.split(`
`, 1)[0], N;
            if (m = Fe, this.options.pedantic ? (m = m.replace(this.rules.other.listReplaceNesting, "  "), N = m) : N = m.replace(this.rules.other.leadingSpaceTab, (Z) => Y(Z)), $.test(m) || q.test(m) || le.test(m) || G.test(m) || M.test(m) || A.test(m)) break;
            if (N.search(this.rules.other.nonSpaceChar) >= T || this.rules.other.blankLine.test(m)) f += `
` + N.slice(T), C = false;
            else {
              if (w) break;
              if (!this.options.pedantic && !C && K !== "?") {
                for (let y of f.slice(Te).split(`
`)) K = _n(K, y, this.rules);
                if (Te = f.length + 1, K && K !== "?") break;
              }
              if (D > -2 && U <= f.length) {
                for (let y of f.slice(U).split(`
`)) {
                  let te2 = y.search(this.rules.other.nonSpaceChar);
                  if (D >= 0 && te2 >= 0 && (te2 >= D + 4 || !this.rules.other.listTextInterrupt.test(y.slice(te2)))) continue;
                  D = -1;
                  let v = y.includes("	") ? y : Rt(y, A, this.rules), ue = v.search(this.rules.other.nonSpaceChar);
                  if (ue < 0 || ue > 3) continue;
                  let ye = v.slice(ue);
                  if (!this.rules.other.listTextInterrupt.test(ye)) D = y.length - ye.length, Q = v === y ? D + 4 : 0;
                  else if ("`~<".includes(ye[0])) {
                    D = -2;
                    break;
                  }
                }
                U = f.length + 1;
              }
              let Z = d;
              if (!this.options.pedantic && !f.includes(`
`) && !d.includes("	") && (Z = Rt(d, A, this.rules), this.rules.other.blankLine.test(Z))) break;
              let we = !C && Z.replace(this.rules.other.tabCharGlobal, "    ").search(this.rules.other.nonSpaceChar) >= 4;
              if (!C) {
                if (we && D < 0 || $.test(Z) || q.test(Z) || le.test(Z) || A.test(Z)) break;
                if (!this.options.pedantic) {
                  let y = d.replace(this.rules.other.nestedContainerMarkers, "");
                  if (this.rules.block.fences.test(y) || this.rules.block.heading.test(y) || this.rules.block.hr.test(y)) break;
                }
              }
              let Ge = !this.options.pedantic && this.rules.other.listSetextUnderline.test(m) && (we || C || !m.includes("	") && this.rules.block.lheading.test(`${d}
${m}`)) ? " ".repeat(we ? Q : D >= 0 && !Q ? 0 : 4) + m.trimStart() : m, Pe = !this.options.pedantic && !C && N.startsWith("    ") ? this.rules.block.list.exec(d) : null;
              if (Pe?.[2]) {
                let y = Pe[1].length, te2 = Pe[2].replace(this.rules.other.leadingSpaceTab, (ue) => Y(ue, y)), v = te2.search(this.rules.other.nonSpaceChar);
                v > 0 && v <= 4 && !this.rules.other.nestedBlockMarker.test(te2.slice(v)) && N.search(this.rules.other.nonSpaceChar) >= y + v && this.rules.other.listInterruptsParagraph.test(N.slice(y + v)) && (Ge = `    ${N}`);
              }
              f += `
` + Ge, U = f.length + 1, Te = U, C = true;
            }
            w = this.rules.other.blankLine.test(m), e = e.substring(Fe.length + 1), d = N.slice(T);
          }
        }
        let z = n.slice(k, r());
        o.loose || (c ? o.loose = true : this.rules.other.doubleBlankLine.test(z) && (c = true)), o.items.push({ type: "list_item", raw: z, task: !!this.options.gfm && this.rules.other.listIsTask.test(f), loose: false, text: f, tokens: [] });
      }
      let p = o.items.at(-1);
      if (p) p.raw = be(p.raw), p.text = be(p.text);
      else return;
      o.raw = be(n.slice(0, r()));
      let u = [], x2 = this.lexer.state.top;
      for (let b of o.items) if (this.lexer.state.top = false, u.push(this.lexer.inlineQueue.length), b.tokens = this.lexer.blockTokens(b.text, []), !o.loose) {
        let f = b.tokens.filter((h) => h.type === "space"), k = f.length > 0 && f.some((h) => this.rules.other.anyLine.test(h.raw));
        o.loose = k;
      }
      this.lexer.state.top = x2;
      for (let b = 0; b < o.items.length; b++) {
        let f = o.items[b], k = f.tokens[0];
        if (f.task && (k?.type === "text" || k?.type === "paragraph")) {
          f.text = f.text.replace(this.rules.other.listReplaceTask, ""), k.raw = k.raw.replace(this.rules.other.listReplaceTask, ""), k.text = k.text.replace(this.rules.other.listReplaceTask, "");
          let h = this.lexer.inlineQueue;
          for (let d = u[b]; d < h.length; d++) if (h[d].tokens === k.tokens) {
            h[d].src = h[d].src.replace(this.rules.other.listReplaceTask, "");
            break;
          }
          let R = this.rules.other.listTaskCheckbox.exec(f.raw);
          if (R) {
            let d = { type: "checkbox", raw: R[0] + " ", checked: R[0] !== "[ ]" };
            f.checked = d.checked, o.loose ? k.tokens ? (k.raw = d.raw + k.raw, k.text = d.raw + k.text, k.tokens.unshift(d)) : f.tokens.unshift({ type: "paragraph", raw: d.raw, text: d.raw, tokens: [d] }) : f.tokens.unshift(d);
          }
        } else f.task && (f.task = false);
      }
      if (o.loose) for (let b of o.items) {
        b.loose = true;
        for (let f of b.tokens) f.type === "text" && (f.type = "paragraph");
      }
      return o;
    }
  }
  html(e) {
    let t = this.rules.block.html.exec(e);
    if (t) {
      let n = this.lexer.state.lastToken?.type;
      if (!this.options.pedantic && (n === "paragraph" || n === "text") && !this.rules.other.htmlBeginRegex(4).test(e)) return;
      let r = je(t[0]);
      return { type: "html", block: true, raw: r, pre: t[1] === "pre" || t[1] === "script" || t[1] === "style", text: r };
    }
  }
  def(e) {
    let t = this.rules.block.def.exec(e);
    if (t) {
      if (!this.rules.other.startAngleBracket.test(t[2]) && Ne(t[2], "()") !== -1) return;
      let n = ae(t[1], this.options.pedantic), r = t[2] ? t[2].replace(this.rules.other.hrefBrackets, "$1").replace(this.rules.inline.anyPunctuation, "$1") : "", s = t[3] ? t[3].substring(1, t[3].length - 1).replace(this.rules.inline.anyPunctuation, "$1") : t[3];
      return { type: "def", tag: n, raw: H(t[0], `
`), href: r, title: s };
    }
  }
  table(e) {
    let t, n;
    if (this.options.gfm && !this.options.pedantic) {
      let o = this.rules.other.tableHeader.exec(e);
      if (!o || !this.rules.other.tableDelimiter.test(o[2]) || (t = me(o[1]), n = o[2].replace(this.rules.other.tableAlignChars, "").split("|"), t.length !== n.length)) return;
    }
    let r = this.rules.block.table.exec(e);
    if (!r || !this.rules.other.tableDelimiter.test(r[2])) return;
    t ??= me(r[1]), n ??= r[2].replace(this.rules.other.tableAlignChars, "").split("|");
    let s = this.rules.other.tableContent.test(r[3] ?? "") ? r[3].replace(this.rules.other.tableRowBlankLine, "").split(`
`) : [], i2 = { type: "table", raw: H(r[0], `
`), header: [], align: [], rows: [] };
    if (t.length === n.length) {
      for (let o of n) this.rules.other.tableAlignRight.test(o) ? i2.align.push("right") : this.rules.other.tableAlignCenter.test(o) ? i2.align.push("center") : this.rules.other.tableAlignLeft.test(o) ? i2.align.push("left") : i2.align.push(null);
      for (let o = 0; o < t.length; o++) i2.header.push({ text: t[o], tokens: this.lexer.inline(t[o]), header: true, align: i2.align[o] });
      for (let o of s) i2.rows.push(me(o, i2.header.length).map((l, c) => ({ text: l, tokens: this.lexer.inline(l), header: false, align: i2.align[c] })));
      return i2;
    }
  }
  lheading(e) {
    let n = (!this.options.pedantic && this.lexer?.state.lastToken?.type === "def" ? this.rules.block.lheadingAfterDef : this.rules.block.lheading).exec(e);
    if (n) {
      let r = n[1].trim();
      return !this.options.pedantic && r.includes(`
`) && (r = r.replace(this.rules.other.setextContinuationIndent, `
`)), { type: "heading", raw: H(n[0], `
`), depth: n[2].charAt(0) === "=" ? 1 : 2, text: r, tokens: this.lexer.inline(r) };
    }
  }
  paragraph(e) {
    let t = this.rules.block.paragraph.exec(e);
    if (t) {
      let n = t[1].charAt(t[1].length - 1) === `
` ? t[1].slice(0, -1) : t[1], r = n.indexOf(`
`) === -1 && n.charCodeAt(0) > 32 ? n : n.replace(this.rules.other.leadingSpaceTabGlobal, "");
      return { type: "paragraph", raw: t[0], text: r, tokens: this.lexer.inline(r) };
    }
  }
  text(e) {
    let t = this.rules.block.text.exec(e);
    if (t) {
      let n = t[0], r = t[0], s = this.rules.other.textIndentedContinuation.exec(e.slice(n.length));
      return s && (n += s[0], r += s[0].replace(this.rules.other.codeRemoveIndent, "")), { type: "text", raw: n, text: r, tokens: this.lexer.inline(r) };
    }
  }
  escape(e) {
    if (e.charCodeAt(0) !== 92) return;
    let t = this.rules.inline.escape.exec(e);
    if (t) return { type: "escape", raw: t[0], text: t[1] };
  }
  tag(e) {
    if (e.charCodeAt(0) !== 60) return;
    let t = this.rules.inline.tag.exec(e);
    if (t) return !this.lexer.state.inLink && this.rules.other.startATag.test(t[0]) ? this.lexer.state.inLink = true : this.lexer.state.inLink && this.rules.other.endATag.test(t[0]) && (this.lexer.state.inLink = false), !this.lexer.state.inRawBlock && this.rules.other.startPreScriptTag.test(t[0]) ? this.lexer.state.inRawBlock = true : this.lexer.state.inRawBlock && this.rules.other.endPreScriptTag.test(t[0]) && (this.lexer.state.inRawBlock = false), { type: "html", raw: t[0], inLink: this.lexer.state.inLink, inRawBlock: this.lexer.state.inRawBlock, block: false, text: t[0] };
  }
  link(e) {
    if (this.lexer.state.linkParenPossible === false) return;
    let t = e.charCodeAt(0);
    if (t !== 91 && t !== 33) return;
    let n = this.rules.inline.link.exec(e);
    if (n) {
      let r = n[0].charAt(0) === "!" ? 2 : 1;
      if (!this.options.pedantic && Ot(e, n[1], r, this.rules)) return;
      let s = n[2].trim();
      if (!this.options.pedantic && this.rules.other.startAngleBracket.test(s)) {
        if (!this.rules.other.endAngleBracket.test(s)) return;
        let c = H(s.slice(0, -1), "\\");
        if ((s.length - c.length) % 2 === 0) return;
      } else {
        let c = Ne(n[2], "()");
        if (c === -2) return;
        if (c > -1) {
          let u = (n[0].charAt(0) === "!" ? 5 : 4) + n[1].length + c;
          n[2] = n[2].substring(0, c), n[0] = n[0].substring(0, u).trim(), n[3] = "";
        }
      }
      let i2 = H(n[0].slice(0, -1), "\\");
      if ((n[0].length - i2.length) % 2 === 0) return;
      let o = n[2], l = "";
      if (this.options.pedantic) {
        let c = this.rules.other.pedanticHrefTitle.exec(o);
        c && (o = c[1], l = c[3]);
      } else l = n[3] ? n[3].slice(1, -1) : "";
      return this.options.pedantic && (o = o.trim()), this.rules.other.startAngleBracket.test(o) && (this.options.pedantic && !this.rules.other.endAngleBracket.test(s) ? o = o.slice(1) : o = o.slice(1, -1)), bt(n, { href: o && o.replace(this.rules.inline.anyPunctuation, "$1"), title: l && l.replace(this.rules.inline.anyPunctuation, "$1") }, n[0], this.lexer, this.rules);
    }
  }
  reflink(e, t) {
    let n = e.charCodeAt(0);
    if (n !== 91 && n !== 33) return;
    let r;
    if ((r = this.rules.inline.reflink.exec(e)) || (r = this.rules.inline.nolink.exec(e))) {
      let s = r[0].charAt(0) === "!" ? 2 : 1;
      if (!this.options.pedantic && Ot(e, r[1], s, this.rules)) return;
      let i2 = t[ae(r[2] || r[1], this.options.pedantic)];
      if (!i2) {
        let o = r[0].charAt(0);
        return { type: "text", raw: o, text: o };
      }
      return bt(r, i2, r[0], this.lexer, this.rules);
    }
  }
  emStrong(e, t, n = "") {
    let r = this.rules.inline.emStrongLDelim.exec(e);
    if (!r || !r[1] && !r[2] && !r[3] && !r[4]) return;
    let s = r[0][0], i2 = n === s, o = t.length - e.length, l = o;
    for (; !this.options.pedantic && l > 0 && t[l - 1] === s; ) l--;
    let c = [...t.slice(Math.max(0, l - 2), l)].at(-1) ?? "", p = c === "*" || c === "_" || this.rules.inline.punctuation.test(c);
    l < o && (n = c);
    let u = l < o ? p : n === "*" || n === "_" || this.rules.inline.punctuation.test(n);
    if (r[4] && this.rules.other.unicodeAlphaNumeric.test(n)) return;
    let x2 = r[1] || r[3] || "";
    if (!x2 || !n || u) {
      let b = [...r[0]].length - 1, f, k, h = b, R = 0, d = 0, m = 0, w = 0, T = s === "*" ? "_" : "*", z = o - l + b, M = !this.options.pedantic && !!c.trim() && (!!x2 || s === "*" && !p);
      if (s !== "*" && s !== "_") return;
      let A = s === "*" ? this.rules.inline.emStrongRDelimAst : this.rules.inline.emStrongRDelimUnd, $ = Re(this, t, s), q = t.length - e.length + b;
      if ($ < q) return;
      t = t.slice(-1 * e.length + b);
      let le = $ - q;
      for (A.lastIndex = 0; (r = A.exec(t)) !== null && !(r.index > le); ) {
        if (f = r[1] || r[2] || r[3] || r[4] || r[5] || r[6], !f) continue;
        k = [...f].length;
        let G = k > h - b, C = k <= d && !!((m + k) % 3 || !(m % 3 || k % 3));
        if (C) {
          for (; w < r.index && t[w] !== T; ) w++;
          C = w >= r.index;
        }
        if (r[3] || r[4]) {
          h += k;
          continue;
        } else if ((r[5] || r[6] || M && G) && z % 3 && !((z + k) % 3)) {
          if (i2 && (r[5] || r[6])) break;
          C ? (R -= k, d -= k) : (R += k, !this.options.pedantic && (r[5] || r[6]) && (d += k, m = k));
          continue;
        }
        if (C && h <= k) break;
        if (h -= k, G && (d = 0), h > 0) continue;
        k = Math.min(k, k + h + R);
        let D = [...r[0]][0].length, Q = e.slice(0, b + r.index + D + k);
        if (Math.min(b, k) % 2) {
          let K = Q.slice(1, -1);
          return { type: "em", raw: Q, text: K, tokens: this.lexer.inlineTokens(K) };
        }
        let U = Q.slice(2, -2);
        return { type: "strong", raw: Q, text: U, tokens: this.lexer.inlineTokens(U) };
      }
    }
  }
  codespan(e) {
    if (e.charCodeAt(0) !== 96) return;
    let t = this.rules.inline.code.exec(e);
    if (t) {
      let n = t[2].replace(this.rules.other.newLineCharGlobal, " "), r = this.rules.other.nonSpaceChar.test(n), s = this.rules.other.startingSpaceChar.test(n) && this.rules.other.endingSpaceChar.test(n);
      return r && s && (n = n.substring(1, n.length - 1)), { type: "codespan", raw: t[0], text: n };
    }
  }
  br(e) {
    let t = e.charCodeAt(0);
    if (t !== 32 && t !== 92 && t !== 10) return;
    let n = this.rules.inline.br.exec(e);
    if (n) return { type: "br", raw: n[0] };
  }
  del(e, t, n = "") {
    if (e.charCodeAt(0) !== 126) return;
    let r = this.rules.inline.delLDelim.exec(e);
    if (!r) return;
    if (!(r[1] || "") || !n || this.rules.inline.punctuation.test(n)) {
      let i2 = [...r[0]].length - 1, o, l, c = i2, p = this.rules.inline.delRDelim, u = Oe(this, t), x2 = t.length - e.length + i2;
      if (u < x2) return;
      t = t.slice(-1 * e.length + i2);
      let b = u - x2;
      for (p.lastIndex = 0; (r = p.exec(t)) !== null && !(r.index > b); ) {
        if (o = r[1] || r[2] || r[3] || r[4] || r[5] || r[6], !o || (l = [...o].length, l !== i2)) continue;
        if (r[3] || r[4]) {
          c += l;
          continue;
        }
        if (c -= l, c > 0) continue;
        l = Math.min(l, l + c);
        let f = [...r[0]][0].length, k = e.slice(0, i2 + r.index + f + l), h = k.slice(i2, -i2);
        return { type: "del", raw: k, text: h, tokens: this.lexer.inlineTokens(h) };
      }
    }
  }
  autolink(e) {
    if (e.charCodeAt(0) !== 60) return;
    let t = this.rules.inline.autolink.exec(e);
    if (t) {
      let n, r;
      return t[2] === "@" ? (n = t[1], r = "mailto:" + n) : (n = t[1], r = n), { type: "link", raw: t[0], text: n, href: r, autolink: true, tokens: [{ type: "text", raw: n, text: n }] };
    }
  }
  url(e) {
    let t;
    if (t = this.rules.inline.url.exec(e)) {
      let n, r;
      if (t[2] === "@") n = t[0], r = "mailto:" + n;
      else {
        let s;
        do
          s = t[0], t[0] = this.rules.inline._backpedal.exec(t[0])?.[0] ?? "";
        while (s !== t[0]);
        n = t[0], t[1] === "www." ? r = "http://" + t[0] : r = t[0];
      }
      return { type: "link", raw: t[0], text: n, href: r, autolink: true, tokens: [{ type: "text", raw: n, text: n }] };
    }
  }
  inlineText(e) {
    return ve(e, this.rules.inline.text, this.lexer.state.inRawBlock);
  }
};
function ve(a3, e, t) {
  let n = e.exec(a3);
  if (n) return { type: "text", raw: n[0], text: t ? n[0] : ft(n[0]), escaped: t };
}
var _ = class a {
  tokens;
  options;
  state;
  inlineQueue;
  tokenizer;
  constructor(e) {
    this.tokens = [], this.tokens.links = /* @__PURE__ */ Object.create(null), this.options = e || E, this.options.tokenizer = this.options.tokenizer || new L(), this.tokenizer = this.options.tokenizer, this.tokenizer.options = this.options, this.tokenizer.lexer = this, this.inlineQueue = [], this.state = { inLink: false, inRawBlock: false, linkEmitted: false, linkParenPossible: true, top: true, inBlockquote: false };
    let t = { other: O, block: ge.normal, inline: ie.normal };
    this.options.pedantic ? (t.block = ge.pedantic, t.inline = ie.pedantic) : this.options.gfm && (t.block = ge.gfm, this.options.breaks ? t.inline = ie.breaks : t.inline = ie.gfm), this.tokenizer.rules = t;
  }
  static get rules() {
    return { block: ge, inline: ie };
  }
  static lex(e, t) {
    return new a(t).lex(e);
  }
  static lexInline(e, t) {
    let n = new a(t);
    return e.includes("\r") && (e = e.replace(O.carriageReturn, `
`)), n.inlineTokens(e);
  }
  lex(e) {
    e = e.replace(O.carriageReturn, `
`), this.blockTokens(e, this.tokens);
    for (let t = 0; t < this.inlineQueue.length; t++) {
      let n = this.inlineQueue[t];
      this.state.inRawBlock = false, this.inlineTokens(n.src, n.tokens);
    }
    return this.inlineQueue = [], this.tokens;
  }
  blockTokens(e, t = [], n = false) {
    this.tokenizer.lexer = this;
    let r = this.state.lastToken;
    this.options.pedantic && (e = e.replace(O.tabCharGlobal, "    ").replace(O.spaceLine, ""));
    let s = 1 / 0, i2, o = this.options.gfm && !this.options.pedantic && this.tokenizer.paragraph === L.prototype.paragraph;
    for (; e; ) {
      if (e.length < s) s = e.length;
      else {
        this.#r(e.charCodeAt(0));
        break;
      }
      this.state.lastToken = t.at(-1);
      let l;
      if (this.options.extensions?.block?.some((p) => (l = p.call({ lexer: this }, e, t)) ? (e = e.substring(l.raw.length), t.push(l), true) : false)) continue;
      if (l = this.tokenizer.space(e)) {
        e = e.substring(l.raw.length);
        let p = t.at(-1);
        l.raw.length === 1 && p !== void 0 ? p.raw += `
` : t.push(l);
        continue;
      }
      if (l = this.tokenizer.code(e)) {
        e = e.substring(l.raw.length);
        let p = t.at(-1);
        p?.type === "paragraph" || p?.type === "text" ? (p.raw += (p.raw.endsWith(`
`) ? "" : `
`) + l.raw, p.text += `
` + l.text, this.inlineQueue.at(-1).src = p.text) : t.push(l);
        continue;
      }
      if (l = this.tokenizer.fences(e)) {
        e = e.substring(l.raw.length), t.push(l);
        continue;
      }
      if (l = this.tokenizer.heading(e)) {
        e = e.substring(l.raw.length), t.push(l);
        continue;
      }
      if (l = this.tokenizer.hr(e)) {
        e = e.substring(l.raw.length), t.push(l);
        continue;
      }
      if (l = this.tokenizer.blockquote(e)) {
        e = e.substring(l.raw.length), t.push(l);
        continue;
      }
      if (l = this.tokenizer.list(e)) {
        e = e.substring(l.raw.length), t.push(l);
        continue;
      }
      if (l = this.tokenizer.html(e)) {
        e = e.substring(l.raw.length), t.push(l);
        continue;
      }
      if (l = this.tokenizer.def(e)) {
        e = e.substring(l.raw.length);
        let p = t.at(-1);
        p?.type === "paragraph" || p?.type === "text" ? (p.raw += (p.raw.endsWith(`
`) ? "" : `
`) + l.raw, p.text += `
` + l.raw, this.inlineQueue.at(-1).src = p.text) : (this.tokens.links[l.tag] || (this.tokens.links[l.tag] = { href: l.href, title: l.title }), t.push(l));
        continue;
      }
      if (l = this.tokenizer.table(e)) {
        e = e.substring(l.raw.length), t.push(l);
        continue;
      }
      if (l = this.tokenizer.lheading(e)) {
        e = e.substring(l.raw.length), t.push(l);
        continue;
      }
      let c = e;
      if (this.options.extensions?.startBlock) {
        let p = 1 / 0, u = e.slice(1), x2;
        this.options.extensions.startBlock.forEach((b) => {
          x2 = b.call({ lexer: this }, u), typeof x2 == "number" && x2 >= 0 && (p = Math.min(p, x2));
        }), p < 1 / 0 && p >= 0 && (c = e.substring(0, p + 1));
      }
      if (this.state.top && (l = this.tokenizer.paragraph(c))) {
        let p = t.at(-1);
        (n || p === i2 && o) && p?.type === "paragraph" ? (p.raw += (p.raw.endsWith(`
`) ? "" : `
`) + l.raw, p.text += `
` + l.text, this.inlineQueue.pop(), this.inlineQueue.at(-1).src = p.text, i2 = p) : (t.push(l), i2 = l), n = c.length !== e.length, e = e.substring(l.raw.length);
        continue;
      }
      if (l = this.tokenizer.text(e)) {
        e = e.substring(l.raw.length);
        let p = t.at(-1);
        p?.type === "text" ? (p.raw += (p.raw.endsWith(`
`) ? "" : `
`) + l.raw, p.text += `
` + l.text, this.inlineQueue.pop(), this.inlineQueue.at(-1).src = p.text) : t.push(l);
        continue;
      }
      if (e) {
        this.#r(e.charCodeAt(0));
        break;
      }
    }
    return this.state.top = true, this.state.lastToken = r, t;
  }
  inline(e, t = []) {
    return this.inlineQueue.push({ src: e, tokens: t }), t;
  }
  #e(e) {
    if (!e.includes("[")) return false;
    let t = this.tokenizer.rules.inline.link;
    for (let n of e.matchAll(this.tokenizer.rules.inline.blockSkip)) if (t.test(n[0]) && e.charAt(n.index - 1) !== "!") return true;
    for (let n of e.matchAll(this.tokenizer.rules.inline.reflinkSearch)) {
      let r = n[0], s = r.lastIndexOf("[");
      if (!(r.charAt(0) === "!" || !Object.hasOwn(this.tokens.links, ae(r.slice(s + 1, -1), this.options.pedantic))) && !(s > 1 && this.#e(r.slice(1, s - 1)))) return true;
    }
    return false;
  }
  inlineTokens(e, t = []) {
    this.tokenizer.lexer = this;
    let n = this.state.linkParenPossible;
    this.state.linkParenPossible = e.includes(")");
    try {
      return this.#t(e, t);
    } finally {
      this.state.linkParenPossible = n;
    }
  }
  #t(e, t) {
    let n = e.includes("*") || e.includes("_") || e.includes("~"), r = n || this.options.hooks?.emStrongMask || this.tokenizer.emStrong !== L.prototype.emStrong || this.tokenizer.del !== L.prototype.del ? this.#i(e) : e;
    if (!n) return this.#n(e, r, t);
    kt(this.tokenizer, r);
    try {
      return this.#n(e, r, t);
    } finally {
      xt(this.tokenizer);
    }
  }
  #n(e, t, n) {
    let r = this.tokenizer.url === L.prototype.url && this.tokenizer.inlineText === L.prototype.inlineText && ht(this.tokenizer.rules.inline), s = e.length, i2 = r && e.includes("@") ? e.matchAll(r.bare) : void 0, o = i2?.next().value, l = false, c = "", p = 1 / 0;
    for (; e; ) {
      if (e.length < p) p = e.length;
      else {
        this.#r(e.charCodeAt(0));
        break;
      }
      l || (c = ""), l = false;
      let u;
      if (this.options.extensions?.inline?.some((h) => (u = h.call({ lexer: this }, e, n)) ? (e = e.substring(u.raw.length), n.push(u), true) : false)) continue;
      if (u = this.tokenizer.escape(e)) {
        e = e.substring(u.raw.length), n.push(u);
        continue;
      }
      if (u = this.tokenizer.tag(e)) {
        e = e.substring(u.raw.length), n.push(u);
        continue;
      }
      if (u = this.tokenizer.link(e)) {
        e = e.substring(u.raw.length), n.push(u);
        continue;
      }
      if (u = this.tokenizer.reflink(e, this.tokens.links)) {
        e = e.substring(u.raw.length);
        let h = n.at(-1);
        u.type === "text" && h?.type === "text" ? (h.raw += u.raw, h.text += u.text) : n.push(u);
        continue;
      }
      let x2 = e[0];
      if (x2 === "*" || x2 === "_") {
        let h = t.length - e.length;
        if (Re(this.tokenizer, t, x2) <= h) {
          let d = 1;
          for (; d < e.length && e.charCodeAt(d) === x2.charCodeAt(0); ) d++;
          let m = e.substring(0, d), w = n.at(-1);
          w?.type === "text" && !!w.escaped === this.state.inRawBlock ? (w.raw += m, w.text += m) : n.push({ type: "text", raw: m, text: m, escaped: this.state.inRawBlock }), e = e.substring(d), c = x2, l = true;
          continue;
        }
      } else if (x2 === "~") {
        let h = t.length - e.length;
        if (Oe(this.tokenizer, t) <= h) {
          let d = 1;
          for (; d < e.length && e.charCodeAt(d) === 126; ) d++;
          let m = e.substring(0, d), w = n.at(-1);
          w?.type === "text" && !!w.escaped === this.state.inRawBlock ? (w.raw += m, w.text += m) : n.push({ type: "text", raw: m, text: m, escaped: this.state.inRawBlock }), e = e.substring(d), c = x2, l = true;
          continue;
        }
      }
      if (u = this.tokenizer.emStrong(e, t, c)) {
        e = e.substring(u.raw.length), n.push(u);
        continue;
      }
      if (u = this.tokenizer.codespan(e)) {
        e = e.substring(u.raw.length), n.push(u);
        continue;
      }
      if (u = this.tokenizer.br(e)) {
        e = e.substring(u.raw.length), n.push(u);
        continue;
      }
      if (u = this.tokenizer.del(e, t, c)) {
        e = e.substring(u.raw.length), n.push(u);
        continue;
      }
      if (u = this.tokenizer.autolink(e)) {
        e = e.substring(u.raw.length), n.push(u);
        continue;
      }
      let b = 1 / 0, f = 1 / 0;
      if (i2 && !this.state.inLink) {
        let h = s - e.length;
        for (; o && o.index + o[0].length <= h; ) o = i2.next().value;
        o && (b = o.index + o[1].length - h, f = o.index + o[0].length - h);
      }
      if (!this.state.inLink && (!r || b <= 0 || r.urlStart.test(e)) && (u = this.tokenizer.url(e))) {
        e = e.substring(u.raw.length), n.push(u);
        continue;
      }
      let k = e;
      if (this.options.extensions?.startInline) {
        let h = 1 / 0, R = e.slice(1), d;
        this.options.extensions.startInline.forEach((m) => {
          d = m.call({ lexer: this }, R), typeof d == "number" && d >= 0 && (h = Math.min(h, d));
        }), h < 1 / 0 && h >= 0 && (k = e.substring(0, h + 1));
      }
      if (b > 0 && f < k.length && (k = k.slice(0, b)), u = r ? ve(k, r.text, this.state.inRawBlock) : this.tokenizer.inlineText(k), u) {
        if (e = e.substring(u.raw.length), u.raw.slice(-1) !== "_") {
          let R = u.raw, d = R.charCodeAt(R.length - 1);
          c = d >= 56320 && d <= 57343 && R.length >= 2 && R.charCodeAt(R.length - 2) >= 55296 && R.charCodeAt(R.length - 2) <= 56319 ? R.slice(-2) : R.slice(-1);
        }
        l = true;
        let h = n.at(-1);
        h?.type === "text" ? (h.raw += u.raw, h.text += u.text) : n.push(u);
        continue;
      }
      if (e) {
        this.#r(e.charCodeAt(0));
        break;
      }
    }
    return n;
  }
  #s(e, t) {
    let { blockSkip: n, tag: r, autolink: s } = this.tokenizer.rules.inline, i2 = "", o = 0, l, c = t.lastIndexOf(">"), p;
    for (n.lastIndex = 0; l = n.exec(e); ) {
      let u = l.index + (l[2] ? l[2].length : 0), x2 = l.index + l[0].length;
      if (e.charAt(u) === "<") {
        if (l[0] === "<" && (p ??= [t.lastIndexOf("-->"), t.lastIndexOf("?>"), t.lastIndexOf("]]>")]), u > c || p && l[0] === "<" && (t.startsWith("<!--", u) && p[0] < u || t.startsWith("<?", u) && p[1] < u || t.startsWith("<![CDATA[", u) && p[2] < u)) {
          n.lastIndex = u + 1;
          continue;
        }
        let b = t.slice(u), f = r.exec(b) || s.exec(b);
        if (!f) {
          n.lastIndex = u + 1;
          continue;
        }
        x2 = u + f[0].length, n.lastIndex = x2;
      }
      i2 += e.slice(o, u) + "[" + "a".repeat(x2 - u - 2) + "]", o = x2;
    }
    return i2 + e.slice(o);
  }
  #i(e) {
    let t = e;
    if (this.tokens.links && e.includes("[")) {
      let n = this.tokenizer.rules.inline.reflinkSearch, r = (s) => {
        let i2 = s.lastIndexOf("[");
        if (!Object.hasOwn(this.tokens.links, ae(s.slice(i2 + 1, -1), this.options.pedantic))) return s;
        if (i2 > 1 && s.charAt(0) !== "!") {
          let o = s.slice(1, i2 - 1);
          if (this.#e(o)) return "[" + o.replace(n, r) + "][" + "a".repeat(s.length - i2 - 2) + "]";
        }
        return "[" + "a".repeat(s.length - 2) + "]";
      };
      t = t.replace(n, r);
    }
    return t = t.replace(this.tokenizer.rules.inline.anyPunctuationOutsideCode, (n, r, s) => s ? "+".repeat(n.length) : r ? r + n.slice(r.length, -r.length).replaceAll("`", "+") + r : n), t = this.#s(t, e), t = this.options.hooks?.emStrongMask?.call({ lexer: this }, t) ?? t, t;
  }
  #r(e) {
    let t = "Infinite loop on byte: " + e;
    if (this.options.silent) console.error(t);
    else throw new Error(t);
  }
};
function We(a3, e = false) {
  let t;
  for (let n = 0; n < a3.length; n++) {
    let r = a3[n], s = r;
    if (r.type === "codespan" || r.type === "escape" || e && r.type === "text") {
      let i2 = S(r.text, true);
      i2 !== r.text && (s = { ...r, text: i2 });
    } else if (r.type === "link" && r.autolink) {
      let i2 = S(r.text, true), o = r.tokens, l = o && (o.length === 1 && o[0].type === "text" && o[0].text === r.text ? i2 !== r.text ? [{ ...o[0], text: i2 }] : o : We(o, true));
      (i2 !== r.text || l !== o) && (s = l !== o ? { ...r, text: i2, tokens: l } : { ...r, text: i2 });
    } else if ("tokens" in r && r.tokens) {
      let i2 = We(r.tokens, e);
      i2 !== r.tokens && (s = { ...r, tokens: i2 });
    }
    s !== r ? (t || (t = a3.slice(0, n)), t.push(s)) : t && t.push(r);
  }
  return t || a3;
}
var j = class {
  options;
  parser;
  constructor(e) {
    this.options = e || E;
  }
  space(e) {
    return "";
  }
  code({ text: e, lang: t, escaped: n }) {
    let r = (t || "").trim().match(O.notSpaceStart)?.[0], s = e ? e.replace(O.endingNewline, "") + `
` : "";
    return r ? '<pre><code class="language-' + S(r) + '">' + (n ? s : S(s, true)) + `</code></pre>
` : "<pre><code>" + (n ? s : S(s, true)) + `</code></pre>
`;
  }
  blockquote({ tokens: e }) {
    return `<blockquote>
${this.parser.parse(e)}</blockquote>
`;
  }
  html({ text: e }) {
    return e;
  }
  def(e) {
    return "";
  }
  heading({ tokens: e, depth: t }) {
    return `<h${t}>${this.parser.parseInline(e)}</h${t}>
`;
  }
  hr(e) {
    return `<hr>
`;
  }
  list(e) {
    let t = e.ordered, n = e.start, r = "";
    for (let o = 0; o < e.items.length; o++) {
      let l = e.items[o];
      r += this.listitem(l);
    }
    let s = t ? "ol" : "ul", i2 = t && n !== 1 ? ' start="' + n + '"' : "";
    return "<" + s + i2 + `>
` + r + "</" + s + `>
`;
  }
  listitem(e) {
    return `<li>${this.parser.parse(e.tokens)}</li>
`;
  }
  checkbox({ checked: e }) {
    return "<input " + (e ? 'checked="" ' : "") + 'disabled="" type="checkbox"> ';
  }
  paragraph({ tokens: e }) {
    return `<p>${this.parser.parseInline(e)}</p>
`;
  }
  table(e) {
    let t = "", n = "";
    for (let s = 0; s < e.header.length; s++) n += this.tablecell(e.header[s]);
    t += this.tablerow({ text: n });
    let r = "";
    for (let s = 0; s < e.rows.length; s++) {
      let i2 = e.rows[s];
      n = "";
      for (let o = 0; o < i2.length; o++) n += this.tablecell(i2[o]);
      r += this.tablerow({ text: n });
    }
    return r && (r = `<tbody>${r}</tbody>`), `<table>
<thead>
` + t + `</thead>
` + r + `</table>
`;
  }
  tablerow({ text: e }) {
    return `<tr>
${e}</tr>
`;
  }
  tablecell(e) {
    let t = this.parser.parseInline(e.tokens), n = e.header ? "th" : "td";
    return (e.align ? `<${n} align="${e.align}">` : `<${n}>`) + t + `</${n}>
`;
  }
  strong({ tokens: e }) {
    return `<strong>${this.parser.parseInline(e)}</strong>`;
  }
  em({ tokens: e }) {
    return `<em>${this.parser.parseInline(e)}</em>`;
  }
  codespan({ text: e }) {
    return `<code>${S(e, true)}</code>`;
  }
  br(e) {
    return "<br>";
  }
  del({ tokens: e }) {
    return `<del>${this.parser.parseInline(e)}</del>`;
  }
  link({ href: e, title: t, text: n, tokens: r, autolink: s }) {
    let i2 = s ? S(n, true) : this.parser.parseInline(r), o = He(e);
    if (o === null) return i2;
    e = S(o, s);
    let l = '<a href="' + e + '"';
    return t && (l += ' title="' + S(t) + '"'), l += ">" + i2 + "</a>", l;
  }
  image({ href: e, title: t, text: n, tokens: r }) {
    r && (n = this.parser.parseInline(We(r), this.parser.textRenderer));
    let s = He(e);
    if (s === null) return S(n);
    e = s;
    let i2 = `<img src="${S(e)}" alt="${S(n)}"`;
    return t && (i2 += ` title="${S(t)}"`), i2 += ">", i2;
  }
  text(e) {
    return "tokens" in e && e.tokens ? this.parser.parseInline(e.tokens) : "escaped" in e && e.escaped ? e.text : S(e.text);
  }
};
var F = class {
  parser;
  strong({ text: e, tokens: t }) {
    return t ? this.parser.parseInline(t, this) : e;
  }
  em({ text: e, tokens: t }) {
    return t ? this.parser.parseInline(t, this) : e;
  }
  codespan({ text: e }) {
    return e;
  }
  del({ text: e, tokens: t }) {
    return t ? this.parser.parseInline(t, this) : e;
  }
  html({ text: e }) {
    return e;
  }
  text({ text: e }) {
    return e;
  }
  link({ text: e, tokens: t }) {
    return t ? this.parser.parseInline(t, this) : e;
  }
  image({ text: e, tokens: t }) {
    return t ? this.parser.parseInline(t, this) : e;
  }
  br() {
    return `
`;
  }
  checkbox({ raw: e }) {
    return e;
  }
};
var I = class a2 {
  options;
  renderer;
  textRenderer;
  constructor(e) {
    this.options = e || E, this.options.renderer = this.options.renderer || new j(), this.renderer = this.options.renderer, this.renderer.options = this.options, this.renderer.parser = this, this.textRenderer = new F(), this.textRenderer.parser = this;
  }
  static parse(e, t) {
    return new a2(t).parse(e);
  }
  static parseInline(e, t) {
    return new a2(t).parseInline(e);
  }
  parse(e) {
    this.renderer.parser = this;
    let t = "";
    for (let n = 0; n < e.length; n++) {
      let r = e[n], s = this.options.extensions?.renderers;
      if (s && Object.hasOwn(s, r.type) && s[r.type]) {
        let o = r, l = s[o.type].call({ parser: this }, o);
        if (l !== false || !["space", "hr", "heading", "code", "table", "blockquote", "list", "checkbox", "html", "def", "paragraph", "text"].includes(o.type)) {
          t += l === false ? "" : l ?? "";
          continue;
        }
      }
      let i2 = r;
      switch (i2.type) {
        case "space": {
          t += this.renderer.space(i2);
          break;
        }
        case "hr": {
          t += this.renderer.hr(i2);
          break;
        }
        case "heading": {
          t += this.renderer.heading(i2);
          break;
        }
        case "code": {
          t += this.renderer.code(i2);
          break;
        }
        case "table": {
          t += this.renderer.table(i2);
          break;
        }
        case "blockquote": {
          t += this.renderer.blockquote(i2);
          break;
        }
        case "list": {
          t += this.renderer.list(i2);
          break;
        }
        case "checkbox": {
          t += this.renderer.checkbox(i2);
          break;
        }
        case "html": {
          t += this.renderer.html(i2);
          break;
        }
        case "def": {
          t += this.renderer.def(i2);
          break;
        }
        case "paragraph": {
          t += this.renderer.paragraph(i2);
          break;
        }
        case "text": {
          t += this.renderer.text(i2);
          break;
        }
        default: {
          let o = 'Token with "' + i2.type + '" type was not found.';
          if (this.options.silent) return console.error(o), "";
          throw new Error(o);
        }
      }
    }
    return t;
  }
  parseInline(e, t = this.renderer) {
    t.parser = this;
    let n = "";
    for (let r = 0; r < e.length; r++) {
      let s = e[r], i2 = this.options.extensions?.renderers;
      if (i2 && Object.hasOwn(i2, s.type) && i2[s.type]) {
        let l = i2[s.type].call({ parser: this }, s);
        if (l !== false || !["escape", "html", "link", "image", "checkbox", "strong", "em", "codespan", "br", "del", "text"].includes(s.type)) {
          n += l === false ? "" : l ?? "";
          continue;
        }
      }
      let o = s;
      switch (o.type) {
        case "escape": {
          n += t.text(o);
          break;
        }
        case "html": {
          n += t.html(o);
          break;
        }
        case "link": {
          n += t.link(o);
          break;
        }
        case "image": {
          n += t.image(o);
          break;
        }
        case "checkbox": {
          n += t.checkbox(o);
          break;
        }
        case "strong": {
          n += t.strong(o);
          break;
        }
        case "em": {
          n += t.em(o);
          break;
        }
        case "codespan": {
          n += t.codespan(o);
          break;
        }
        case "br": {
          n += t.br(o);
          break;
        }
        case "del": {
          n += t.del(o);
          break;
        }
        case "text": {
          n += t.text(o);
          break;
        }
        default: {
          let l = 'Token with "' + o.type + '" type was not found.';
          if (this.options.silent) return console.error(l), "";
          throw new Error(l);
        }
      }
    }
    return n;
  }
};
var B = class {
  options;
  block;
  constructor(e) {
    this.options = e || E;
  }
  static passThroughHooks = /* @__PURE__ */ new Set(["preprocess", "postprocess", "processAllTokens", "emStrongMask"]);
  static passThroughHooksRespectAsync = /* @__PURE__ */ new Set(["preprocess", "postprocess", "processAllTokens"]);
  preprocess(e) {
    return e;
  }
  postprocess(e) {
    return e;
  }
  processAllTokens(e) {
    return e;
  }
  emStrongMask(e) {
    return e;
  }
  provideLexer(e = this.block) {
    return e ? _.lex : _.lexInline;
  }
  provideParser(e = this.block) {
    return e ? I.parse : I.parseInline;
  }
};
var In = /* @__PURE__ */ new Set(["options", "parser"]);
var Cn = /* @__PURE__ */ new Set(["options", "rules", "lexer"]);
var $n = /* @__PURE__ */ new Set(["options", "block"]);
function X(a3, e) {
  if (Array.isArray(e)) for (let t = 0; t < e.length; t++) a3.push(e[t]);
  else a3.push(e);
}
var fe = class {
  #e = 0;
  defaults = ne();
  options = this.setOptions;
  parse = this.#t(true);
  parseInline = this.#t(false);
  Parser = I;
  Renderer = j;
  TextRenderer = F;
  Lexer = _;
  Tokenizer = L;
  Hooks = B;
  constructor(...e) {
    this.use(...e);
  }
  walkTokens(e, t) {
    return this.walkTokensWithExtensions(e, t, this.defaults.extensions);
  }
  walkTokensWithExtensions(e, t, n) {
    let r = [];
    for (let s of e) switch (X(r, t.call(this, s)), s.type) {
      case "table": {
        let i2 = s;
        for (let o of i2.header) X(r, this.walkTokensWithExtensions(o.tokens, t, n));
        for (let o of i2.rows) for (let l of o) X(r, this.walkTokensWithExtensions(l.tokens, t, n));
        break;
      }
      case "list": {
        let i2 = s;
        X(r, this.walkTokensWithExtensions(i2.items, t, n));
        break;
      }
      default: {
        let i2 = s, o = n?.childTokens && Object.hasOwn(n.childTokens, i2.type) ? n.childTokens[i2.type] : void 0;
        o ? o.forEach((l) => {
          if (i2[l]) {
            let c = i2[l].flat(1 / 0);
            X(r, this.walkTokensWithExtensions(c, t, n));
          }
        }) : i2.tokens && X(r, this.walkTokensWithExtensions(i2.tokens, t, n));
      }
    }
    return r;
  }
  use(...e) {
    let t = this.defaults.extensions || { renderers: /* @__PURE__ */ Object.create(null), childTokens: /* @__PURE__ */ Object.create(null) };
    return e.forEach((n) => {
      let r = { ...n };
      if (r.async = this.defaults.async || r.async || false, n.extensions && (n.extensions.forEach((s) => {
        if (!s.name) throw new Error("extension name required");
        if ("renderer" in s && s.renderer) {
          let i2 = s.renderer, o = t.renderers[s.name];
          o ? t.renderers[s.name] = function(...l) {
            let c = i2.apply(this, l);
            return c === false && (c = o.apply(this, l)), c;
          } : t.renderers[s.name] = i2;
        }
        if ("tokenizer" in s && s.tokenizer) {
          if (!s.level || s.level !== "block" && s.level !== "inline") throw new Error("extension level must be 'block' or 'inline'");
          let i2 = t[s.level];
          i2 ? i2.unshift(s.tokenizer) : t[s.level] = [s.tokenizer], s.start && (s.level === "block" ? t.startBlock ? t.startBlock.push(s.start) : t.startBlock = [s.start] : s.level === "inline" && (t.startInline ? t.startInline.push(s.start) : t.startInline = [s.start]));
        }
        "childTokens" in s && s.childTokens && (t.childTokens[s.name] = s.childTokens);
      }), r.extensions = t), n.renderer) {
        let s = this.defaults.renderer || new j(this.defaults);
        for (let i2 in n.renderer) {
          if (!(i2 in s) || i2 in Object.prototype) throw new Error(`renderer '${i2}' does not exist`);
          if (In.has(i2)) continue;
          let o = i2, l = n.renderer[o];
          if (l === void 0) continue;
          let c = s[o];
          s[o] = (...p) => {
            let u = l.apply(s, p);
            return u === false && (u = c.apply(s, p)), u === false ? "" : u ?? "";
          };
        }
        r.renderer = s;
      }
      if (n.tokenizer) {
        let s = this.defaults.tokenizer || new L(this.defaults);
        for (let i2 in n.tokenizer) {
          if (!(i2 in s) || i2 in Object.prototype) throw new Error(`tokenizer '${i2}' does not exist`);
          if (Cn.has(i2)) continue;
          let o = i2, l = n.tokenizer[o];
          if (l === void 0) continue;
          let c = s[o];
          s[o] = (...p) => {
            let u = l.apply(s, p);
            return u === false && (u = c.apply(s, p)), u;
          };
        }
        r.tokenizer = s;
      }
      if (n.hooks) {
        let s = this.defaults.hooks || new B();
        for (let i2 in n.hooks) {
          if (!(i2 in s) || i2 in Object.prototype) throw new Error(`hook '${i2}' does not exist`);
          if ($n.has(i2)) continue;
          let o = i2, l = n.hooks[o];
          if (l === void 0) continue;
          let c = s[o];
          if (B.passThroughHooks.has(i2)) {
            let p = B.passThroughHooksRespectAsync.has(i2);
            s[o] = function(u) {
              let x2 = (this && typeof this == "object" ? "options" in this && this.options ? this : "lexer" in this ? this.lexer?.options?.hooks : void 0 : void 0) ?? s;
              if (p && x2.options.async) return (async () => {
                let f = await l.call(x2, u);
                return c.call(x2, f);
              })();
              let b = l.call(x2, u);
              return c.call(x2, b);
            };
          } else s[o] = function(...p) {
            let u = this && typeof this == "object" && this.options ? this : s;
            if (u.options.async) return (async () => {
              let b = await l.apply(u, p);
              return b === false && (b = await c.apply(u, p)), b;
            })();
            let x2 = l.apply(u, p);
            return x2 === false && (x2 = c.apply(u, p)), x2;
          };
        }
        r.hooks = s;
      }
      if (n.walkTokens) {
        let s = this.defaults.walkTokens, i2 = n.walkTokens;
        r.walkTokens = function(o) {
          let l = [];
          return X(l, i2.call(this, o)), s && X(l, s.call(this, o)), l;
        };
      }
      this.defaults = { ...this.defaults, ...r };
    }), this;
  }
  setOptions(e) {
    return this.defaults = { ...this.defaults, ...e }, this;
  }
  lexer(e, t) {
    return _.lex(e, t ?? this.defaults);
  }
  parser(e, t) {
    return I.parse(e, t ?? this.defaults);
  }
  #t(e) {
    return (n, r) => {
      let s = { ...r }, i2 = { ...this.defaults, ...s }, o = this.#n(!!i2.silent, !!i2.async);
      if (this.defaults.async === true && s.async === false) return o(new Error("marked(): The async option was set to true by an extension. Remove async: false from the parse options object to return a Promise."));
      if (typeof n > "u" || n === null) return o(new Error("marked(): input parameter is undefined or null"));
      if (typeof n != "string") return o(new Error("marked(): input parameter is of type " + Object.prototype.toString.call(n) + ", string expected"));
      if (i2.hooks && ((i2.async || this.#e || i2.hooks !== this.defaults.hooks) && Object.getPrototypeOf(i2.hooks) === B.prototype && (i2.hooks = Object.assign(Object.create(B.prototype), i2.hooks)), i2.hooks.options = i2, i2.hooks.block = e), i2.async) return (async () => {
        let c = i2.hooks ? await i2.hooks.preprocess(n) : n, u = await (i2.hooks ? await i2.hooks.provideLexer(e) : e ? _.lex : _.lexInline)(c, i2), x2 = i2.hooks ? await i2.hooks.processAllTokens(u) : u;
        i2.walkTokens && await Promise.all(this.walkTokensWithExtensions(x2, i2.walkTokens, i2.extensions));
        let f = await (i2.hooks ? await i2.hooks.provideParser(e) : e ? I.parse : I.parseInline)(x2, i2);
        return i2.hooks ? await i2.hooks.postprocess(f) : f;
      })().catch(o);
      let l = i2.hooks;
      try {
        l && (this.#e++, n = l.preprocess(n));
        let p = (i2.hooks ? i2.hooks.provideLexer(e) : e ? _.lex : _.lexInline)(n, i2);
        i2.hooks && (p = i2.hooks.processAllTokens(p)), i2.walkTokens && this.walkTokensWithExtensions(p, i2.walkTokens, i2.extensions);
        let x2 = (i2.hooks ? i2.hooks.provideParser(e) : e ? I.parse : I.parseInline)(p, i2);
        return i2.hooks && (x2 = i2.hooks.postprocess(x2)), x2;
      } catch (c) {
        return o(c);
      } finally {
        l && this.#e--;
      }
    };
  }
  #n(e, t) {
    return (n) => {
      let r = n instanceof Error ? n : new Error(String(n)), s = r.message + `
Please report this to https://github.com/markedjs/marked.`;
      if (e) {
        let i2 = "<p>An error occurred:</p><pre>" + S(s, true) + "</pre>";
        return t ? Promise.resolve(i2) : i2;
      }
      try {
        r.message = s;
      } catch {
      }
      if (t) return Promise.reject(r);
      throw r;
    };
  }
};
var ee = new fe();
function P(a3, e) {
  return ee.parse(a3, e);
}
function Ln(a3, e) {
  return ee.parseInline(a3, e);
}
P.options = P.setOptions = function(a3) {
  return ee.setOptions(a3), P.defaults = ee.defaults, Se(P.defaults), P;
};
P.getDefaults = ne;
P.defaults = E;
function An(...a3) {
  return ee.use(...a3), P.defaults = ee.defaults, Se(P.defaults), P;
}
P.use = An;
P.walkTokens = function(a3, e) {
  return ee.walkTokens(a3, e);
};
P.parseInline = Ln;
P.Parser = I;
P.parser = I.parse;
P.Renderer = j;
P.TextRenderer = F;
P.Lexer = _;
P.lexer = _.lex;
P.Tokenizer = L;
P.Hooks = B;
P.parse = P;
var Tr = P.options;
var wr = P.setOptions;
var Pr = P.walkTokens;
var yr = P.parseInline;
var _r = I.parse;
var Ir = _.lex;

// app/markdown.js
P.setOptions({ gfm: true, breaks: false });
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
  let i2 = 2;
  while (used.has(id)) id = `${base}-${i2++}`;
  used.add(id);
  return id;
}
function buildToc(html) {
  const used = /* @__PURE__ */ new Set();
  const toc = [];
  const out = html.replace(/<h([1-4])(\s[^>]*)?>([\s\S]*?)<\/h\1>/g, (all, level, attrs = "", inner) => {
    const plain = inner.replace(/<[^>]+>/g, "").trim();
    const id = slugifyHeading(plain, used);
    toc.push({ id, text: plain, level: Number(level) });
    return `<h${level}${attrs} id="${id}"><a class="anchor" href="#${id}" aria-hidden="true">#</a>${inner}</h${level}>`;
  });
  return { html: out, toc };
}
function renderMarkdown(md) {
  const html = P.parse(String(md || ""));
  const withToc = buildToc(html);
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
async function insertImportedPost(env, post, opts = {}) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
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
    post.cover || "",
    post.markdown,
    post.html,
    JSON.stringify(post.toc),
    post.draft ? 1 : 0,
    post.words,
    post.minutes,
    post.createdAt || now,
    now
  ).run();
  return !(opts.skipExisting && !result.meta.changes);
}
function decodeXml(s) {
  return String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&#x([0-9a-f]+);/gi, (_2, h) => {
    try {
      return String.fromCodePoint(parseInt(h, 16));
    } catch {
      return "";
    }
  }).replace(/&#(\d+);/g, (_2, d) => {
    try {
      return String.fromCodePoint(Number(d));
    } catch {
      return "";
    }
  }).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim();
}
function xmlTag(block, tag) {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
  return m ? decodeXml(m[1]) : "";
}
function htmlToMarkdown(html) {
  let s = String(html || "");
  const pres = [];
  s = s.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_2, c) => {
    pres.push(decodeXml(c.replace(/<[^>]+>/g, "")));
    return `

PRE${pres.length - 1}

`;
  });
  s = s.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "").replace(/\[caption[^\]]*\]([\s\S]*?)\[\/caption\]/gi, "$1").replace(/<\/?(div|section|article|figure|figcaption|span|font)\b[^>]*>/gi, "\n").replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_2, l, c) => `

${"#".repeat(Number(l))} ${c.replace(/<[^>]+>/g, "").trim()}

`).replace(/<img\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>/gi, (_2, src) => `

![](${src})

`).replace(/<a\b[^>]*?\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_2, href, c) => `[${c.replace(/<[^>]+>/g, "").trim() || href}](${href})`).replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, "**$2**").replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, "*$2*").replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, "`$1`").replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_2, c) => `

> ${c.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()}

`).replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_2, c) => `
- ${c.replace(/<[^>]+>/g, "").trim()}`).replace(/<\/?(ul|ol)\b[^>]*>/gi, "\n").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/<[^>]+>/g, "");
  s = decodeXml(s).replace(/\n{3,}/g, "\n\n").trim();
  return s.replace(/\u0001PRE(\d+)\u0001/g, (_2, i2) => "```\n" + pres[Number(i2)] + "\n```");
}
function parseWxr(xml) {
  const items = String(xml || "").match(/<item>[\s\S]*?<\/item>/gi) || [];
  const posts = [];
  for (const item of items) {
    const type = xmlTag(item, "wp:post_type") || "post";
    if (!["post", "page"].includes(type)) continue;
    const status = xmlTag(item, "wp:status") || "publish";
    if (["trash", "auto-draft", "inherit"].includes(status)) continue;
    const title = xmlTag(item, "title") || "\u672A\u547D\u540D\u6587\u7AE0";
    const contentHtml = xmlTag(item, "content:encoded");
    const excerpt = xmlTag(item, "excerpt:encoded");
    const markdown = htmlToMarkdown(contentHtml);
    if (!markdown && !excerpt) continue;
    const tags = [];
    for (const m of item.matchAll(/<category[^>]*domain=["'](category|post_tag)["'][^>]*>([\s\S]*?)<\/category>/gi)) {
      const name = decodeXml(m[2]);
      if (name && !tags.includes(name)) tags.push(name);
    }
    const rawDate = xmlTag(item, "wp:post_date_gmt") || xmlTag(item, "wp:post_date") || xmlTag(item, "pubDate");
    const d = rawDate && !/^0000/.test(rawDate) ? /* @__PURE__ */ new Date(rawDate.replace(" ", "T") + (/Z|[+-]\d\d:?\d\d$/.test(rawDate) ? "" : "Z")) : null;
    posts.push({
      slug: slugify(decodeURIComponent(xmlTag(item, "wp:post_name") || title), "post"),
      title,
      summary: excerpt ? htmlToMarkdown(excerpt).slice(0, 300) : autoSummary(markdown),
      tags,
      markdown,
      draft: status !== "publish",
      createdAt: d && !Number.isNaN(d.getTime()) ? d.toISOString() : ""
    });
  }
  return posts;
}
async function importWxr(env, file, opts = {}) {
  const xml = await file.text();
  if (!/<rss|<channel|<item>/i.test(xml)) throw new Error("\u4E0D\u662F\u6709\u6548\u7684 WordPress \u5BFC\u51FA XML\uFF08WXR\uFF09\u6587\u4EF6");
  const parsed = parseWxr(xml);
  if (!parsed.length) throw new Error("XML \u91CC\u6CA1\u6709\u627E\u5230\u53EF\u5BFC\u5165\u7684\u6587\u7AE0");
  const imported = [], skipped = [];
  for (const p of parsed.slice(0, 500)) {
    const rendered = renderMarkdown(p.markdown);
    const ok = await insertImportedPost(env, { ...p, cover: guessCover(p.markdown), html: rendered.html, toc: rendered.toc, words: rendered.words, minutes: rendered.minutes }, opts);
    (ok ? imported : skipped).push(ok ? { slug: p.slug, title: p.title, tags: p.tags, draft: p.draft } : p.slug);
  }
  return { imported, skipped, images: 0, files: 1, source: "wordpress" };
}
async function importMarkdownFiles(env, files, opts = {}) {
  const imported = [], skipped = [];
  for (const file of files.slice(0, 200)) {
    const text = await file.text();
    const entry = { path: file.name || "post.md", data: new TextEncoder().encode(text) };
    const post = buildPostFromEntry(entry, /* @__PURE__ */ new Set([entry.path]), /* @__PURE__ */ new Map());
    const fm = parseFrontmatter(text).data;
    if (fm.abbrlink || fm.permalink) post.slug = slugify(String(fm.abbrlink || fm.permalink).replace(/^\/|\/$/g, ""), "post");
    const ok = await insertImportedPost(env, post, opts);
    (ok ? imported : skipped).push(ok ? { slug: post.slug, title: post.title, tags: post.tags, draft: post.draft } : post.slug);
  }
  if (!imported.length && !skipped.length) throw new Error("\u6CA1\u6709\u53EF\u5BFC\u5165\u7684 Markdown \u6587\u4EF6");
  return { imported, skipped, images: 0, files: files.length, source: "markdown" };
}

// app/summary.js
var MODEL = "@cf/meta/llama-3.1-8b-instruct";
function extractiveSummary(markdown) {
  const plain = String(markdown || "").replace(/```[\s\S]*?```/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^>]+>/g, " ").replace(/[#>*_`~\-]{1,}/g, " ").replace(/\s+/g, " ").trim();
  return plain.length > 140 ? `${plain.slice(0, 140)}\u2026` : plain;
}
function plainText(markdown, max = 6e3) {
  return String(markdown || "").replace(/```[\s\S]*?```/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^>]+>/g, " ").replace(/[#>*_`~]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
async function reserveBudget(env) {
  const dailyLimit = Math.min(1e3, Math.max(1, Number.parseInt(env.AI_DAILY_LIMIT || "100", 10) || 100));
  const day = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  try {
    const row = await env.DB.prepare(
      "INSERT INTO translation_budget(day,used) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET used=used+1 WHERE used < ? RETURNING used"
    ).bind(day, dailyLimit).first();
    return Boolean(row);
  } catch {
    return false;
  }
}
async function generateSummary(env, { title = "", markdown = "" } = {}) {
  const fallback = extractiveSummary(markdown);
  const text = plainText(markdown);
  if (!env.AI || !env.DB || text.length < 80) return { summary: fallback, source: "fallback" };
  if (!await reserveBudget(env)) return { summary: fallback, source: "fallback" };
  try {
    const response3 = await env.AI.run(MODEL, {
      messages: [
        {
          role: "system",
          content: "\u4F60\u662F\u535A\u5BA2\u7F16\u8F91\u3002\u7528\u4E0E\u539F\u6587\u76F8\u540C\u7684\u8BED\u8A00\uFF0C\u4E3A\u6587\u7AE0\u5199\u4E00\u6BB5 80-140 \u5B57\u7684\u6458\u8981\uFF1A\u6982\u62EC\u6838\u5FC3\u89C2\u70B9\u4E0E\u7ED3\u8BBA\uFF0C\u4E0D\u8981\u7528\u300C\u672C\u6587\u4ECB\u7ECD\u4E86\u300D\u5F00\u5934\uFF0C\u4E0D\u8981\u52A0\u6807\u9898\u3001\u5F15\u53F7\u6216 Markdown\uFF0C\u53EA\u8F93\u51FA\u6458\u8981\u672C\u8EAB\u3002"
        },
        { role: "user", content: `\u6807\u9898\uFF1A${String(title).slice(0, 200)}

\u6B63\u6587\uFF1A${text}` }
      ],
      max_tokens: 256,
      temperature: 0.3
    });
    const out = String(response3?.response || "").replace(/\s+/g, " ").trim().replace(/^["“]|["”]$/g, "");
    if (out.length >= 20 && out.length <= 400) return { summary: out, source: "ai" };
  } catch (err2) {
    console.error("AI summary failed", err2);
  }
  return { summary: fallback, source: "fallback" };
}

// app/translation.js
var MODEL2 = "@cf/meta/m2m100-1.2b";
var PAGE_SIZE = 8;
var enc2 = new TextEncoder();
function normalize(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}
function decode(s) {
  return s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_2, x2) => {
    if (x2[0] === "#") {
      const n = x2[1].toLowerCase() === "x" ? parseInt(x2.slice(2), 16) : parseInt(x2.slice(1), 10);
      try {
        return String.fromCodePoint(n);
      } catch {
        return "";
      }
    }
    return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }[x2.toLowerCase()] || "";
  });
}
function htmlText(html) {
  const safe = String(html || "").replace(/<(pre|code|script|style|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
  return safe.split(/<[^>]*>/g).map((x2) => normalize(decode(x2))).filter(Boolean);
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
    for (const x2 of v) {
      const t = normalize(x2);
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
  return Array.from(bytes, (x2) => x2.toString(16).padStart(2, "0")).join("");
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
  const entries = await Promise.all(texts.map(async (source) => ({ source, keys: source.length > 6e3 ? [] : await Promise.all(splitText(source).map((p) => hash(`v1:${MODEL2}:${direction(source, target)}:${target}:${p}`))) })));
  const keys = [...new Set(entries.flatMap((e) => e.keys))], cache = /* @__PURE__ */ new Map();
  for (let i2 = 0; i2 < keys.length; i2 += 80) {
    const part = keys.slice(i2, i2 + 80);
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
    for (let i2 = 0; i2 < 63; i2++) {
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
      const key = await hash(`v1:${MODEL2}:${srcLang}:${target}:${piece}`);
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
        const response3 = await env.AI.run(MODEL2, { text: piece, source_lang: srcLang, target_lang: target });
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
  for (var i2 = 0; i2 < 31; ++i2) {
    b[i2] = start += 1 << eb[i2 - 1];
  }
  var r = new i32(b[30]);
  for (var i2 = 1; i2 < 30; ++i2) {
    for (var j2 = b[i2]; j2 < b[i2 + 1]; ++j2) {
      r[j2] = j2 - b[i2] << 5 | i2;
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
  var i2 = 0;
  var l = new u16(mb);
  for (; i2 < s; ++i2) {
    if (cd[i2])
      ++l[cd[i2] - 1];
  }
  var le = new u16(mb);
  for (i2 = 1; i2 < mb; ++i2) {
    le[i2] = le[i2 - 1] + l[i2 - 1] << 1;
  }
  var co;
  if (r) {
    co = new u16(1 << mb);
    var rvb = 15 - mb;
    for (i2 = 0; i2 < s; ++i2) {
      if (cd[i2]) {
        var sv = i2 << 4 | cd[i2];
        var r_1 = mb - cd[i2];
        var v = le[cd[i2] - 1]++ << r_1;
        for (var m = v | (1 << r_1) - 1; v <= m; ++v) {
          co[rev[v] >> rvb] = sv;
        }
      }
    }
  } else {
    co = new u16(s);
    for (i2 = 0; i2 < s; ++i2) {
      if (cd[i2]) {
        co[i2] = rev[le[cd[i2] - 1]++] >> 15 - cd[i2];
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
  "invalid extra field",
  "date not in range 1980-2099",
  "filename too long",
  "stream finishing",
  "invalid zip data",
  // determined by unknown compression method
  "comment too long"
];
var err = function(ind, msg, nt2) {
  var e = new Error(msg || ec[ind]);
  e.code = ind;
  if (Error.captureStackTrace)
    Error.captureStackTrace(e, err);
  if (!nt2)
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
  for (var i2 = 0; i2 < d.length; ++i2) {
    if (d[i2])
      t.push({ s: i2, f: d[i2] });
  }
  var s = t.length;
  var t2 = t.slice();
  if (s <= 1) {
    var c = s && t[0].s;
    var v = new u8(c + 1);
    v[c] = 1;
    return { t: v, l: 1 };
  }
  t.sort(function(a3, b) {
    return a3.f - b.f;
  });
  t.push({ s: -1, f: 25001 });
  var l = t[0], r = t[1], i0 = 0, i1 = 1, i22 = 2;
  t[0] = { s: -1, f: l.f + r.f, l, r };
  while (i1 != s - 1) {
    l = t[t[i0].f < t[i22].f ? i0++ : i22++];
    r = t[i0 != i1 && t[i0].f < t[i22].f ? i0++ : i22++];
    t[i1++] = { s: -1, f: l.f + r.f, l, r };
  }
  var maxSym = t2[0].s;
  for (var i2 = 1; i2 < s; ++i2) {
    if (t2[i2].s > maxSym)
      maxSym = t2[i2].s;
  }
  var tr = new u16(maxSym + 1);
  var mbt = ln2(t[i1 - 1], tr, 0);
  if (mbt > mb) {
    var i2 = 0, dt2 = 0;
    var lft = mbt - mb, cst = 1 << lft;
    t2.sort(function(a3, b) {
      return tr[b.s] - tr[a3.s] || a3.f - b.f;
    });
    for (; i2 < s; ++i2) {
      var i2_1 = t2[i2].s;
      if (tr[i2_1] > mb) {
        dt2 += cst - (1 << mbt - tr[i2_1]);
        tr[i2_1] = mb;
      } else
        break;
    }
    dt2 >>= lft;
    while (dt2 > 0) {
      var i2_2 = t2[i2].s;
      if (tr[i2_2] < mb)
        dt2 -= 1 << mb - tr[i2_2]++ - 1;
      else
        ++i2;
    }
    for (; i2 >= 0 && dt2; --i2) {
      var i2_3 = t2[i2].s;
      if (tr[i2_3] == mb) {
        --tr[i2_3];
        ++dt2;
      }
    }
    mbt = mb;
  }
  return { t: new u8(tr), l: mbt };
};
var ln2 = function(n, l, d) {
  return n.s == -1 ? Math.max(ln2(n.l, l, d + 1), ln2(n.r, l, d + 1)) : l[n.s] = d;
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
  for (var i2 = 1; i2 <= s; ++i2) {
    if (c[i2] == cln && i2 != s)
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
      cln = c[i2];
    }
  }
  return { c: cl.subarray(0, cli), n: s };
};
var clen = function(cf, cl) {
  var l = 0;
  for (var i2 = 0; i2 < cl.length; ++i2)
    l += cf[i2] * cl[i2];
  return l;
};
var wfblk = function(out, pos, dat) {
  var s = dat.length;
  var o = shft(pos + 2);
  out[o] = s;
  out[o + 1] = s >> 8;
  out[o + 2] = out[o] ^ 255;
  out[o + 3] = out[o + 1] ^ 255;
  for (var i2 = 0; i2 < s; ++i2)
    out[o + i2 + 4] = dat[i2];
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
  for (var i2 = 0; i2 < lclt.length; ++i2)
    ++lcfreq[lclt[i2] & 31];
  for (var i2 = 0; i2 < lcdt.length; ++i2)
    ++lcfreq[lcdt[i2] & 31];
  var _e2 = hTree(lcfreq, 7), lct = _e2.t, mlcb = _e2.l;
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
    for (var i2 = 0; i2 < nlcc; ++i2)
      wbits(out, p + 3 * i2, lct[clim[i2]]);
    p += 3 * nlcc;
    var lcts = [lclt, lcdt];
    for (var it2 = 0; it2 < 2; ++it2) {
      var clct = lcts[it2];
      for (var i2 = 0; i2 < clct.length; ++i2) {
        var len = clct[i2] & 31;
        wbits(out, p, llm[len]), p += lct[len];
        if (len > 15)
          wbits(out, p, clct[i2] >> 5 & 127), p += clct[i2] >> 12;
      }
    }
  } else {
    lm = flm, ll = flt, dm = fdm, dl = fdt;
  }
  for (var i2 = 0; i2 < li; ++i2) {
    var sym = syms[i2];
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
var et2 = /* @__PURE__ */ new u8(0);
var dflt = function(dat, lvl, plvl, pre, post, st2) {
  var s = st2.z == null ? dat.length : st2.z;
  var o = new u8(pre + s + 5 * (1 + Math.ceil(s / 7e3)) + post);
  var w = o.subarray(pre, o.length - post);
  var lst = st2.l;
  var pos = (st2.r || 0) & 7, wi = st2.w || 0;
  if (lvl) {
    if (pos)
      w[0] = st2.r >> 3;
    var opt = deo[lvl - 1];
    var n = opt >> 13, c = opt & 8191;
    var msk_1 = (1 << plvl) - 1;
    var prev = st2.p || new u16(32768), head = st2.h || new u16(msk_1 + 1);
    var bs1_1 = Math.ceil(plvl / 3), bs2_1 = 2 * bs1_1;
    var hsh = function(i3) {
      return (dat[i3] ^ dat[i3 + 1] << bs1_1 ^ dat[i3 + 2] << bs2_1) & msk_1;
    };
    var syms = new i32(25e3);
    var lf = new u16(288), df = new u16(32);
    var lc_1 = 0, eb = 0, i2 = st2.i || 0, li = 0, bs = wi;
    for (; i2 + 2 < s; ++i2) {
      var hv = hsh(i2);
      var imod = i2 & 32767, pimod = head[hv];
      prev[imod] = pimod;
      head[hv] = imod;
      if (wi <= i2) {
        var rem = s - i2;
        if ((lc_1 > 7e3 || li > 24576) && (rem > 423 || !lst)) {
          pos = wblk(dat, w, 0, syms, lf, df, eb, li, bs, i2 - bs, pos);
          li = lc_1 = eb = 0, bs = i2;
          for (var j2 = 0; j2 < 286; ++j2)
            lf[j2] = 0;
          for (var j2 = 0; j2 < 30; ++j2)
            df[j2] = 0;
        }
        var l = 2, d = 0, ch_1 = c, dif = imod - pimod & 32767;
        if (rem > 2 && hv == hsh(i2 - dif)) {
          var maxn = Math.min(n, rem) - 1;
          var maxd = Math.min(32767, i2);
          var ml = Math.min(258, rem);
          while (dif <= maxd && --ch_1 && imod != pimod) {
            if (dat[i2 + l] == dat[i2 + l - dif]) {
              var nl = 0;
              for (; nl < ml && dat[i2 + nl] == dat[i2 + nl - dif]; ++nl)
                ;
              if (nl > l) {
                l = nl, d = dif;
                if (nl > maxn)
                  break;
                var mmd = Math.min(dif, nl - 2);
                var md = 0;
                for (var j2 = 0; j2 < mmd; ++j2) {
                  var ti = i2 - dif + j2 & 32767;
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
          wi = i2 + l;
          ++lc_1;
        } else {
          syms[li++] = dat[i2];
          ++lf[dat[i2]];
        }
      }
    }
    for (i2 = Math.max(i2, wi); i2 < s; ++i2) {
      syms[li++] = dat[i2];
      ++lf[dat[i2]];
    }
    pos = wblk(dat, w, lst, syms, lf, df, eb, li, bs, i2 - bs, pos);
    if (!lst) {
      st2.r = pos & 7 | w[pos / 8 | 0] << 3;
      pos -= 7;
      st2.h = head, st2.p = prev, st2.i = i2;
    }
  } else {
    var z = Math.max(s, wi + lst);
    for (var i2 = wi; i2 < z; i2 += 65535) {
      var e = i2 + 65535;
      if (e >= s) {
        w[pos / 8 | 0] = lst;
        e = s;
      }
      pos = wfblk(w, pos + 1, dat.subarray(i2, e));
    }
    st2.i = s;
  }
  return slc(o, 0, pre + shft(pos) + post);
};
var crct = /* @__PURE__ */ (function() {
  var t = new Int32Array(256);
  for (var i2 = 0; i2 < 256; ++i2) {
    var c = i2, k = 9;
    while (--k)
      c = (c & 1 && -306674912) ^ c >>> 1;
    t[i2] = c;
  }
  return t;
})();
var crc = function() {
  var c = -1;
  return {
    p: function(d) {
      var cr = c;
      for (var i2 = 0; i2 < d.length; ++i2)
        cr = crct[cr & 255 ^ d[i2]] ^ cr >>> 8;
      c = cr;
    },
    d: function() {
      return ~c;
    }
  };
};
var dopt = function(dat, opt, pre, post, st2) {
  if (!st2) {
    st2 = { l: 1 };
    if (opt.dictionary) {
      var dict = opt.dictionary.subarray(-32768);
      var newDat = new u8(dict.length + dat.length);
      newDat.set(dict);
      newDat.set(dat, dict.length);
      dat = newDat;
      st2.w = dict.length;
    }
  }
  return dflt(dat, opt.level == null ? 6 : opt.level, opt.mem == null ? st2.l ? Math.ceil(Math.max(8, Math.min(13, Math.log(dat.length))) * 1.5) : 20 : 12 + opt.mem, pre, post, st2);
};
var mrg = function(a3, b) {
  var o = {};
  for (var k in a3)
    o[k] = a3[k];
  for (var k in b)
    o[k] = b[k];
  return o;
};
var wbytes = function(d, b, v) {
  for (; v; ++b)
    d[b] = v, v >>>= 8;
};
var wbytes8 = function(d, b, v) {
  for (; v; ++b)
    v -= d[b] = v % 256, v /= 256;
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
  td.decode(et2, { stream: true });
  tds = 1;
} catch (e) {
}
function strToU8(str, latin1) {
  if (latin1) {
    var ar_1 = new u8(str.length);
    for (var i2 = 0; i2 < str.length; ++i2)
      ar_1[i2] = str.charCodeAt(i2);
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
  for (var i2 = 0; i2 < l; ++i2) {
    if (ai + 5 > ar.length) {
      var n = new u8(ai + 8 + (l - i2 << 1));
      n.set(ar);
      ar = n;
    }
    var c = str.charCodeAt(i2);
    if (c < 128 || latin1)
      w(c);
    else if (c < 2048)
      w(192 | c >> 6), w(128 | c & 63);
    else if (c > 55295 && c < 57344)
      c = 65536 + ((c & 1023) << 10) | str.charCodeAt(++i2) & 1023, w(240 | c >> 18), w(128 | c >> 12 & 63), w(128 | c >> 6 & 63), w(128 | c & 63);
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
      le += l + 4;
    }
  }
  if (le > 65535)
    err(9);
  return le;
};
var z64es = function(su, sc, lh) {
  return Math.max(su, sc, lh) > 4294967295 ? lh < 0 ? 20 : 28 : 0;
};
var wzh = function(d, b, f, fn2, u, c, ce2, co) {
  var fl2 = fn2.length, col = co && co.length;
  var ex = f.extra, su = f.size;
  if (ex && ex[1])
    err(9);
  wbytes(d, b, ce2 >= 0 ? 33639248 : 67324752), b += 4;
  if (ce2 >= 0)
    d[b++] = 20, d[b++] = f.os;
  d[b] = 20, b += 2;
  d[b++] = f.flag << 1 | (c < 0 && 8), d[b++] = u && 8;
  d[b++] = f.compression, d[b++] = f.compression >> 8;
  var dt2 = new Date(f.mtime == null ? Date.now() : f.mtime), y = dt2.getFullYear() - 1980;
  if (y < 0 || y > 119)
    err(10);
  wbytes(d, b, y << 25 | dt2.getMonth() + 1 << 21 | dt2.getDate() << 16 | dt2.getHours() << 11 | dt2.getMinutes() << 5 | dt2.getSeconds() >> 1), b += 4;
  if (c >= 0) {
    var z64s = z64es(su, c, ce2);
    if (z64s) {
      var z64e = new u8(z64s - 4);
      ex = mrg(ex || {}, { 1: z64e });
      wbytes8(z64e, 0, su);
      wbytes8(z64e, 8, c);
      if (ce2 >= 0) {
        wbytes8(z64e, 16, ce2);
        ce2 = 4294967295;
      }
      su = c = 4294967295;
    }
    wbytes(d, b, f.crc);
    wbytes(d, b + 4, c);
    wbytes(d, b + 8, su);
  }
  wbytes(d, b + 12, fl2);
  wbytes(d, b + 14, exfl(ex)), b += 16;
  if (ce2 >= 0) {
    wbytes(d, b, col);
    wbytes(d, b + 6, f.attrs);
    wbytes(d, b + 10, ce2), b += 14;
  }
  d.set(fn2, b);
  b += fl2;
  for (var k in ex) {
    var exf = ex[k], l = exf.length;
    wbytes(d, b, +k);
    wbytes(d, b + 2, l);
    d.set(exf, b + 4), b += 4 + l;
  }
  if (col)
    d.set(co, b), b += col;
  return b;
};
var zfl = function(c, e) {
  return c > 65535 || e > 4294967295 ? 98 : 22;
};
var wzf = function(o, b, p, c, d, e) {
  if (c > 65535 || e > 4294967295) {
    wbytes(o, b, 101075792);
    o[b + 4] = 44;
    o[b + 12] = o[b + 14] = 45;
    wbytes8(o, b + 24, c);
    wbytes8(o, b + 32, c);
    wbytes8(o, b + 40, d);
    wbytes8(o, b + 48, e);
    wbytes(o, b + 56, 117853008);
    wbytes8(o, b + 64, b + p);
    o[b + 72] = 1;
    c = 65535, d = e = 4294967295, b += 76;
  }
  wbytes(o, b, 101010256);
  wbytes(o, b + 8, c);
  wbytes(o, b + 10, c);
  wbytes(o, b + 12, d);
  wbytes(o, b + 16, e);
};
function zipSync(data, opts) {
  if (!opts)
    opts = {};
  var r = /* @__PURE__ */ Object.create(null);
  var files = [];
  fltn(data, "", r, opts);
  var o = 0;
  var tot = 0;
  for (var fn2 in r) {
    var _a2 = r[fn2], file = _a2[0], p = _a2[1];
    var compression = p.level == 0 ? 0 : 8;
    var f = strToU8(fn2), s = f.length;
    var com = p.comment, m = com && strToU8(com), ms = m ? m.length : 0;
    var exl = exfl(p.extra);
    if (s > 65535)
      err(11);
    if (ms > 65535)
      err(15);
    var d = compression ? deflateSync(file, p) : file, l = d.length;
    var c = crc();
    c.p(file);
    files.push(mrg(p, {
      size: file.length,
      crc: c.d(),
      c: d,
      f,
      m,
      u: s != fn2.length || m && com.length != ms,
      o,
      compression
    }));
    var linc = 30 + s + exl + z64es(file.length, l, -1) + l;
    tot += linc + 46 + s + exl + z64es(file.length, l, o) + ms;
    o += linc;
  }
  var out = new u8(tot + zfl(files.length, o)), oe2 = o, cdl = tot - o;
  for (var i2 = 0; i2 < files.length; ++i2) {
    var f = files[i2];
    out.set(f.c, wzh(out, f.o, f, f.f, f.u, f.c.length, -1));
    o = wzh(out, o, f, f.f, f.u, f.c.length, f.o, f.m);
  }
  wzf(out, o, 0, files.length, cdl, oe2);
  return out;
}

// app/backup.js
var MAX = 40 * 1024 * 1024;
var uuid = /^[0-9a-f-]{36}$/;
function base64(bytes) {
  let out = "";
  const a3 = new Uint8Array(bytes);
  for (let i2 = 0; i2 < a3.length; i2 += 8192) out += String.fromCharCode(...a3.subarray(i2, i2 + 8192));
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
    for (let i2 = 0; i2 < posts.length; i2++) {
      const p = posts[i2];
      const safe = (x2) => JSON.stringify(String(x2 ?? "").replace(/[\r\n]+/g, " "));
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
      files[`posts/${String(i2 + 1).padStart(5, "0")}-${p.slug.replace(/[^\p{L}\p{N}_.-]/gu, "_")}.md`] = strToU8(meta2 + body);
    }
    files["README.txt"] = strToU8("Markdown files in posts/, uploaded images in media/. External images remain URLs. Includes drafts. ZIP is intended for portability, not lossless restore; use the backup ZIP to restore.");
    if (Object.values(files).reduce((n, x2) => n + x2.length, 0) > MAX) throw Error("\u5BFC\u51FA\u8D85\u8FC7 40 MB\uFF0C\u8BF7\u4F7F\u7528 D1 \u6570\u636E\u5E93\u5907\u4EFD\u3002");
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
  const existing = new Set((await db.prepare("SELECT slug FROM posts").all()).results.map((x2) => x2.slug));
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
    statements.push(db.prepare(`INSERT INTO posts (${fields.join(",")}) VALUES (${fields.map(() => "?").join(",")})`).bind(...fields.map((x2) => p[x2])));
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
function faviconCandidates(html, current, original) {
  const candidates = [];
  const fallback = `${original.origin}/favicon.ico`;
  let base = current;
  const baseTag = String(html).match(/<base\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  if (baseTag) {
    try {
      const u = safeWebsite(new URL(baseTag[1] ?? baseTag[2] ?? baseTag[3], current).href);
      if (u && u.hostname === current.hostname) base = u;
    } catch {
    }
  }
  for (const m of String(html).matchAll(/<link\b[^>]{0,4096}>/gi)) {
    const attrs = {};
    for (const a3 of m[0].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) attrs[a3[1].toLowerCase()] = (a3[2] ?? a3[3] ?? a3[4]).replace(/&amp;/g, "&");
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
  candidates.sort((a3, b) => b.score - a3.score);
  const ordered = [...new Set(candidates.map((x2) => x2.url))].filter((x2) => x2 !== fallback).slice(0, 5);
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
      const hash2 = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("guestbook:" + ip)))).map((x2) => x2.toString(16).padStart(2, "0")).join("");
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
      const tag = url.searchParams.get("tag");
      const q = url.searchParams.get("q");
      const includeDrafts = authed && url.searchParams.get("drafts") === "1";
      const limit = Math.min(Number(url.searchParams.get("limit") || 100), 200);
      let sql = "SELECT slug,title,summary,tags,cover,draft,words,minutes,views,created_at,updated_at FROM posts WHERE 1=1";
      const params = [];
      if (!includeDrafts) sql += " AND draft = 0";
      if (tag) {
        sql += " AND EXISTS (SELECT 1 FROM json_each(posts.tags) WHERE value = ?)";
        params.push(tag);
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
      const list = await env.DB.prepare("SELECT id,name,created_ms FROM themes ORDER BY created_ms DESC").all();
      const active = await getSettings(env.DB, "appearance");
      return json({ themes: list.results || [], active: active?.themeId || "" });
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
      if (!Array.isArray(b.slugs) || !b.slugs.length || b.slugs.length > 100 || b.slugs.some((x2) => typeof x2 !== "string" || x2.length > 200)) return fail("\u8BF7\u9009\u62E9 1 \u81F3 100 \u7BC7\u6587\u7AE0");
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
      const files = (form?.getAll("file") || []).filter((f) => typeof f !== "string");
      if (!files.length) return fail("\u6CA1\u6709\u6536\u5230\u6587\u4EF6\uFF08\u5B57\u6BB5\u540D\u5E94\u4E3A file\uFF09");
      const opts = { skipExisting: form.get("skipExisting") === "1" };
      let result;
      try {
        if (files.length === 1 && /\.zip$/i.test(files[0].name || "")) {
          if (files[0].size > 5 * 1024 * 1024) return fail("\u538B\u7F29\u5305\u592A\u5927\u4E86\uFF08\u4E0A\u9650 5 MB\uFF09", 413);
          result = await importZip(env, files[0], opts);
        } else if (files.length === 1 && /\.xml$/i.test(files[0].name || "")) {
          if (files[0].size > 20 * 1024 * 1024) return fail("XML \u592A\u5927\u4E86\uFF08\u4E0A\u9650 20 MB\uFF09", 413);
          result = await importWxr(env, files[0], opts);
        } else if (files.every((f) => /\.(md|markdown)$/i.test(f.name || ""))) {
          if (files.some((f) => f.size > 2 * 1024 * 1024)) return fail("\u5355\u4E2A Markdown \u6587\u4EF6\u4E0A\u9650 2 MB", 413);
          result = await importMarkdownFiles(env, files, opts);
        } else {
          return fail("\u8BF7\u4E0A\u4F20 .zip \u538B\u7F29\u5305\u3001WordPress \u5BFC\u51FA\u7684 .xml\uFF0C\u6216 .md \u6587\u4EF6\uFF08\u53EF\u591A\u9009\uFF09");
        }
      } catch (err2) {
        return fail(err2.message || "\u5BFC\u5165\u5931\u8D25");
      }
      warm(result.imported.filter((p) => !p.draft).map((p) => p.slug));
      return json({ ...result, translation: env.AI ? "pending" : "unavailable" });
    }
    if (seg[0] === "ai-summary" && method === "POST") {
      let body;
      try {
        body = JSON.parse(await readLimited(request, 262144));
      } catch {
        return fail("\u8BF7\u6C42\u5185\u5BB9\u8FC7\u5927\u6216\u683C\u5F0F\u4E0D\u6B63\u786E");
      }
      const markdown = String(body.markdown ?? body.content ?? "");
      if (!markdown.trim()) return fail("\u6B63\u6587\u4E3A\u7A7A\uFF0C\u65E0\u6CD5\u751F\u6210\u6458\u8981");
      return json(await generateSummary(env, { title: String(body.title || ""), markdown }));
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
      const urls = new Set((existing.results || []).map((x2) => {
        try {
          return new URL(x2.url).href;
        } catch {
          return x2.url;
        }
      }));
      const fresh = normalized.filter((x2) => !urls.has(x2[1]));
      if (fresh.length) await env.DB.batch(fresh.map((x2) => env.DB.prepare("INSERT INTO links (name,url,description,icon,category,sort,created_at) VALUES (?,?,?,?,?,?,?)").bind(x2[0], x2[1], x2[2], "", x2[3], 0, (/* @__PURE__ */ new Date()).toISOString())));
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
  let summary = body.summary || "";
  if (!summary && (body.autoSummary || env.AI_SUMMARY_AUTO === "1")) {
    summary = (await generateSummary(env, { title: body.title, markdown })).summary;
  }
  if (!summary) summary = autoSummary2(markdown);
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
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(original.href)))).map((x2) => x2.toString(16).padStart(2, "0")).join("");
  const cache = globalThis.caches?.default;
  const cacheKey = new Request(`https://icon-cache.invalid/v2/${id}/${digest}`);
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }
  let icons = [`${original.origin}/favicon.ico`];
  try {
    let current = original;
    for (let i2 = 0; i2 < 3; i2++) {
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
      let html = "", size = 0;
      if (!reader) break;
      while (size < 131072) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        html += decoder3.decode(value, { stream: true });
        if (/<\/head\s*>/i.test(html)) break;
      }
      await reader.cancel().catch(() => {
      });
      icons = faviconCandidates(html, current, original);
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
function response2(html, base, status = 200, extra = {}) {
  const headers = new Headers(base.headers);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "no-cache");
  headers.delete("content-length");
  headers.delete("etag");
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  return new Response(html, { status, headers });
}
function addHead(html, { title, desc, canonical, type = "website", schema = "", noindex = false }) {
  html = html.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${esc(title)}</title>`).replace(/<meta\s+name="description"[^>]*>/i, () => `<meta name="description" content="${esc(desc)}" />`);
  const additions = `${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ""}${noindex ? '<meta name="robots" content="noindex,follow">' : ""}${meta("og:type", type)}${meta("og:title", title)}${meta("og:description", desc)}${canonical ? meta("og:url", canonical) : ""}<meta name="twitter:card" content="summary">${schema}`;
  return html.replace("</head>", () => `${additions}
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
  let html = await shell.text();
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
    html = addHead(html, { title, desc: desc2, canonical: row.draft ? "" : canonical2, type: "article", schema: row.draft ? "" : jsonLd(ld), noindex: !!row.draft });
    html = html.replace(/<div class="post-header" id="post-header">[\s\S]*?<\/div>\s*<\/div>/, () => `<div class="post-header" id="post-header"><h1>${esc(row.title)}</h1><div class="post-meta"><time datetime="${esc(row.created_at)}">${esc(String(row.created_at).slice(0, 10))}</time><span>\xB7</span><span>${Number(row.minutes) || 1} \u5206\u949F\u9605\u8BFB</span></div></div>`);
    html = html.replace('<div class="prose" id="post-content"></div>', () => `<div class="prose" id="post-content">${row.content_html || ""}</div>`);
    return response2(html, shell, 200, row.draft ? { "x-robots-tag": "noindex, nofollow", "cache-control": "private, no-store" } : {});
  }
  const paths = { "/": "\u9996\u9875", "/index.html": "\u9996\u9875", "/blog": "\u535A\u5BA2", "/blog.html": "\u535A\u5BA2", "/nav": "\u5BFC\u822A", "/nav.html": "\u5BFC\u822A", "/sponsor": "\u8D5E\u52A9", "/sponsor.html": "\u8D5E\u52A9", "/guestbook": "\u7559\u8A00", "/guestbook.html": "\u7559\u8A00" };
  const display = paths[u.pathname];
  if (!display) return shell;
  const path = { "/index.html": "/", "/blog.html": "/blog", "/nav.html": "/nav", "/sponsor.html": "/sponsor", "/guestbook.html": "/guestbook" }[u.pathname] || u.pathname;
  const canonical = origin + path;
  const desc = (path === "/" ? site.bio || site.tagline : path === "/blog" ? site.tagline : path === "/nav" ? "\u7F51\u7AD9\u5BFC\u822A\u4E0E\u9879\u76EE\u4F5C\u54C1" : path === "/guestbook" ? "\u6B22\u8FCE\u7559\u4E0B\u60F3\u6CD5\uFF0C\u7559\u8A00\u7ECF\u5BA1\u6838\u540E\u516C\u5F00\u3002" : "\u652F\u6301\u8FD9\u4E2A\u4E2A\u4EBA\u7F51\u7AD9") || "\u4E2A\u4EBA\u535A\u5BA2\u4E0E\u6280\u672F\u7B14\u8BB0";
  const filtered = path === "/blog" && (u.searchParams.has("q") || u.searchParams.has("tag"));
  html = addHead(html, { title: `${display} \xB7 ${site.title || "\u6211\u7684\u535A\u5BA2"}`, desc: String(desc).replace(/\s+/g, " ").slice(0, 200), canonical, noindex: filtered });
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
    if (path === "/blog") html = html.replace('<div class="post-grid" id="post-list"></div>', () => `<div class="post-grid" id="post-list" data-snapshot="${signature}">${links}</div>`);
    else html = html.replace(/<div class="post-grid" id="recent-posts">[\s\S]*?\n        <\/div>/, () => `<div class="post-grid" id="recent-posts" data-snapshot="${signature}">${links}</div>`);
  }
  return response2(html, shell);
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
