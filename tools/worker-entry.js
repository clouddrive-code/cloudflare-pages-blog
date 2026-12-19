import { handleApi } from '../app/index.js';
import { renderSeoPage } from '../app/seo.js';
import { onRequest as media } from '../functions/media/[[path]].js';
import { onRequestGet as rss } from '../functions/rss.xml.js';
import { onRequestGet as sitemap } from '../functions/sitemap.xml.js';
import { onRequestGet as robots } from '../functions/robots.txt.js';
export default { async fetch(request, env, ctx) {
  const path = new URL(request.url).pathname;
  const context = {request, env, waitUntil: ctx.waitUntil.bind(ctx)};
  try {
    if (path.startsWith('/api/')) return await handleApi(context);
    if (path.startsWith('/media/')) return await media(context);
    if (path === '/rss.xml') return await rss(context);
    if (path === '/sitemap.xml') return await sitemap(context);
    if (path === '/robots.txt') return await robots(context);
    if (['GET','HEAD'].includes(request.method) && ['/', '/index.html','/blog','/blog.html','/post','/post.html','/nav','/nav.html','/sponsor','/sponsor.html','/guestbook','/guestbook.html'].includes(path)) return await renderSeoPage(request,env);
    return env.ASSETS.fetch(request);
  } catch(e) { console.error(e); return new Response('服务暂时不可用，请检查 D1 绑定和数据库状态。', {status:500}); }
}};
