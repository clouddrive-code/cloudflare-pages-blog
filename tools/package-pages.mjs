import { zipSync } from 'fflate';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

// Packages the already-built public/ directory into a single ZIP whose root
// directly contains index.html and _worker.js, ready for Cloudflare Pages
// Direct Upload. Run `npm run build` first (or use `npm run package:pages`,
// which builds automatically).
const SOURCE_DIR = 'public';
const OUT_DIR = 'dist';
const OUT_NAME = 'cloudflare-pages-blog-pages.zip';
const ZIP_MTIME = new Date('1980-01-01T00:00:00Z');

async function collect(dir, entries) {
  const names = (await readdir(dir)).sort();
  for (const name of names) {
    const path = join(dir, name);
    if ((await stat(path)).isDirectory()) {
      await collect(path, entries);
    } else {
      const arcname = relative(SOURCE_DIR, path).split('\\').join('/');
      entries[arcname] = [await readFile(path), { level: 9, mtime: ZIP_MTIME }];
    }
  }
}

const entries = {};
await collect(SOURCE_DIR, entries);
for (const required of ['index.html', '_worker.js']) {
  if (!entries[required]) {
    console.error(`Missing ${SOURCE_DIR}/${required}; run npm run build first.`);
    process.exit(1);
  }
}

const zip = zipSync(entries);
await mkdir(OUT_DIR, { recursive: true });
await writeFile(join(OUT_DIR, OUT_NAME), zip);
const sha256 = createHash('sha256').update(zip).digest('hex');
await writeFile(join(OUT_DIR, `${OUT_NAME}.sha256`), `${sha256}  ${OUT_NAME}\n`);
console.log(`Packaged ${Object.keys(entries).length} files into ${OUT_DIR}/${OUT_NAME} (${zip.length} bytes, sha256 ${sha256}).`);
