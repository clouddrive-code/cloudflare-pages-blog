import { ensureSchema, getSettings } from '../app/db.js';
import { siteOrigin } from '../app/seo.js';
// 动态 robots.txt（带上当前域名的 sitemap 地址）
export async function onRequestGet({ request, env }) {
  await ensureSchema(env.DB);
  const origin = siteOrigin(request, await getSettings(env.DB, 'site'));
  const body = `User-agent: *
Disallow: /admin/
Disallow: /api/
Allow: /

Sitemap: ${origin}/sitemap.xml
`;
  return new Response(body, {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' },
  });
}
