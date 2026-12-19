import test from 'node:test';
import assert from 'node:assert/strict';
import { translatePublicPage, warmPublishedPost } from '../app/translation.js';
function fakeEnv() {
  const cache=new Map(); let calls=0, used=0;
  const db={prepare(sql){let args=[];return {bind(...a){args=a;return this},async first(){
    if(sql.includes('SELECT value FROM settings'))return {value:JSON.stringify({title:'中文标题',name:'姓名',tagline:'',bio:''})};
    if(sql.includes('FROM posts WHERE slug='))return args[0]==='public' ? {title:'文章标题',summary:'文章摘要',content_html:'<p>这是公开内容。</p><pre><code>SECRET_CODE</code></pre>'}:null;
    if(sql.includes('SELECT translated FROM translation_cache'))return cache.has(args[0])?{translated:cache.get(args[0])}:null;
    if(sql.includes('INSERT INTO translation_budget')){if(used>=100)return null;return {used:++used};}
    throw Error('unexpected query '+sql);
  },async all(){if(sql.includes('SELECT key,translated FROM translation_cache'))return {results:args.filter(k=>cache.has(k)).map(k=>({key:k,translated:cache.get(k)}))};return {results:[]}},async run(){if(sql.includes('INSERT OR IGNORE INTO translation_cache')){cache.set(args[0],args[1]);return {}}throw Error('unexpected mutation '+sql);}}}};
  return {env:{DB:db,AI:{async run(model,options){calls++;assert.equal(model,'@cf/meta/m2m100-1.2b');assert.ok(!options.text.includes('SECRET_CODE'));return {translated_text:'EN: '+options.text}}}},calls:()=>calls,setUsed(n){used=n}};
}
test('translation only uses published text, skips code and reuses cache',async()=>{
  const f=fakeEnv(), p=new URLSearchParams({scope:'post',slug:'public',lang:'en'});
  let result=await translatePublicPage(f.env,p);assert.ok(result.translations.some(x=>x.source==='这是公开内容。'));assert.ok(!result.translations.some(x=>x.source.includes('SECRET_CODE')));let first=f.calls();
  result=await translatePublicPage(f.env,p);assert.equal(f.calls(),first);assert.ok(result.translations.length>0);
});
test('translation refuses unconfigured AI and stops at daily budget',async()=>{
  const f=fakeEnv(),p=new URLSearchParams({scope:'home',lang:'en'});assert.equal((await translatePublicPage({DB:f.env.DB},p)).limited,true);
  f.setUsed(100);const result=await translatePublicPage(f.env,p);assert.equal(result.limited,true);assert.equal(f.calls(),0);
});

test('existing cache remains usable without an AI binding',async()=>{const f=fakeEnv(),p=new URLSearchParams({scope:'post',slug:'public',lang:'en'});const first=await translatePublicPage(f.env,p);const cached=await translatePublicPage({DB:f.env.DB},p);assert.deepEqual(cached.translations,first.translations);});


test('navigation translation includes descriptions and categories but not website names',async()=>{
  const inputs=[];
  const db={prepare(sql){let args=[];return {bind(...v){args=v;return this},async first(){
    if(sql.includes('FROM settings'))return {value:JSON.stringify({title:'',name:'',tagline:'',bio:''})};
    if(sql.includes('SELECT translated'))return null;
    if(sql.includes('INSERT INTO translation_budget'))return {used:1};throw Error(sql);
  },async all(){if(sql.includes('FROM links')){assert.ok(!sql.includes('SELECT name,'));return {results:[{name:'中文网站',description:'实用工具',category:'工具集合'}]}}return {results:[]}},async run(){return {}}}}};
  const env={DB:db,AI:{async run(model,{text}){inputs.push(text);return {translated_text:'translated '+text}}}};
  const result=await translatePublicPage(env,new URLSearchParams({scope:'nav',lang:'en'}));
  assert.ok(inputs.includes('实用工具'));assert.ok(inputs.includes('工具集合'));assert.ok(!inputs.includes('中文网站'));assert.equal(result.translations.length,2);
});

test('publish warmup stores translations and cache-only reads never invoke AI',async()=>{
 const f=fakeEnv();await warmPublishedPost(f.env,'public');const count=f.calls();assert.ok(count>0);
 const params=new URLSearchParams({scope:'post',slug:'public',lang:'en',cached:'1'});
 const data=await translatePublicPage(f.env,params);assert.equal(f.calls(),count);assert.equal(data.missing,0);
 assert.ok(data.translations.some(x=>x.source==='这是公开内容。'));
 const offline=await translatePublicPage({DB:f.env.DB},params);assert.deepEqual(data,offline);
});
test('cache-only returns missing rather than spending AI budget',async()=>{
 const f=fakeEnv();const data=await translatePublicPage(f.env,new URLSearchParams({scope:'post',slug:'public',lang:'en',cached:'1'}));
 assert.ok(data.missing>0);assert.equal(f.calls(),0);
});

test('sponsor-provided text is never sent to AI, but site identity remains available',async()=>{
 const inputs=[];
 const db={prepare(sql){let args=[];return {bind(...a){args=a;return this},async first(){
   if(sql.includes('FROM settings')) {assert.equal(args[0],'site');return {value:JSON.stringify({title:'网站标题',name:'',tagline:'',bio:''})};}
   if(sql.includes('SELECT translated'))return null;
   if(sql.includes('INSERT INTO translation_budget'))return {used:1};throw Error(sql);
 },async all(){return {results:[]}},async run(){return {}}}}};
 const env={DB:db,AI:{async run(_,o){inputs.push(o.text);return {translated_text:'translated'}}}};
 const data=await translatePublicPage(env,new URLSearchParams({scope:'sponsor',lang:'en'}));
 assert.deepEqual(inputs,['网站标题']);assert.equal(data.translations.length,1);
});

test('home translation matches the theme post limit and caps it at nine',async()=>{
 const queries=[];const db={prepare(sql){let args=[];return {bind(...v){args=v;return this},async first(){if(sql.includes('FROM settings'))return {value:'{}'};throw Error(sql)},async all(){if(sql.includes('FROM posts'))queries.push(sql);return {results:[]}}}}};
 for(const limit of ['9','999','bad'])await translatePublicPage({DB:db},new URLSearchParams({scope:'home',lang:'en',limit,cached:'1'}));
 assert.match(queries[0],/LIMIT 9/);assert.match(queries[1],/LIMIT 9/);assert.match(queries[2],/LIMIT 3/);
});
