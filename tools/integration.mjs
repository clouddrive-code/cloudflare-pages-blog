// Isolated end-to-end smoke test against Wrangler's local D1 and R2 emulators.
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:net';
import assert from 'node:assert/strict';
import {unzipSync} from 'fflate';
const project=process.cwd(),temp=await mkdtemp(join(tmpdir(),'blog-integration-'));
const serverPort=await new Promise((res,rej)=>{const s=createServer();s.on('error',rej);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>res(p));});});
await writeFile(join(temp,'.dev.vars'),'ADMIN_PASSWORD=local-integration-password\nSESSION_SECRET=local-integration-secret-at-least-32-characters\n');
const server=spawn(process.execPath,[resolve('node_modules/wrangler/bin/wrangler.js'),'pages','dev',resolve('public'),'--port',String(serverPort),'--ip','127.0.0.1','--compatibility-date','2025-04-01','--d1','DB','--r2','MEDIA_BUCKET','--persist-to',join(temp,'state')],{cwd:temp,detached:true,env:{...process.env,NO_COLOR:'1',WRANGLER_SEND_METRICS:'false'}});
let logs='';server.stdout.on('data',x=>logs+=x);server.stderr.on('data',x=>logs+=x);
const origin=`http://127.0.0.1:${serverPort}`;
let cookie='';
async function request(path,opts={}){const headers=new Headers(opts.headers||{});if(cookie)headers.set('cookie',cookie);if(opts.method&&opts.method!=='GET')headers.set('origin',origin);return fetch(origin+path,{...opts,headers});}
try{
 let ready=false;
 for(let i=0;i<100;i++){if(server.exitCode!==null)throw Error('Wrangler exited: '+logs.slice(-4000));try{await request('/api/me');ready=true;break}catch{await new Promise(r=>setTimeout(r,300))}}
 if(!ready)throw Error('Wrangler did not start: '+logs.slice(-4000));
 assert.equal((await request('/api/export?format=backup')).status,401);
 let r=await request('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:'local-integration-password'})});assert.equal(r.status,200);cookie=r.headers.get('set-cookie').split(';')[0];
 r=await request('/api/posts',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({slug:'integration-post',title:'Test post',markdown:'## Heading\nHello',tags:['test'],draft:true})});assert.equal(r.status,200);
 r=await request('/api/storage',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({provider:'r2'})});assert.equal(r.status,200);
 const png=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64'));
 let form=new FormData();form.append('file',new Blob([png],{type:'image/png'}),'image.png');r=await request('/api/media',{method:'POST',body:form});assert.equal(r.status,200);const image=(await r.json()).files[0].url;
 assert.deepEqual(new Uint8Array(await (await request(image)).arrayBuffer()),png);
 r=await request('/api/export?format=backup');assert.equal(r.status,200);const backup=new Uint8Array(await r.arrayBuffer());const data=JSON.parse(new TextDecoder().decode(unzipSync(backup)['backup.json']));assert.equal(data.posts[0].slug,'integration-post');assert.equal(data.posts[0].draft,1);assert.equal(data.media.length,1);
 form=new FormData();form.append('file',new Blob([backup],{type:'application/zip'}),'backup.zip');r=await request('/api/restore',{method:'POST',body:form});assert.equal(r.status,200);assert.equal((await r.json()).skipped,1);
 form=new FormData();form.append('file',new Blob([await readFile(join(project,'samples/themes/06-terminal.zip'))]),'theme.zip');r=await request('/api/themes',{method:'POST',body:form});assert.equal(r.status,200);const theme=await r.json();
 r=await request('/api/themes/activate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:theme.id})});assert.equal(r.status,200);assert.match(await (await request('/api/theme.css')).text(),/Terminal/);
 r=await request('/api/posts/integration-post');assert.equal((await r.json()).post.title,'Test post');
 r=await fetch(origin+'/api/storage',{method:'PUT',headers:{origin:'https://invalid.example','content-type':'application/json'},body:'{}'});assert.equal(r.status,403);
 console.log('Local integration passed: auth, R2, backup, restore, themes and CSRF.');
}finally{
 try{process.kill(-server.pid,'SIGTERM')}catch{};
 await new Promise(resolve=>{if(server.exitCode!==null)return resolve();server.once('exit',resolve);setTimeout(resolve,3000).unref();});
 await rm(temp,{recursive:true,force:true});
}
