// D1 数据层：自动建表 + 常用查询
let schemaReady = null;

const SCHEMA = [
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
  )`,
];

export const DEFAULT_SETTINGS = {
  site: {
    title: '我的博客',
    name: '你的名字',
    tagline: '写点代码，记点生活',
    avatar: '',
    bio: '这里可以写一段自我介绍：我是谁、在做什么、喜欢什么。支持多段文字，用换行分隔。',
    location: '',
    email: '',
    socials: [
    ],
    footer: '© {year} {name}. 保留所有权利。',
  },
  sponsor: {
    intro: '如果你觉得这里的内容对你有帮助，欢迎支持这个小站。',
    methods: [],
    thanks: '',
  },
};

export async function ensureSchema(db) {
  if (schemaReady) return schemaReady;
  schemaReady = (async () => {
    await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      await db
        .prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)')
        .bind(key, JSON.stringify(value))
        .run();
    }
  })().catch((err) => {
    schemaReady = null;
    throw err;
  });
  return schemaReady;
}

export async function getSettings(db, key) {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
  if (!row) return DEFAULT_SETTINGS[key] ?? null;
  try {
    return { ...(DEFAULT_SETTINGS[key] || {}), ...JSON.parse(row.value) };
  } catch {
    return DEFAULT_SETTINGS[key] ?? null;
  }
}

export async function putSettings(db, key, value) {
  await db
    .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .bind(key, JSON.stringify(value ?? {}))
    .run();
  return getSettings(db, key);
}

export function rowToPost(row, { withContent = false } = {}) {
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
    updatedAt: row.updated_at,
  };
  if (withContent) {
    post.markdown = row.content_md;
    post.html = row.content_html;
    post.toc = safeJson(row.toc, []);
  }
  return post;
}

export function safeJson(str, fallback) {
  try {
    const v = JSON.parse(str);
    return v ?? fallback;
  } catch {
    return fallback;
  }
}
