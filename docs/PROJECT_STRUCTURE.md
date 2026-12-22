# 项目结构与文件清单

本仓库是源码仓库。`public/` 是构建后的 Cloudflare Pages 可部署目录；
`dist/cloudflare-pages-blog-pages.zip` 是自动打包的 Pages 发布包（ZIP 根目录
直接包含 `index.html` 与 `_worker.js`），由 `npm run package:pages` 生成，
并由 GitHub Actions 在推送 `main`、手动运行或推送 `v*` 标签时自动编译。

## 目录树

```text
.
├── .github/
│   ├── ISSUE_TEMPLATE/          # Issue 表单（缺陷报告 / 功能建议）
│   ├── workflows/
│   │   ├── ci.yml               # CI：测试、构建、检查、集成测试、依赖审计
│   │   ├── release-pages.yml    # 自动编译 Pages 发布包；v* 标签发布到 Release
│   │   └── pages-deploy.yml     # 可选：GitHub Actions 部署到 Cloudflare Pages
│   ├── dependabot.yml           # 依赖更新
│   └── pull_request_template.md # PR 模板
├── app/                         # 服务端源码（打包进 public/_worker.js）
│   ├── index.js                 # API 路由与请求处理入口
│   ├── auth.js                  # 管理员会话签名与校验
│   ├── db.js                    # D1 数据访问与建表
│   ├── markdown.js              # Markdown 渲染
│   ├── importer.js              # ZIP / WordPress WXR / Hexo·Markdown 一键导入
│   ├── backup.js                # 备份导出与恢复
│   ├── media.js                 # 图片存储（D1 / R2 / GitHub）
│   ├── themes.js                # 主题安装与启用
│   ├── translation.js           # Workers AI 自动翻译与缓存
│   ├── summary.js               # Workers AI 文章摘要（无绑定回退截取）
│   ├── seo.js                   # SEO 页面、结构化数据
│   ├── favicon.js               # 导航站点图标解析
│   └── zip.js                   # ZIP 读写工具
├── functions/                   # Pages Functions 兼容入口（sitemap / RSS / robots / media）
├── public/                      # 可部署目录（Pages 输出目录）
│   ├── index.html               # 首页
│   ├── blog.html / post.html    # 文章列表 / 文章页
│   ├── nav.html                 # 导航页
│   ├── guestbook.html           # 留言板
│   ├── sponsor.html             # 赞助页
│   ├── 404.html
│   ├── _headers                 # Pages 响应头规则
│   ├── _worker.js               # 构建产物：服务端打包文件（勿直接编辑）
│   ├── admin/                   # 管理后台（index.html / admin.js / admin.css）
│   ├── assets/                  # 前端脚本与样式
│   │   ├── themes/*.zip         # 构建产物：内置主题包（由 samples/themes 生成）
│   │   └── vendor/              # 构建产物：marked / highlight.js / qrcode 等
│   └── licenses/                # 随站点分发的许可证文本
├── samples/
│   ├── themes/<id>/             # 十款内置主题的可编辑源码（theme.json + theme.css）
│   ├── theme-sample/            # 自定义主题最小示例源码
│   └── demo-notes/              # ZIP 导入示例文章源码
├── tests/                       # Node 单元测试（node --test）
├── tools/
│   ├── build.mjs                # 构建：_worker.js、浏览器库、主题包、示例包
│   ├── package-pages.mjs        # 把 public/ 打包为 dist/ 下的 Pages 发布 ZIP
│   ├── check.mjs                # 校验主题包与关键产物完整性
│   ├── integration.mjs          # 本地 D1/R2 集成检查
│   ├── worker-entry.js          # Worker 打包入口
│   └── vendor/                  # 浏览器库打包入口
├── docs/
│   ├── ARCHITECTURE.md          # 架构与数据边界
│   ├── THEMING.md               # 主题开发说明
│   └── PROJECT_STRUCTURE.md     # 本文件
├── licenses/                    # 第三方许可证
├── schema.sql                   # D1 表结构参考（首次请求自动建表）
├── package.json                 # 脚本与依赖（Node.js >= 22）
├── package-lock.json            # 锁定依赖版本
├── .node-version                # Node.js 版本（22）
├── .dev.vars.example            # 本地开发变量示例（复制为 .dev.vars 后改值）
├── README.md / README.en.md     # 中英文说明与部署指南
├── CHANGELOG.md                 # 变更记录
├── CONTRIBUTING.md              # 贡献指南
├── SECURITY.md                  # 安全说明
├── THIRD_PARTY_NOTICES.md       # 第三方声明
└── LICENSE                      # MIT 许可证
```

## 源码与生成物

以下文件由 `npm run build` 生成，已写入 `.gitignore`，不要手工编辑或提交
重复副本；修改对应的源码后重新构建即可：

| 生成物 | 源码 |
| --- | --- |
| `public/_worker.js` | `app/` + `functions/` + `tools/worker-entry.js` |
| `public/assets/vendor/*` | `tools/vendor/*` 与锁定版本的 npm 依赖 |
| `public/assets/themes/*.zip`、`samples/themes/*.zip` | `samples/themes/<id>/theme.json` + `theme.css` |
| `samples/theme-sample.zip` | `samples/theme-sample/` |
| `samples/demo-notes.zip` | `samples/demo-notes/`（含构建生成的示例图片） |
| `dist/cloudflare-pages-blog-pages.zip` | 构建后的整个 `public/` |

注意：`public/_worker.js` 与 `public/assets/vendor/*` 虽为生成物，但保留在
仓库中，以便 Cloudflare Pages Git 集成与直接上传 `public/` 时开箱可用；
CI 会校验它们与源码构建结果一致。

## 常用命令

```bash
npm ci                  # 按 package-lock.json 安装依赖
npm test                # 单元测试
npm run build           # 编译服务端与前端产物到 public/
npm run check           # 校验主题包与关键文件
npm run package:pages   # 构建并打包 dist/cloudflare-pages-blog-pages.zip
npm run dev             # 本地 Pages 开发服务器（需先配置 .dev.vars）
npm run deploy          # 构建并用 Wrangler 部署 public/
```
