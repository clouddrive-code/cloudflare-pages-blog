import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWxr, htmlToMarkdown } from '../app/importer.js';
import { generateSummary, extractiveSummary } from '../app/summary.js';

const WXR = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"
 xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/" xmlns:wp="http://wordpress.org/export/1.2/">
<channel><title>Old Blog</title>
<item>
  <title><![CDATA[Hello &amp; World]]></title>
  <pubDate>Mon, 01 Jan 2024 08:00:00 +0000</pubDate>
  <content:encoded><![CDATA[<h2>Intro</h2><p>First <strong>post</strong> with <a href="https://example.com">a link</a>.</p><p><img src="https://example.com/a.png" /></p>]]></content:encoded>
  <excerpt:encoded><![CDATA[Short excerpt]]></excerpt:encoded>
  <wp:post_name>hello-world</wp:post_name>
  <wp:post_date_gmt>2024-01-01 08:00:00</wp:post_date_gmt>
  <wp:status>publish</wp:status>
  <wp:post_type>post</wp:post_type>
  <category domain="category" nicename="tech"><![CDATA[Tech]]></category>
  <category domain="post_tag" nicename="cf"><![CDATA[Cloudflare]]></category>
</item>
<item>
  <title>Draft One</title>
  <content:encoded><![CDATA[<p>secret draft body text here</p>]]></content:encoded>
  <excerpt:encoded><![CDATA[]]></excerpt:encoded>
  <wp:post_name>draft-one</wp:post_name>
  <wp:post_date_gmt>2024-02-01 08:00:00</wp:post_date_gmt>
  <wp:status>draft</wp:status>
  <wp:post_type>post</wp:post_type>
</item>
<item>
  <title>Attachment</title>
  <wp:status>inherit</wp:status>
  <wp:post_type>attachment</wp:post_type>
</item>
</channel></rss>`;

test('parseWxr extracts posts, tags, dates, draft state; skips attachments', () => {
  const posts = parseWxr(WXR);
  assert.equal(posts.length, 2);
  const [a, b] = posts;
  assert.equal(a.slug, 'hello-world');
  assert.equal(a.title, 'Hello & World');
  assert.deepEqual(a.tags, ['Tech', 'Cloudflare']);
  assert.equal(a.summary, 'Short excerpt');
  assert.equal(a.draft, false);
  assert.equal(a.createdAt, '2024-01-01T08:00:00.000Z');
  assert.match(a.markdown, /## Intro/);
  assert.match(a.markdown, /\*\*post\*\*/);
  assert.match(a.markdown, /\[a link\]\(https:\/\/example\.com\)/);
  assert.match(a.markdown, /!\[\]\(https:\/\/example\.com\/a\.png\)/);
  assert.equal(b.draft, true);
});

test('htmlToMarkdown handles lists, quotes, code', () => {
  const md = htmlToMarkdown('<ul><li>one</li><li>two</li></ul><blockquote><p>wise</p></blockquote><pre>code &lt;x&gt;</pre>');
  assert.match(md, /- one/);
  assert.match(md, /> wise/);
  assert.match(md, /```\ncode <x>\n```/);
});

test('generateSummary falls back without AI binding', async () => {
  const md = '# Title\n\n' + '这是一段足够长的正文内容，用来测试摘要回退逻辑是否正常工作。'.repeat(6);
  const r = await generateSummary({}, { title: 'T', markdown: md });
  assert.equal(r.source, 'fallback');
  assert.ok(r.summary.length > 0 && r.summary.length <= 141);
});

test('generateSummary uses Workers AI when bound', async () => {
  const env = {
    AI: { run: async () => ({ response: '这是 AI 生成的摘要，概括了文章的核心观点与结论，长度适中且通顺自然。' }) },
    DB: { prepare: () => ({ bind: () => ({ first: async () => ({ used: 1 }) }) }) },
  };
  const md = '正文内容。'.repeat(60);
  const r = await generateSummary(env, { title: 'T', markdown: md });
  assert.equal(r.source, 'ai');
  assert.match(r.summary, /AI 生成的摘要/);
});

test('extractiveSummary strips markdown', () => {
  assert.equal(extractiveSummary('# Hi\n\n**bold** [link](https://x.com)'), 'Hi bold link');
});
