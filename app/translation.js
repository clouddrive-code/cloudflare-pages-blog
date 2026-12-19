// Translation is restricted to already-public database content, never caller-supplied text.
import { getSettings } from './db.js';
const MODEL = '@cf/meta/m2m100-1.2b';
const PAGE_SIZE = 8;
const enc = new TextEncoder();
function normalize(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
function decode(s) {
  return s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_, x) => {
    if (x[0] === '#') { const n=x[1].toLowerCase()==='x'?parseInt(x.slice(2),16):parseInt(x.slice(1),10);try{return String.fromCodePoint(n)}catch{return ''} }
    return ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '})[x.toLowerCase()] || '';
  });
}
function htmlText(html) {
  // Markdown code and embedded markup stay untouched; never send scripts, styles, or URLs to the model.
  const safe=String(html || '').replace(/<(pre|code|script|style|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ');
  return safe.split(/<[^>]*>/g).map(x=>normalize(decode(x))).filter(Boolean);
}
function direction(text,target) {
  const cjk=(text.match(/[\u3400-\u9fff]/g)||[]).length;
  const latin=(text.match(/[A-Za-z]/g)||[]).length;
  if (cjk>0 && cjk>=latin/8) return target==='en'?'zh':null;
  if (latin>=4 && !cjk) return target==='zh'?'en':null;
  return null;
}
async function publicTexts(env,scope,slug,homeLimit=3) {
  const db=env.DB; const all=[];
  const add=(...v)=>{for(const x of v){const t=normalize(x);if(t)all.push(t)}};
  const site=await getSettings(db,'site'); add(site.title,site.name,site.tagline,site.bio, ...String(site.bio||'').split(/\n+/),site.location);
  if(scope==='post') {
    if(!slug || slug.length>200) return all;
    const p=await db.prepare('SELECT title,summary,content_html,tags FROM posts WHERE slug=? AND draft=0').bind(slug).first();
    if(p){add(p.title,p.summary);try{const tags=JSON.parse(p.tags||'[]');if(Array.isArray(tags))add(...tags)}catch{} for(const t of htmlText(p.content_html))add(t)}
  } else if(scope==='home' || scope==='blog') {
    const r=await db.prepare(`SELECT title,summary,tags FROM posts WHERE draft=0 ORDER BY created_at DESC LIMIT ${scope==='home'?homeLimit:200}`).all();
    for(const p of r.results||[]) { add(p.title,p.summary);try{const tags=JSON.parse(p.tags||'[]');if(Array.isArray(tags))add(...tags)}catch{} }
  } else if(scope==='nav') {
    const r=await db.prepare('SELECT description,category FROM links ORDER BY sort,id LIMIT 200').all();
    for(const l of r.results||[])add(l.description,l.category);
  } else if(scope==='sponsor') {
    // Sponsor-provided descriptions, chain names and addresses remain original.
  } else if(scope==='guestbook') {
    // Guest submissions are not sent to the AI service; preserve visitor privacy.
  }
  return [...new Set(all)].slice(0,500);
}
async function hash(text) {
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(text)));
  return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
}
function splitText(source) {
  const pieces=[];let remaining=source;
  while(remaining.length>350){let cut=350;const front=remaining.slice(0,350);const boundary=Math.max(front.lastIndexOf('。'),front.lastIndexOf('！'),front.lastIndexOf('？'),front.lastIndexOf('. '),front.lastIndexOf(' '));if(boundary>150)cut=boundary+1;pieces.push(remaining.slice(0,cut).trim());remaining=remaining.slice(cut).trim();}
  if(remaining)pieces.push(remaining);return pieces;
}
// One batched read of persistent translations, with no model invocation.
async function cachedPage(env,texts,target) {
  const entries=await Promise.all(texts.map(async source=>({source,keys:source.length>6000?[]:await Promise.all(splitText(source).map(p=>hash(`v1:${MODEL}:${direction(source,target)}:${target}:${p}`)))})));
  const keys=[...new Set(entries.flatMap(e=>e.keys))], cache=new Map();
  for(let i=0;i<keys.length;i+=80){const part=keys.slice(i,i+80);const rows=await env.DB.prepare(`SELECT key,translated FROM translation_cache WHERE key IN (${part.map(()=>'?').join(',')})`).bind(...part).all();for(const r of rows.results||[])cache.set(r.key,r.translated);}
  const translations=[];let missing=0;
  for(const e of entries){if(e.keys.length && e.keys.every(k=>cache.has(k)))translations.push({source:e.source,text:e.keys.map(k=>cache.get(k)).join(target==='en'?' ':'')});else missing++;}
  return {translations,next:null,missing};
}
export async function warmPublishedPost(env,slug) {
  if(!env.AI)return;
  for(const lang of ['en','zh']){let offset=0;for(let i=0;i<63;i++){
    const params=new URLSearchParams({scope:'post',slug,lang,offset:String(offset)});
    const result=await translatePublicPage(env,params);
    if(result.limited||result.next===null)break;offset=result.next;
  }}
}
export async function translatePublicPage(env, params) {
  const target=params.get('lang');const scope=params.get('scope');const slug=params.get('slug');
  if(!['en','zh'].includes(target) || !['home','blog','post','nav','sponsor','guestbook'].includes(scope)) return {translations:[], error:'invalid'};
  const offset=Number(params.get('offset')||0);
  if(!Number.isInteger(offset)||offset<0||offset>500) return {translations:[], error:'invalid'};
  const requested=Number(params.get('limit')||3);const homeLimit=Number.isInteger(requested)?Math.max(3,Math.min(9,requested)):3;
  const texts=(await publicTexts(env,scope,slug,homeLimit)).filter(t=>direction(t,target));
  if(params.get('cached')==='1')return cachedPage(env,texts,target);
  const results=[]; let limited=false;
  const dailyLimit=Math.min(1000,Math.max(1,Number.parseInt(env.AI_DAILY_LIMIT || '100',10)||100));
  for(const source of texts.slice(offset,offset+PAGE_SIZE)) {
    // Bound each inference. Split long prose on punctuation/space when possible; code was removed earlier.
    if(source.length>6000){limited=true;continue;}
    const pieces=splitText(source);
    const translated=[];const srcLang=direction(source,target);
    for(const piece of pieces){
      const key=await hash(`v1:${MODEL}:${srcLang}:${target}:${piece}`);
      const hit=await env.DB.prepare('SELECT translated FROM translation_cache WHERE key=?').bind(key).first();
      if(hit){translated.push(hit.translated);continue;}
      if(!env.AI){limited=true;break;}
      const day=new Date().toISOString().slice(0,10);
      const reservation=await env.DB.prepare('INSERT INTO translation_budget(day,used) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET used=used+1 WHERE used < ? RETURNING used').bind(day,dailyLimit).first();
      if(!reservation){limited=true;break;}
      try {
        const response=await env.AI.run(MODEL,{text:piece,source_lang:srcLang,target_lang:target});
        const text=typeof response?.translated_text==='string'?response.translated_text.trim():'';
        if(!text || text.length>1400){limited=true;break;}
        await env.DB.prepare('INSERT OR IGNORE INTO translation_cache(key,translated,created_ms) VALUES(?,?,?)').bind(key,text,Date.now()).run();
        translated.push(text);
      } catch {limited=true;break;}
    }
    if(translated.length===pieces.length)results.push({source,text:translated.join(target==='en'?' ':'')});
  }
  const next=offset+PAGE_SIZE<texts.length?offset+PAGE_SIZE:null;
  return {translations:results,next,limited};
}
