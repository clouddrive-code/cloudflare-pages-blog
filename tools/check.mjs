import {readFile,readdir} from 'node:fs/promises';
import {unzipSync} from 'fflate';
import assert from 'node:assert/strict';
const root='samples/themes';
const archives=(await readdir(root)).filter(n=>n.endsWith('.zip')).sort();
assert.equal(archives.length,10,'Expected 10 bundled themes');
for(const zip of archives){
  const name=zip.slice(0,-4);
  const source=unzipSync(await readFile(`${root}/${zip}`));
  const shipped=unzipSync(await readFile(`public/assets/themes/${zip}`));
  assert.deepEqual(Object.keys(source).sort(),['theme.css','theme.json']);
  for(const entry of Object.keys(source)){
    assert.deepEqual(source[entry],new Uint8Array(await readFile(`${root}/${name}/${entry}`)),`${zip}: source mismatch`);
    assert.deepEqual(shipped[entry],source[entry],`${zip}: public mismatch`);
  }
  const css=new TextDecoder().decode(source['theme.css']);
  assert.ok(css.length>1200,`${zip}: theme is too small to provide a meaningful layout`);
}
for(const path of ['public/_worker.js','public/index.html','public/licenses/marked-LICENSE.md','README.md','README.zh-CN.md'])assert.ok((await readFile(path)).length>0,path);
console.log('Project and 10 bundled theme packages checked.');
