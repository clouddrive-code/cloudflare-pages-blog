import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseFrontmatter, renderMarkdown } from '../app/markdown.js';
import { buildPostFromEntry } from '../app/importer.js';
import { siteOrigin } from '../app/seo.js';
import { handleApi } from '../app/index.js';

test('Markdown frontmatter, tags and table of contents survive import', () => {
  const text = '---\ntitle: Sample post\nslug: sample-post\ntags: [Python, Linux]\n---\n\n## First heading\n\nHello world.\n';
  const parsed = parseFrontmatter(text);
  assert.equal(parsed.data.title, 'Sample post');
  const post = buildPostFromEntry({path:'sample.md', data:new TextEncoder().encode(text)}, new Set(['sample.md']), new Map());
  assert.equal(post.slug, 'sample-post');
  assert.deepEqual(post.tags, ['Python', 'Linux']);
  assert.equal(post.toc.length, 1);
  assert.match(renderMarkdown('**hello**').html, /<strong>hello<\/strong>/);
});

test('canonical origin respects configured HTTPS domain and rejects paths', () => {
  const req = new Request('https://pages.example/blog');
  assert.equal(siteOrigin(req, {canonicalOrigin:'https://blog.example'}), 'https://blog.example');
  assert.equal(siteOrigin(req, {canonicalOrigin:'https://blog.example/path'}), 'https://pages.example');
});

test('API rejects cross-origin mutations and missing database', async () => {
  let r = await handleApi({request:new Request('https://blog.example/api/posts', {method:'POST',headers:{origin:'https://evil.example'}}),env:{}});
  assert.equal(r.status,403);
  r = await handleApi({request:new Request('https://blog.example/api/me'),env:{}});
  assert.equal(r.status,500);
});

test('all deployable pages and the worker entry are present', async () => {
  for (const page of ['index','blog','post','nav','sponsor','guestbook']) {
    const html = await readFile(`public/${page}.html`, 'utf8');
    assert.match(html, /<html lang="zh-CN">/);
    assert.match(html, /\/assets\/app\.js/);
  }
  const entry = await readFile('tools/worker-entry.js', 'utf8');
  assert.match(entry, /handleApi/);
});


test('background blur control and QR data rendering are wired for public pages',async()=>{
 const admin=await readFile('public/admin/index.html','utf8');
 const app=await readFile('public/assets/app.js','utf8');
 const css=await readFile('public/assets/visual-adaptation.css','utf8');
 const qr=await readFile('public/assets/sponsor.js','utf8');
 assert.match(admin,/id="background-blur"/);assert.match(app,/--background-blur/);assert.match(css,/filter:blur\(var\(--background-blur/);
 assert.match(qr,/getModuleCount/);assert.match(qr,/isDark\(y,x\)/);assert.match(qr,/quiet=4/);
});

test('article cards retain mobile and desktop reading insets after theme CSS',async()=>{
 const css=await readFile('public/assets/visual-adaptation.css','utf8');
 assert.match(css,/\.post-card \.body,\.post-card\.no-cover \.body\s*\{padding-inline:22px/);
 assert.match(css,/@media \(max-width:720px\)/);
 assert.match(css,/padding-inline:18px/);
 assert.match(css,/\.post-card,\.post-card\.no-cover\s*\{display:flex;flex-direction:column/);
 for(const page of ['index','blog']){
  const html=await readFile(`public/${page}.html`,'utf8');
  assert.ok(html.indexOf('/assets/visual-adaptation.css')>html.indexOf('/api/theme.css'));
 }
});

test('public navigation feedback is loaded on all public pages, not admin',async()=>{
 for(const page of ['index','blog','post','nav','sponsor','guestbook','404']){
  const html=await readFile(`public/${page}.html`,'utf8');
  assert.match(html,/assets\/navigation\.js/);assert.match(html,/assets\/visual-adaptation\.css/);
 }
 const admin=await readFile('public/admin/index.html','utf8');assert.doesNotMatch(admin,/assets\/navigation\.js/);
 const script=await readFile('public/assets/navigation.js','utf8');
 assert.match(script,/e\.metaKey/);assert.match(script,/e\.ctrlKey/);assert.match(script,/setTimeout\(\(\)=>resolve\(null\),800\)/);
 assert.match(script,/sessionStorage/);assert.match(script,/location\.assign/);
});
