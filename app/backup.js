import { zipSync, strToU8 } from 'fflate';
import { unzip } from './zip.js';
import { imageType, readImage } from './media.js';
const MAX=40*1024*1024;
const uuid=/^[0-9a-f-]{36}$/;
function base64(bytes){let out='';const a=new Uint8Array(bytes);for(let i=0;i<a.length;i+=8192)out+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(out)}
function unbase64(s){const v=atob(s);return Uint8Array.from(v,c=>c.charCodeAt(0))}
function response(bytes,name){return new Response(bytes,{headers:{'content-type':'application/zip','content-disposition':`attachment; filename="${name}"`,'cache-control':'no-store','x-content-type-options':'nosniff'}})}
async function rows(db,table){return (await db.prepare(`SELECT * FROM ${table}`).all()).results||[]}
export async function exportData(env,format){
  const db=env.DB;
  const posts=await rows(db,'posts'), media=await rows(db,'media');
  const locations=await rows(db,'media_locations');
  let total=media.reduce((n,m)=>n+m.data.length,0);
  for(const location of locations){const image=await readImage(env,location.id);if(!image)throw Error('外部图片缺失，无法生成完整备份');total+=image.data.length;if(total>MAX)throw Error('图片数据超过备份上限，请备份 D1 及外部存储');media.push({id:location.id,type:image.type,data:image.data});}

  const files={};
  if(format==='backup'){
    const translations=await rows(db,'translation_cache');
    if(posts.length+media.length+translations.length>4000)throw Error('备份项目超过 4000 条，请使用 D1 数据库备份。');
    const data={format:'chat-blog-backup',version:1,createdAt:new Date().toISOString(),posts,media:media.map(m=>({id:m.id,type:m.type,data:base64(m.data)})),translations};
    const encoded=strToU8(JSON.stringify(data));if(encoded.length>MAX)throw Error('备份超过 40 MB，请使用 D1 数据库备份。');
    files['backup.json']=encoded;
  } else if(format==='markdown'){
    const mediaPaths=new Map();
    for(const m of media){const ext=({'image/png':'png','image/jpeg':'jpg','image/gif':'gif','image/webp':'webp'})[m.type]||'bin';const path=`media/${m.id}.${ext}`;mediaPaths.set(m.id,path);files[path]=new Uint8Array(m.data);}
    for(let i=0;i<posts.length;i++){
      const p=posts[i];const safe=(x)=>JSON.stringify(String(x??'').replace(/[\r\n]+/g,' '));
      let body=p.content_md.replace(/\/media\/([0-9a-f-]{36})/g,(all,id)=>mediaPaths.has(id)?'../'+mediaPaths.get(id):all);
      let meta=`---\ntitle: ${safe(p.title)}\nslug: ${safe(p.slug)}\ndate: ${safe(p.created_at)}\ndraft: ${p.draft?'true':'false'}\nsummary: ${safe(p.summary)}\ntags: ${p.tags}\ncover: ${safe((p.cover||'').replace(/\/media\/([0-9a-f-]{36})/g,(all,id)=>mediaPaths.has(id)?'../'+mediaPaths.get(id):all))}\n---\n\n`;
      files[`posts/${String(i+1).padStart(5,'0')}-${p.slug.replace(/[^\p{L}\p{N}_.-]/gu,'_')}.md`]=strToU8(meta+body);
    }
    files['README.txt']=strToU8('Markdown files in posts/, uploaded images in media/. External images remain URLs. Includes drafts. ZIP is intended for portability, not lossless restore; use the backup ZIP to restore.');
    if(Object.values(files).reduce((n,x)=>n+x.length,0)>MAX)throw Error('导出超过 40 MB，请使用 D1 数据库备份。');
  }else throw Error('未知导出格式');
  return response(zipSync(files,{level:0}),`chat-blog-${format}.zip`);
}
export async function restoreData(env,file){
 const db=env.DB;
 if(file.size>MAX+1024*1024)throw Error('备份文件超过上限');
 const entries=await unzip(await file.arrayBuffer(),{maxFiles:1,maxFile:MAX,maxTotal:MAX});
 if(entries.length!==1||entries[0].path!=='backup.json')throw Error('不是本博客的备份 ZIP');
 const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(entries[0].data));
 if(data.format!=='chat-blog-backup'||data.version!==1||!Array.isArray(data.posts)||!Array.isArray(data.media)||!Array.isArray(data.translations))throw Error('备份格式无效');
 if(data.posts.length+data.media.length+data.translations.length>4000)throw Error('备份项目过多，请使用 D1 数据库备份恢复');
 const fields=['slug','title','summary','tags','cover','content_md','content_html','toc','draft','words','minutes','views','created_at','updated_at'];
 const statements=[];const seen=new Set();
 for(const m of data.media){
   if(!m||!uuid.test(m.id)||seen.has(m.id)||typeof m.data!=='string'||m.data.length>700000)throw Error('备份图片无效');seen.add(m.id);
   const bytes=unbase64(m.data);if(bytes.length>512000||imageType(bytes)!==m.type)throw Error('备份图片格式无效');
   const old=await readImage(env,m.id);
   if(old&&(old.type!==m.type||base64(old.data)!==m.data))throw Error('图片 ID 冲突，未写入任何数据');
   if(!old)statements.push(db.prepare('INSERT INTO media(id,type,data) VALUES(?,?,?)').bind(m.id,m.type,Array.from(bytes)));
 }
 const existing=new Set((await db.prepare('SELECT slug FROM posts').all()).results.map(x=>x.slug));let inserted=0,skipped=0;seen.clear();
 for(const p of data.posts){
   if(!p||typeof p.slug!=='string'||!p.slug||p.slug.length>200||seen.has(p.slug)||fields.some(k=>p[k]===undefined||p[k]===null)||['slug','title','summary','tags','cover','content_md','content_html','toc','created_at','updated_at'].some(k=>typeof p[k]!=='string')||['draft','words','minutes','views'].some(k=>!Number.isSafeInteger(p[k])))throw Error('备份文章数据无效');
   try{if(!Array.isArray(JSON.parse(p.tags))||!Array.isArray(JSON.parse(p.toc)))throw Error()}catch{throw Error('备份文章元数据无效')}
   seen.add(p.slug);if(existing.has(p.slug)){skipped++;continue;}inserted++;statements.push(db.prepare(`INSERT INTO posts (${fields.join(',')}) VALUES (${fields.map(()=>'?').join(',')})`).bind(...fields.map(x=>p[x])));
 }
 for(const t of data.translations){if(!t||!/^[a-f0-9]{64}$/.test(t.key)||typeof t.translated!=='string'||t.translated.length>1400||!Number.isSafeInteger(t.created_ms))throw Error('译文缓存无效');statements.push(db.prepare('INSERT OR IGNORE INTO translation_cache(key,translated,created_ms) VALUES(?,?,?)').bind(t.key,t.translated,t.created_ms));}
 if(statements.length)await db.batch(statements);
 return {inserted,skipped,images:data.media.length,translations:data.translations.length};
}
