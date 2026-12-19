import test from 'node:test';
import assert from 'node:assert/strict';
import {faviconCandidates,safeWebsite} from '../app/favicon.js';
test('declared icons are ordered with safe root fallback, malformed entries do not abort',()=>{
 const base=new URL('https://example.com/path/page');
 const html=`<base href="/assets/"><link rel="icon" href="http://[bad"><link rel="apple-touch-icon" href="touch.png" sizes="180x180"><link rel="shortcut icon" href="icon-32.png" sizes="32x32"><link rel="icon" href="data:image/svg+xml,x"><link rel="icon" href="icon.svg" type="image/svg+xml" sizes="any">`;
 const urls=faviconCandidates(html,base,base);
 assert.equal(urls[0],'https://example.com/assets/icon.svg');assert.ok(urls.includes('https://example.com/assets/icon-32.png'));assert.ok(urls.includes('https://example.com/assets/touch.png'));assert.equal(urls.at(-1),'https://example.com/favicon.ico');assert.ok(!urls.some(x=>x.startsWith('data:')));
});
test('favicon URL protections reject local and HTTP destinations',()=>{
 assert.equal(safeWebsite('https://127.0.0.1/private'),null);assert.equal(safeWebsite('http://example.com'),null);assert.equal(safeWebsite('https://example.internal'),null);assert.ok(safeWebsite('https://example.com'));
});
test('root fallback is retained even when many icons are declared',()=>{
 const url=new URL('https://example.com/');
 const html=Array.from({length:10},(_,i)=>`<link rel="icon" href="/i${i}.png" sizes="${32+i}x${32+i}">`).join('');
 const icons=faviconCandidates(html,url,url);assert.equal(icons.length,6);assert.equal(icons.at(-1),'https://example.com/favicon.ico');
});
