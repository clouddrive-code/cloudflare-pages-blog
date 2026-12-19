// 动态 RSS：/rss.xml
import { ensureSchema, getSettings } from '../app/db.js';
import { siteOrigin } from '../app/seo.js';

export async function onRequestGet({ request, env }) {
  await ensureSchema(env.DB);
  const site = await getSettings(env.DB, 'site');
  const origin = siteOrigin(request, site);
  const { results } = await env.DB.prepare(
    'SELECT slug,title,summary,created_at,content_html FROM posts WHERE draft = 0 ORDER BY created_at DESC LIMIT 30'
  ).all();

  const items = (results || [])
    .map(
      (p) => `    <item>
      <title>${esc(p.title)}</title>
      <link>${origin}/post?slug=${encodeURIComponent(p.slug)}</link>
      <guid isPermaLink="true">${origin}/post?slug=${encodeURIComponent(p.slug)}</guid>
      <description>${esc(p.summary)}</description>
      <pubDate>${new Date(p.created_at).toUTCString()}</pubDate>
    </item>`
    )
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${esc(site.title)}</title>
    <link>${origin}/</link>
    <description>${esc(site.tagline || site.title)}</description>
    <language>zh-CN</language>
${items}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=1800' },
  });
}

const esc = (s) =>
  String(s ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);
