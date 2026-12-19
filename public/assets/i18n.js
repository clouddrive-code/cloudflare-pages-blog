/* Interface dictionary + safe, best-effort automatic translation of published content. */
(function(){
  const stored=(()=>{try{return localStorage.getItem('site-language')}catch{return null}})();
  const lang=stored==='en'||stored==='zh'?stored:(/^zh\b/i.test(navigator.language||'')?'zh':'en');
  document.documentElement.lang=lang==='zh'?'zh-CN':'en';
  const dictionary={
    '首页':'Home','博客':'Blog','导航':'Links','赞助':'Support','留言':'Guestbook','管理':'Admin','我的博客':'My Blog',
    '文章':'Posts','设置':'Settings','管理后台':'Dashboard','登录':'Sign in','退出':'Sign out','取消':'Cancel','保存':'Save','删除':'Delete','编辑':'Edit','查看':'View','刷新':'Refresh',
    '文章与笔记':'Articles & notes','读书、写代码、做东西时留下的记录。':'Notes from reading, coding and making things.',
    '搜索标题或正文…':'Search titles or content…','搜索站点…':'Search sites…','搜索文章…':'Search posts…',
    '独立手记':'Independent journal','你好，我是':'Hello, I’m','朋友':'a friend','正在加载…':'Loading…','阅读文章':'Read articles','我的作品':'My projects','支持这个小站 ↗':'Support this site ↗',
    '最新文章速览':'Latest articles','THE LATEST / 最新记录':'THE LATEST / Recent notes','一些正在思考、 构建与记录的事。':'Things I’m thinking about, building and documenting.',
    '正在读取最新内容…':'Loading recent articles…','浏览全部文章':'Browse all articles','最近更新':'Recent articles','全部文章 →':'All articles →','从一个好奇开始':'Explore a topic','选择你感兴趣的话题 ↗':'Choose a topic ↗','查看全部话题 →':'All topics →',
    '我做过的网站、工具和常去的地方。图标会自动从对应网站抓取。':'Sites, tools and places I visit. Icons are retrieved from the websites.',
    '如果你觉得这里的内容对你有帮助，欢迎支持这个小站。':'If you find this site useful, you are welcome to support it.','如果这里的内容对你有帮助，欢迎支持这个小站。':'If you find this site useful, you are welcome to support it.','感谢名单':'With thanks','谢谢这些朋友的支持。':'Thank you to everyone who supports this site.',
    '提示：加密货币转账不可逆，请务必核对网络类型（例如 ERC-20 / TRC-20 不能混用）与地址前几位、后几位。':'Crypto transfers are irreversible. Verify the network and the entire address before sending.',
    '路过的话，留句话吧。每一条留言都会先经过审核。':'Passing by? Leave a note. Messages are reviewed before publication.','最近的留言':'Recent messages','正在加载留言…':'Loading messages…','写点什么':'Leave a note','昵称':'Name','怎么称呼你':'Your name','写下你想说的话':'Your message','网站':'Website','发送留言 ↗':'Send message ↗',
    '提交后需审核。为防滥用，将使用 Cloudflare Turnstile 验证并记录用于限流的 IP 摘要（过期后在下次成功留言时清理）；请勿发布敏感信息。':'Messages are reviewed before publication. Cloudflare Turnstile and a temporary IP digest help prevent abuse. Do not post sensitive information.',
    '输入管理员密码继续':'Enter your administrator password','管理员密码':'Administrator password','密码来自 Cloudflare Pages 环境变量':'Password is set in Cloudflare Pages:', '← 返回站点':'← Back to site','查看站点 ↗':'View site ↗',
    '切换主题':'Switch theme','切换深色模式':'Toggle dark mode','菜单':'Menu','关闭':'Close',
    '拖一个 zip 压缩包进来，自动解析 markdown 与图片。相同 slug 会覆盖已有文章。':'Import a ZIP containing Markdown and images. Existing matching slugs will be overwritten.',
    '＋ 新建文章':'＋ New post','↑ 导入 ZIP':'↑ Import ZIP','QUICK POST / 写一条':'QUICK POST / Write a note','此刻想分享什么？支持 Markdown。第一行自动作为标题。':'What would you like to share? Markdown is supported; the first line becomes the title.',
    '标签，用逗号分隔':'Tags, separated by commas','标签':'Tags','上传图片到 D1':'Upload image to D1','插入图片链接':'Insert image URL','发布 ↗':'Publish ↗',
    '上传图片最大 500 KB；也可直接插入外部图片链接。发布后立即上线。':'Images must be 500 KB or smaller. External image URLs are supported. Published posts go live immediately.',
    '把 zip 压缩包拖到这里':'Drop a ZIP file here','压缩包最大 5 MB，最多 20 个文件；每张 PNG / JPEG / GIF / WebP 不超过 500 KB。相同 slug 的文章会被覆盖，请先备份。':'ZIP: up to 5 MB and 20 files. Images: PNG, JPEG, GIF or WebP, up to 500 KB each. Matching slugs are overwritten; back up first.',
    '压缩包应该怎么组织？（点开看示例）':'How should the ZIP be structured?','显示草稿':'Show drafts','全选当前筛选':'Select all filtered','删除已选（0）':'Delete selected (0)','一次最多 100 篇，删除前请备份':'Up to 100 posts at once. Back up first.',
    '留言审核':'Message moderation','留言经审核后才会公开；可删除待审核或已公开留言。':'Messages appear publicly only after approval. You may delete pending or published messages.',
    '管理「导航」页展示的自己做的网站。图标留空时会读取网站声明的标签页图标；若站点无法访问，可手动填写 HTTPS 图标地址。':'Manage your links. Leave the icon blank to discover the site favicon, or provide an HTTPS icon URL.',
    '添加站点':'Add a site','名称 *':'Name *','网址 *':'URL *','分类':'Category','排序（小的在前）':'Sort order (lowest first)','描述':'Description','图标地址（可留空自动获取）':'Icon URL (optional)','清空表单':'Clear form',
    '站点的基本信息、首页自我介绍，以及赞助用的加密货币地址。':'Site details, introduction, and cryptocurrency support addresses.','站点与首页':'Site and home','站点标题':'Site title','网站规范域名（SEO，可选；例如 https://example.com）':'Canonical site URL (SEO, optional; e.g. https://example.com)','你的名字':'Your name','一句话标语':'Tagline','自我介绍（首页大段文字，可换行）':'Introduction (line breaks supported)','头像地址':'Avatar URL','所在地':'Location','邮箱':'Email','页脚文字（可用 {year} {name}）':'Footer text (supports {year} and {name})','上传头像图片':'Upload avatar','社交链接':'Social links','＋ 添加一条':'＋ Add item','保存站点设置':'Save site settings','赞助地址':'Support addresses','介绍文字':'Introduction','感谢名单（用逗号或换行分隔）':'Thanks list (separated by commas or line breaks)','保存赞助设置':'Save support settings',
    '新建文章':'New post','标题 *':'Title *','Slug（网址里的名字，留空自动生成）':'Slug (URL name; generated if blank)','标签（逗号分隔）':'Tags (comma separated)','摘要（留空自动截取正文）':'Summary (generated if blank)','封面图地址':'Cover image URL','预览':'Preview','存为草稿':'Save as draft','删除文章':'Delete post','正在处理压缩包…':'Processing ZIP…','图片多的时候会久一点，请不要关闭页面':'This may take longer with many images. Please keep this page open.',
    '全部':'All','没有找到匹配的文章。':'No matching posts found.','清除筛选':'Clear filters','目录':'Contents','阅读进度':'Reading progress','复制':'Copy','复制本文链接':'Copy link','← 返回列表':'← Back to list','上一篇':'Previous','下一篇':'Next',
    '这里还没有公开留言，欢迎留下第一句话。':'No public messages yet. Be the first to say hello.','留言功能尚未配置，请联系站长。':'The guestbook is not configured yet.','目前正忙，请稍后再发。':'The site is busy. Please try again later.','正在发送…':'Sending…','留言已收到，审核通过后会显示。':'Message received. It will appear after approval.',
    '切换语言':'Switch language','还没有文章。':'No posts yet.','没有匹配的文章。':'No matching posts.','还没有留言。':'No messages yet.','已公开':'Published','待审核':'Pending','通过':'Approve',
    '登录中…':'Signing in…','正在处理…':'Working…','正在上传图片…':'Uploading image…','请写一行文字作为标题':'Please enter a title.','发布成功，文章已上线':'Post published.','一次最多删除 100 篇':'You can delete up to 100 posts at a time.','编辑文章':'Edit post','写':'Write','图片已插入':'Image inserted.','标题不能为空':'A title is required.','已保存':'Saved.','已删除':'Deleted.','名称和网址必填':'Name and URL are required.','站点设置已保存':'Site settings saved.','赞助设置已保存':'Support settings saved.',
    '批量添加站点':'Add sites in bulk','批量添加':'Add sites','每行一个网址，或用竖线分隔：名称 | 网址 | 分类 | 描述。每次最多 100 条，已存在网址自动跳过。':'One URL per line, or use Name | URL | Category | Description. Up to 100 at a time; existing URLs are skipped.',
    '网站背景':'Site background','背景图片地址（HTTPS 或本站上传的图片）':'Background image URL (HTTPS or uploaded image)','上传背景图片':'Upload background image','图片不透明度（0–100%）':'Image opacity (0–100%)','只影响前台，部分内容卡片保留底色以确保可读性。':'Applies to the public site only. Some cards keep their background for readability.','保存背景':'Save background','背景已保存':'Background saved.',
    '文章导出与恢复':'Export and restore posts','下载完整备份 ZIP':'Download full backup ZIP','下载 Markdown ZIP':'Download Markdown ZIP','恢复完整备份':'Restore backup','网站主题':'Site themes','安装主题 ZIP':'Install theme ZIP','默认主题':'Default theme','启用':'Activate','主题已安装，请选择启用':'Theme installed. Activate it to apply.','正在恢复备份…':'Restoring backup…',
    '完整备份包含全部文章、草稿、站内图片和译文缓存；恢复默认跳过同 slug 文章。Markdown ZIP 方便迁移阅读，但不是完整恢复格式。备份含草稿及全部上传图片，请妥善保管。':'The full backup includes posts, drafts, uploaded images and translation cache. Restore skips existing slugs. The Markdown ZIP is portable but not a full restore format. Keep backups private.',
    '单次最大 40 MB；更大站点请使用 Cloudflare D1 数据库备份。恢复前请先备份目标数据库，只恢复可信文件。':'Maximum 40 MB per export. For larger sites use a D1 database backup. Back up the destination and restore only trusted files.',
    '安装可信的独立 CSS 主题 ZIP，仅改变前台样式，不修改文章。切回默认主题或删除主题都不会删除文章。主题包格式见源码中的示例与说明。':'Install a trusted CSS theme ZIP. It only changes public styles, not posts. Switching or deleting themes does not delete posts. See the sample and documentation for the package format.',
    '上传图片':'Upload image','图片存储':'Image storage','存储位置':'Storage provider','保存存储方式':'Save storage provider','存储方式已保存':'Storage provider saved.','只影响之后上传的图片；已有图片保留原位置。文章、留言、设置与译文始终保存在 D1。':'Only new image uploads are affected; existing images remain where they are. Posts, guestbook, settings and translations remain in D1.','R2 需要绑定 MEDIA_BUCKET；GitHub 需要仓库、分支和专用 Secret。配置说明见部署文档。图片公开可访问，请勿上传敏感内容。':'R2 requires a MEDIA_BUCKET binding. GitHub requires a repository, branch and dedicated secret. See the deployment guide. Images are publicly accessible; do not upload sensitive content.',
    '外观':'Appearance','网站主题与背景':'Themes & background','自带主题':'Included themes','安装并启用':'Install & activate','安装自定义主题 ZIP':'Install custom theme ZIP','已安装主题':'Installed themes','链 / 网络':'Chain / network','收款地址':'Wallet address','复制地址':'Copy address','显示二维码':'Show QR code','收起二维码':'Hide QR code','请填写链和地址':'Enter both chain and address.','请仔细核对链和地址。转账不可撤销。':'Check the network and address carefully. Transfers cannot be reversed.',
    '在这里安装、切换主题，或者设置背景图片。文章内容不会受到影响。':'Install or switch themes and set a background image. Your posts remain unchanged.','填写链 / 网络和收款地址，请确保两者匹配。':'Enter the chain or network and the receiving address; make sure they match.','主题已启用':'Theme activated.','扫描前请确认链与地址':'Verify network and address before sending',
    '只影响前台；系统会自动叠加主题底色并保护正文对比度，因此图片看起来会比原图更淡。':'Public pages only. A theme-coloured layer protects readability, so the image appears softer than the original.',
    '背景模糊度（0–20 px）':'Background blur (0–20 px)','只影响背景图片，不会模糊文字；系统会自动叠加主题底色，图片会比原图更淡。':'Only the background image is blurred, never the text. A theme-coloured layer softens the image for readability.','模糊度必须在 0 至 20 之间':'Blur must be between 0 and 20.',
    '文章已发布，但未配置 AI 翻译；请检查 AI 绑定。':'Post published, but AI translation is unavailable. Check the AI binding.','发布成功，译文正在后台生成':'Post published. Translation is being generated in the background.','已保存，译文正在后台生成':'Saved. Translation is being generated in the background.',
    '页面走丢了 · 我的博客':'Page not found · My Blog','这个页面不存在，或者已经被搬走了。':'This page does not exist or has moved.','回到首页':'Back home','看看文章':'Browse articles'
  };
  const contentTranslations=new Map();
  const selector='input,textarea,[aria-label],[title]';
  const norm=s=>String(s||'').replace(/\s+/g,' ').trim();
  let scheduled=false;
  function uiPattern(key){
    if(lang!=='en')return '';
    let m;
    if((m=key.match(/^(\d+) 分钟阅读$/)))return `${m[1]} min read`;
    if((m=key.match(/^共 (\d+) 篇$/)))return `${m[1]} posts`;
    if((m=key.match(/^更多标签 \+(\d+)$/)))return `More tags +${m[1]}`;
    if((m=key.match(/^删除已选（(\d+)）$/)))return `Delete selected (${m[1]})`;
    return '';
  }
  function translatedLabel(key){
    const direct=contentTranslations.get(key);if(direct)return direct;
    const match=key.match(/^(#)([^#\s]+)(\s+\d+)?$/);
    if(match && contentTranslations.has(match[2]))return match[1]+contentTranslations.get(match[2])+(match[3]||'');
    return '';
  }
  function transform(){
    scheduled=false;
    if(lang==='en'){
      document.querySelectorAll(selector).forEach(el=>['placeholder','aria-label','title'].forEach(attr=>{const v=el.getAttribute(attr);if(v&&dictionary[norm(v)])el.setAttribute(attr,dictionary[norm(v)]);}));
    }
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT,{acceptNode(n){const p=n.parentElement;if(!p||p.closest('script,style,pre,code,textarea,svg,.lang-switch,[data-no-translate]'))return NodeFilter.FILTER_REJECT;return NodeFilter.FILTER_ACCEPT;}});
    let node;const nodes=[];while(node=walker.nextNode())nodes.push(node);
    if(lang==='en')document.title=document.title.split(' · ').map(x=>dictionary[norm(x)]||contentTranslations.get(norm(x))||x).join(' · ');
    for(const n of nodes){const raw=n.nodeValue,key=norm(raw);if(!key)continue;const replacement=(lang==='en'&&dictionary[key])||uiPattern(key)||translatedLabel(key);if(replacement&&replacement!==key){const lead=raw.match(/^\s*/)[0],tail=raw.match(/\s*$/)[0];n.nodeValue=lead+replacement+tail;}}
  }
  function schedule(){if(scheduled)return;scheduled=true;queueMicrotask(transform);}
  function addSwitch(){
    for(const target of document.querySelectorAll('#site-header .header-actions, .admin-actions, #login-form')){
      if(target.querySelector('.lang-switch'))continue;
      const btn=document.createElement('button');btn.type='button';btn.className='lang-switch';btn.textContent=lang==='zh'?'EN':'中文';btn.setAttribute('aria-label',lang==='zh'?'Switch language to English':'切换为中文');btn.onclick=()=>{try{localStorage.setItem('site-language',lang==='zh'?'en':'zh')}catch{}location.reload()};target.prepend(btn);
    }
  }
  function pageParams(){
    const scope=location.pathname.replace(/\/$/,'')==='/post' || location.pathname==='/post.html' ? 'post' : document.body.dataset.page;
    if(!['home','blog','post','nav','sponsor','guestbook'].includes(scope))return null;
    const params=new URLSearchParams({scope,lang});if(scope==='home'){const n=Number.parseInt(getComputedStyle(document.documentElement).getPropertyValue('--home-recent-limit'),10);if(Number.isInteger(n))params.set('limit',String(Math.min(9,Math.max(3,n))))}if(scope==='post')params.set('slug',new URLSearchParams(location.search).get('slug')||'');return params;
  }
  async function cachedContent(){
    const params=pageParams();if(!params)return;
    params.set('cached','1');
    try {
      let data=null;
      try {const key='nav-translation:'+lang+':'+location.pathname+location.search;const cached=JSON.parse(sessionStorage.getItem(key)||'null');sessionStorage.removeItem(key);if(cached&&Date.now()-cached.at<30000&&Array.isArray(cached.data?.translations))data=cached.data;} catch {}
      if(!data){const response=await fetch('/api/translation?'+params,{credentials:'same-origin',signal:AbortSignal.timeout(3500)});if(!response.ok)return;data=await response.json();}
      for(const t of data.translations||[])contentTranslations.set(norm(t.source),t.text);
      // Older posts and site settings may not have been warmed; preserve best-effort fallback.
      if(data.missing)translateMissing(params);
    } catch {}
  }
  async function translateMissing(params){
    params.delete('cached');let offset=0;
    try{for(let i=0;i<63;i++){
      params.set('offset',String(offset));const r=await fetch('/api/translation?'+params,{credentials:'same-origin'});if(!r.ok)break;const d=await r.json();
      for(const t of d.translations||[])contentTranslations.set(norm(t.source),t.text);schedule();
      if(d.error||d.limited||d.next==null)break;offset=d.next;
    }}catch{}
  }
  document.addEventListener('DOMContentLoaded',async()=>{
    addSwitch();new MutationObserver(()=>{addSwitch();schedule();}).observe(document.body,{subtree:true,childList:true,characterData:true});
    await cachedContent();transform();document.getElementById('i18n-initial')?.remove();
  });
})();
