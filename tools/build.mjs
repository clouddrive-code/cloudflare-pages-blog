import { build } from 'esbuild';
import { zipSync } from 'fflate';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';

// Fixed timestamp keeps generated ZIP packages reproducible across builds.
const ZIP_MTIME = new Date('1980-01-01T00:00:00Z');

function zipEntries(entries) {
  const files = {};
  for (const [name, data] of Object.entries(entries)) {
    files[name] = [data, { level: 9, mtime: ZIP_MTIME }];
  }
  return zipSync(files);
}

async function writeZip(path, entries) {
  await writeFile(path, zipEntries(entries));
}

// Theme ZIPs are generated artifacts: the editable source of truth is each
// samples/themes/<id>/ folder (theme.json + theme.css), so the repository
// stores no duplicate binary packages.
async function buildThemePackages() {
  const themesDir = 'samples/themes';
  const ids = (await readdir(themesDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  await mkdir('public/assets/themes', { recursive: true });
  for (const id of ids) {
    const entries = {
      'theme.json': await readFile(`${themesDir}/${id}/theme.json`),
      'theme.css': await readFile(`${themesDir}/${id}/theme.css`),
    };
    await writeZip(`${themesDir}/${id}.zip`, entries);
    await writeZip(`public/assets/themes/${id}.zip`, entries);
  }
  await writeZip('samples/theme-sample.zip', {
    'theme.json': await readFile('samples/theme-sample/theme.json'),
    'theme.css': await readFile('samples/theme-sample/theme.css'),
  });
  return ids.length;
}

// Minimal deterministic PNG (64x64 gradient) for the import demo package,
// generated at build time so no binary sample image is stored in the repo.
function demoPng() {
  const size = 64;
  const raw = Buffer.alloc(size * (1 + size * 3));
  for (let y = 0; y < size; y++) {
    const row = y * (1 + size * 3);
    raw[row] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const i = row + 1 + x * 3;
      raw[i] = Math.round((x / (size - 1)) * 255);
      raw[i + 1] = Math.round((y / (size - 1)) * 255);
      raw[i + 2] = 160;
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    let crc = 0xffffffff;
    for (const byte of out.subarray(4, 8 + data.length)) {
      crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    }
    out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function buildDemoPackage() {
  const names = (await readdir('samples/demo-notes')).filter((name) => name.endsWith('.md')).sort();
  const entries = { 'assets/photo.png': demoPng() };
  for (const name of names) entries[name] = await readFile(`samples/demo-notes/${name}`);
  await writeZip('samples/demo-notes.zip', entries);
}

const shared = { bundle: true, platform: 'browser', target: 'es2022', minify: true, legalComments: 'inline' };
await Promise.all([
  build({ ...shared, entryPoints: ['tools/vendor/marked.js'], outfile: 'public/assets/vendor/marked.js', format: 'iife' }),
  build({ ...shared, entryPoints: ['tools/vendor/highlight.js'], outfile: 'public/assets/vendor/highlight.js', format: 'iife' }),
  build({ ...shared, entryPoints: ['tools/vendor/qrcode.js'], outfile: 'public/assets/vendor/qrcode.js', format: 'iife' }),
  copyFile('node_modules/highlight.js/styles/github.css', 'public/assets/vendor/hljs-light.css'),
  copyFile('node_modules/highlight.js/styles/github-dark.css', 'public/assets/vendor/hljs-dark.css'),
]);
await build({ entryPoints: ['tools/worker-entry.js'], outfile: 'public/_worker.js', bundle: true, format: 'esm', platform: 'browser', target: 'es2022', legalComments: 'inline' });
const themeCount = await buildThemePackages();
await buildDemoPackage();
for (const name of ['index.html','blog.html','post.html','nav.html','guestbook.html','sponsor.html','404.html']) {
  const path = `public/${name}`;
  const html = await readFile(path, 'utf8');
  if (!html.includes('/assets/minimal.css')) {
    await writeFile(path, html.replace(
      /<link rel="stylesheet" href="\/assets\/editorial\.css" \/>\s*/,
      '<link rel="stylesheet" href="/assets/editorial.css" />\n  <link rel="stylesheet" href="/assets/minimal.css" />\n  ',
    ));
  }
  if (!html.includes('/assets/minimal-layout.css')) {
    await writeFile(path, (await readFile(path, 'utf8')).replace(
      /<link rel="stylesheet" href="\/assets\/visual-adaptation\.css" \/>\s*/,
      '<link rel="stylesheet" href="/assets/visual-adaptation.css" />\n  <link rel="stylesheet" href="/assets/minimal-layout.css" />\n  ',
    ));
  }
  if (html.includes('class="aurora"') || html.includes('<div class="aurora"></div>')) {
    await writeFile(path, (await readFile(path, 'utf8')).replace(/^\s*<div class="aurora"><\/div>\s*$\n?/gm, ''));
  }
}
console.log(`Built public/_worker.js, browser assets, ${themeCount} theme packages and the demo import package; public/ is ready for Pages.`);
