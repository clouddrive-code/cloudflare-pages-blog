// Parse only declared favicon links; do not fetch untrusted icon URLs server-side.
export function safeWebsite(value) {
  try {
    const u=new URL(value),host=u.hostname.toLowerCase();
    if(u.protocol!=='https:'||u.username||u.password||u.port||!host.includes('.')||host.endsWith('.local')||host.endsWith('.internal')||host.endsWith('.localhost')||/^[\d.]+$/.test(host)||host.includes(':'))return null;
    return u;
  } catch {return null;}
}
export function faviconCandidates(html,current,original) {
  const candidates=[];const fallback=`${original.origin}/favicon.ico`;
  let base=current;
  const baseTag=String(html).match(/<base\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  if(baseTag){try{const u=safeWebsite(new URL(baseTag[1]??baseTag[2]??baseTag[3],current).href);if(u&&u.hostname===current.hostname)base=u}catch{}}
  for(const m of String(html).matchAll(/<link\b[^>]{0,4096}>/gi)){
    const attrs={};for(const a of m[0].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))attrs[a[1].toLowerCase()]=(a[2]??a[3]??a[4]).replace(/&amp;/g,'&');
    const rel=(attrs.rel||'').toLowerCase().split(/\s+/),normal=rel.includes('icon'),apple=rel.includes('apple-touch-icon')||rel.includes('apple-touch-icon-precomposed');if((!normal&&!apple)||!attrs.href)continue;
    try{const url=safeWebsite(new URL(attrs.href,base).href);if(!url)continue;const size=Math.max(0,...Array.from((attrs.sizes||'').matchAll(/(\d+)x\d+/g),v=>Number(v[1])));const score=(normal?1000:0)+(attrs.type==='image/svg+xml'||/\.svg(?:[?#]|$)/i.test(url.href)?160:0)+(size>=32?100:0)+Math.min(size,256);candidates.push({url:url.href,score});}catch{}
  }
  candidates.sort((a,b)=>b.score-a.score);
  const ordered=[...new Set(candidates.map(x=>x.url))].filter(x=>x!==fallback).slice(0,5);
  return [...ordered,fallback];
}
