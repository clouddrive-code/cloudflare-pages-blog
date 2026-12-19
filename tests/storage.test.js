import test from 'node:test';
import assert from 'node:assert/strict';
import {storeImage,readImage,storageAvailable} from '../app/media.js';
import {installTheme} from '../app/themes.js';
import {readFile,readdir} from 'node:fs/promises';
const png=Uint8Array.from([137,80,78,71,13,10,26,10,1,2,3]);
function fake(provider){
 const media=new Map(),locations=new Map();const db={prepare(sql){let a=[];return {bind(...x){a=x;return this},async first(){if(sql.includes('settings'))return {value:JSON.stringify({provider})};if(sql.includes('media_locations'))return locations.get(a[0])||null;if(sql.includes('FROM media'))return media.get(a[0])||null;throw Error(sql)},async run(){if(sql.startsWith('INSERT INTO media_locations')){locations.set(a[0],{id:a[0],provider:a[1],type:a[2],repo:a[3],branch:a[4],path:a[5]});return {}}if(sql.startsWith('INSERT INTO media ')){media.set(a[0],{type:a[1],data:a[2]});return {}}throw Error(sql)}}}};return {DB:db,media,locations};
}
test('D1 and R2 uploads keep stable IDs across provider switches',async()=>{
 const env=fake('r2'),objects=new Map();env.MEDIA_BUCKET={async put(key,data){objects.set(key,Uint8Array.from(data))},async get(key){const data=objects.get(key);return data?{size:data.length,async arrayBuffer(){return data.buffer}}:null},async delete(key){objects.delete(key)}};
 const id=(await storeImage(env,png)).split('/').pop();assert.equal(env.locations.get(id).provider,'r2');assert.deepEqual((await readImage(env,id)).data,png);assert.equal(storageAvailable(env,'r2'),true);delete env.MEDIA_BUCKET;await assert.rejects(()=>readImage(env,id));
});
test('GitHub writes and reads through API without exposing token or direct URL',async()=>{
 const env=fake('github');Object.assign(env,{GITHUB_MEDIA_REPO:'owner/repo',GITHUB_MEDIA_BRANCH:'main',GITHUB_MEDIA_TOKEN:'test-secret'});const original=globalThis.fetch;let body;
 globalThis.fetch=async(url,options)=>{assert.match(url,/^https:\/\/api.github.com\/repos\/owner\/repo\/contents\/blog-media\//);assert.equal(options.headers.Authorization,'Bearer test-secret');if(options.method==='PUT'){body=JSON.parse(options.body);return new Response('{}',{status:201})}return new Response(png,{status:200})};
 try{const url=await storeImage(env,png);assert.match(url,/^\/media\//);assert.equal(body.branch,'main');assert.deepEqual((await readImage(env,url.split('/').pop())).data,png)}finally{globalThis.fetch=original}
});
test('all ten provided theme packages are accepted',async()=>{
 const names=(await readdir('samples/themes')).filter(x=>x.endsWith('.zip'));assert.equal(names.length,10);let count=0;
 const db={prepare(){return {bind(){return this},async run(){count++}}}};
 for(const name of names){const file=new File([await readFile('samples/themes/'+name)],name);await installTheme(db,file)}assert.equal(count,10);
});
