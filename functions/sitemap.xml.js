// 动态 sitemap：/sitemap.xml
import { ensureSchema, getSettings } from '../app/db.js';
import { siteOrigin } from '../app/seo.js';

export async function onRequestGet({ request, env }) {
  await ensureSchema(env.DB);
  const origin = siteOrigin(request, await getSettings(env.DB, 'site'));
  const { results } = await env.DB.prepare('SELECT slug, updated_at FROM posts WHERE draft = 0 ORDER BY created_at DESC').all();

  const urls = [
    { loc: `${origin}/`, lastmod: null },
    { loc: `${origin}/blog`, lastmod: null },
    { loc: `${origin}/nav`, lastmod: null },
    { loc: `${origin}/sponsor`, lastmod: null },
    { loc: `${origin}/guestbook`, lastmod: null },
    ...(results || []).map((r) => ({ loc: `${origin}/post?slug=${encodeURIComponent(r.slug)}`, lastmod: r.updated_at })),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map((u) => `  <url><loc>${escapeXml(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod.slice(0, 10)}</lastmod>` : ''}</url>`)
  .join('\n')}
</urlset>`;

  return new Response(xml, {
    headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' },
  });
}

const escapeXml = (s) =>
  String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);
