import { ensureSchema } from '../../app/db.js';
import { readImage } from '../../app/media.js';
export async function onRequest({request,env}) {
 if (!['GET','HEAD'].includes(request.method)) return new Response('Method not allowed',{status:405});
 const id=new URL(request.url).pathname.slice('/media/'.length);
 if(!/^[0-9a-f-]{36}$/.test(id))return new Response('Not found',{status:404});
 await ensureSchema(env.DB);
 try{const row=await readImage(env,id);if(!row)return new Response('Not found',{status:404});return new Response(request.method==='HEAD'?null:row.data,{headers:{'content-type':row.type,'cache-control':'public, max-age=31536000, immutable','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; sandbox"}})}catch(e){console.error('media read failed',e.message);return new Response('Image temporarily unavailable',{status:503,headers:{'cache-control':'no-store'}})}
}
