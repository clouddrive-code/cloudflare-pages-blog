import {unzip} from './zip.js';
const decoder=new TextDecoder('utf-8',{fatal:true});
export async function installTheme(db,file){
 if(file.size>128*1024)throw Error('主题包不能超过 128 KB');
 const entries=await unzip(await file.arrayBuffer(),{maxFiles:2,maxFile:65536,maxTotal:100000});
 if(entries.length!==2||!entries.some(e=>e.path==='theme.json')||!entries.some(e=>e.path==='theme.css'))throw Error('主题包根目录必须只有 theme.json 和 theme.css');
 const config=JSON.parse(decoder.decode(entries.find(e=>e.path==='theme.json').data));
 const css=decoder.decode(entries.find(e=>e.path==='theme.css').data);
 if(typeof config.name!=='string'||!config.name.trim()||config.name.length>80||config.version!==1)throw Error('主题名称或版本无效');
 // No network-capable CSS features or escaped bypasses. Install only trusted themes:
 // selectors can still visually alter the public website.
 if(!css.trim()||/\\/.test(css)||/@(?!media\b|supports\b|keyframes\b|container\b)/i.test(css)||/url\s*\(|expression\s*\(|behavior\s*:|<\/?style/i.test(css))throw Error('主题 CSS 不支持该 @ 规则、反斜杠或 url()；背景图片请在后台设置');
 const id=crypto.randomUUID();await db.prepare('INSERT INTO themes(id,name,css,created_ms) VALUES(?,?,?,?)').bind(id,config.name.trim(),css,Date.now()).run();
 return {id,name:config.name.trim()};
}
