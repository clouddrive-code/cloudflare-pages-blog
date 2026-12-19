-- 数据库结构。一般不需要手动执行：
-- 第一次访问 /api/* 时，Worker 会自动建表并写入默认设置。
-- 也可以手动执行：npx wrangler d1 execute blog --remote --file=./schema.sql

CREATE TABLE IF NOT EXISTS posts (
  slug         TEXT PRIMARY KEY,
  title        TEXT NOT NULL,
  summary      TEXT NOT NULL DEFAULT '',
  tags         TEXT NOT NULL DEFAULT '[]',   -- JSON 数组
  cover        TEXT NOT NULL DEFAULT '',
  content_md   TEXT NOT NULL,                -- 原始 markdown
  content_html TEXT NOT NULL,                -- 渲染后的 HTML
  toc          TEXT NOT NULL DEFAULT '[]',   -- JSON 数组：[{id,text,level}]
  draft        INTEGER NOT NULL DEFAULT 0,
  words        INTEGER NOT NULL DEFAULT 0,
  minutes      INTEGER NOT NULL DEFAULT 1,
  views        INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_posts_created ON posts (created_at DESC);

CREATE TABLE IF NOT EXISTS links (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  url         TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon        TEXT NOT NULL DEFAULT '',      -- 留空则自动抓取网站 favicon
  category    TEXT NOT NULL DEFAULT '',
  sort        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,                    -- 'site' | 'sponsor'
  value TEXT NOT NULL                        -- JSON
);

CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT PRIMARY KEY, attempts INTEGER NOT NULL, until_ms INTEGER NOT NULL);

-- 留言审核与限流（运行时会自动创建）
CREATE TABLE IF NOT EXISTS guest_messages (id TEXT PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL, created_ms INTEGER NOT NULL, ip_hash TEXT NOT NULL, approved INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS guest_visible ON guest_messages(approved, created_ms DESC);
CREATE TABLE IF NOT EXISTS guest_rate (id TEXT PRIMARY KEY, ip_hash TEXT NOT NULL, created_ms INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS guest_rate_time ON guest_rate(created_ms);
CREATE INDEX IF NOT EXISTS guest_rate_ip ON guest_rate(ip_hash,created_ms);
CREATE TRIGGER IF NOT EXISTS guest_limit BEFORE INSERT ON guest_messages BEGIN
  SELECT CASE WHEN (SELECT count(*) FROM guest_rate WHERE created_ms > NEW.created_ms - 1000) >= 2 THEN RAISE(ABORT, 'guest_busy') END;
  SELECT CASE WHEN (SELECT count(*) FROM guest_rate WHERE ip_hash=NEW.ip_hash AND created_ms > NEW.created_ms - 60000) >= 1 THEN RAISE(ABORT, 'guest_busy') END;
  SELECT CASE WHEN (SELECT count(*) FROM guest_rate WHERE created_ms > NEW.created_ms - 86400000) >= 200 THEN RAISE(ABORT, 'guest_busy') END;
  SELECT CASE WHEN (SELECT count(*) FROM guest_messages WHERE approved=0) >= 100 THEN RAISE(ABORT, 'guest_busy') END;
END;
CREATE TRIGGER IF NOT EXISTS guest_record AFTER INSERT ON guest_messages BEGIN
  INSERT INTO guest_rate(id,ip_hash,created_ms) VALUES (NEW.id,NEW.ip_hash,NEW.created_ms);
  UPDATE guest_messages SET ip_hash='' WHERE id=NEW.id;
  DELETE FROM guest_rate WHERE created_ms < NEW.created_ms - 86400000;
END;

-- Published-content machine translation cache and global daily AI call budget.
CREATE TABLE IF NOT EXISTS translation_cache (key TEXT PRIMARY KEY, translated TEXT NOT NULL, created_ms INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS translation_budget (day TEXT PRIMARY KEY, used INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS themes (id TEXT PRIMARY KEY, name TEXT NOT NULL, css TEXT NOT NULL, created_ms INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS media_locations (id TEXT PRIMARY KEY, provider TEXT NOT NULL, type TEXT NOT NULL, repo TEXT NOT NULL DEFAULT '', branch TEXT NOT NULL DEFAULT '', path TEXT NOT NULL);
