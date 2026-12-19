import {getSettings} from './db.js';
export const MAX_IMAGE = 500 * 1024;
export function imageType(bytes) {
  const a=new Uint8Array(bytes), match=(sig,off=0)=>sig.every((x,i)=>a[i+off]===x);
  if(match([0x89,0x50,0x4e,0x47,13,10,26,10]))return 'image/png';
  if(match([0xff,0xd8,0xff]))return 'image/jpeg';
  if(match([0x47,0x49,0x46,0x38]))return 'image/gif';
  if(match([0x52,0x49,0x46,0x46])&&match([0x57,0x45,0x42,0x50],8))return 'image/webp';
  throw new Error('仅支持 PNG、JPEG、GIF、WebP 图片');
}
const EXT={'image/png':'png','image/jpeg':'jpg','image/gif':'gif','image/webp':'webp'};
function ghConfig(env){
 const repo=env.GITHUB_MEDIA_REPO||'',branch=env.GITHUB_MEDIA_BRANCH||'main';
 if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)||!/^[A-Za-z0-9_.\/-]{1,120}$/.test(branch)||branch.includes('..')||!env.GITHUB_MEDIA_TOKEN)throw new Error('GitHub 图片存储未配置，请检查仓库、分支和 Secret');
 return {repo,branch};
}
export function storageAvailable(env,provider){if(provider==='d1')return true;if(provider==='r2')return !!env.MEDIA_BUCKET;if(provider==='github'){try{ghConfig(env);return true}catch{return false}}return false;}
function githubUrl(repo,path,branch){return `https://api.github.com/repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`}
function ghHeaders(env,accept='application/vnd.github+json'){return {'Authorization':`Bearer ${env.GITHUB_MEDIA_TOKEN}`,'Accept':accept,'User-Agent':'chat-blog-media','X-GitHub-Api-Version':'2022-11-28'}}
function toBase64(a){let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s)}
export async function storeImage(env,bytes){
 const a=new Uint8Array(bytes);if(!a.length||a.length>MAX_IMAGE)throw new Error('单张图片不能超过 500 KB');
 const type=imageType(a),id=crypto.randomUUID(),key=`blog-media/${id}.${EXT[type]}`;
 const provider=(await getSettings(env.DB,'storage'))?.provider||'d1';
 if(!storageAvailable(env,provider))throw new Error('所选图片存储未配置，请检查绑定及密钥');
 if(provider==='d1'){await env.DB.prepare('INSERT INTO media (id,type,data) VALUES (?,?,?)').bind(id,type,Array.from(a)).run();return `/media/${id}`;}
 let repo='',branch='';
 if(provider==='r2')await env.MEDIA_BUCKET.put(key,a,{httpMetadata:{contentType:type}});
 else if(provider==='github'){
  ({repo,branch}=ghConfig(env));
  const r=await fetch(githubUrl(repo,key,branch),{method:'PUT',redirect:'error',headers:{...ghHeaders(env),'Content-Type':'application/json'},body:JSON.stringify({message:`Add blog image ${id}`,content:toBase64(a),branch}),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw new Error(`GitHub 图片上传失败 (${r.status})，请检查权限、分支和限额`);
 }else throw new Error('未知存储方式');
 try{await env.DB.prepare('INSERT INTO media_locations(id,provider,type,repo,branch,path) VALUES(?,?,?,?,?,?)').bind(id,provider,type,repo,branch,key).run();}
 catch(e){if(provider==='r2')await env.MEDIA_BUCKET.delete(key).catch(()=>{});throw e;}
 return `/media/${id}`;
}
export async function readImage(env,id){
 const d=await env.DB.prepare('SELECT type,data FROM media WHERE id=?').bind(id).first();if(d)return {type:d.type,data:new Uint8Array(d.data)};
 const row=await env.DB.prepare('SELECT * FROM media_locations WHERE id=?').bind(id).first();if(!row)return null;
 let bytes;
 if(row.provider==='r2'){
  if(!env.MEDIA_BUCKET)throw new Error('R2 未绑定');const object=await env.MEDIA_BUCKET.get(row.path);if(!object)throw new Error('R2 图片不存在');if(object.size>MAX_IMAGE)throw new Error('图片过大');bytes=new Uint8Array(await object.arrayBuffer());
 }else if(row.provider==='github'){
  if(!env.GITHUB_MEDIA_TOKEN)throw new Error('GitHub token 未配置');
  if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(row.repo)||!/^blog-media\/[0-9a-f-]{36}\.(png|jpg|gif|webp)$/.test(row.path))throw new Error('图片记录无效');
  const r=await fetch(githubUrl(row.repo,row.path,row.branch),{headers:ghHeaders(env,'application/vnd.github.raw+json'),signal:AbortSignal.timeout(10000),redirect:'error'});
  if(!r.ok)throw new Error('GitHub 图片不可用');if(Number(r.headers.get('content-length')||0)>MAX_IMAGE)throw new Error('图片过大');
  const reader=r.body.getReader(),chunks=[];let n=0;while(true){const x=await reader.read();if(x.done)break;n+=x.value.length;if(n>MAX_IMAGE){await reader.cancel();throw new Error('图片过大')}chunks.push(x.value)}bytes=new Uint8Array(n);let pos=0;for(const c of chunks){bytes.set(c,pos);pos+=c.length;}
 }else throw new Error('未知图片存储');
 if(imageType(bytes)!==row.type)throw new Error('图片格式不匹配');return {type:row.type,data:bytes};
}
