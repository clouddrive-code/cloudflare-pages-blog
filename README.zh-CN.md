# 个人博客 · Cloudflare Pages + D1

[English](README.md)

[![CI](https://github.com/clouddrive-code/cloudflare-pages-blog/actions/workflows/ci.yml/badge.svg)](https://github.com/clouddrive-code/cloudflare-pages-blog/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## 界面预览

在线演示：[notebook.kz.ci](https://notebook.kz.ci)

![演示](docs/demo.gif)

| 首页（暗色） | 首页（亮色） |
| --- | --- |
| ![首页暗色](docs/screenshots/home-dark.jpg) | ![首页亮色](docs/screenshots/home-light.jpg) |
| 文章列表 | 文章页 |
| ![文章列表](docs/screenshots/blog-list.jpg) | ![文章页](docs/screenshots/post.jpg) |
| 导航页 | 管理后台 |
| ![导航页](docs/screenshots/nav.jpg) | ![管理后台](docs/screenshots/admin.jpg) |

[English](README.md) · [项目结构](docs/PROJECT_STRUCTURE.md) · [主题开发](docs/THEMING.md) · [架构与数据](docs/ARCHITECTURE.md) · [安全](SECURITY.md)

一个运行在 Cloudflare Pages 上的单管理员个人博客。在线样式演示：[notebook.kz.ci](https://notebook.kz.ci)。文章和网站数据保存在 D1；通过网页后台发布 Markdown，不需要每次发文都重新部署。可直接上传部署包，也可使用 GitHub 或 Wrangler 部署。

## 项目功能

- **写作**：Markdown 编辑、草稿、图片、标签、搜索、目录；支持批量删除文章。
- **一键导入**：ZIP（Markdown+图片）、WordPress 导出 XML（WXR）、Hexo / Markdown 文件（可多选），自动解析标题、日期、标签、分类与草稿状态。
- **AI 摘要**：编辑器内一键用 Workers AI 生成文章摘要，摘要留空发布时可自动生成；无 AI 绑定时自动回退为正文截取。摘要显示在文章列表与文章页。
- **页面**：首页、博客、导航、赞助和审核制留言板；内置十款主题、明暗模式和可设置模糊度的背景图。
- **语言**：中英文界面，公开文章可通过 Workers AI 翻译并缓存到 D1；机器翻译有局限，见[语言](#中英文与自动翻译)。
- **切换体验**：站内跳转时在当前页面显示轻量加载进度，并预读已有译文；仍使用普通页面导航，保留前进、后退和新标签页行为。
- **数据**：D1 为必需数据库；新图片默认存入 D1，也可选择 R2 或 GitHub。提供文章备份和 Markdown 导出。
- **SEO**：公开文章 HTML、sitemap、RSS、canonical 和结构化数据；文章浏览量为简单计数，不等同于独立访客数。

这是单管理员项目，不是多用户 CMS。Markdown 支持原始 HTML，仅可导入可信内容；上传图片的链接公开，即使文章是草稿。

## 一键部署

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/clouddrive-code/cloudflare-pages-blog)

点击按钮，Cloudflare 会把仓库复制到你的 GitHub 账号，自动创建 D1 数据库与 R2 存储桶，提示填写管理员密码与会话密钥（Turnstile 为可选），构建并部署。部署完成后在 Cloudflare 控制台绑定自己的域名即可。也可以继续使用下面的 Pages 直接上传 / Git 集成方式。

## 部署前准备

- Cloudflare 账号及一个 Pages 项目、一个 D1 数据库；**不需要 GitHub 或 R2**。
- 两个不同的随机密钥：管理员密码至少 16 位，会话密钥至少 32 位。
- 自动翻译、留言板、R2 和 GitHub 图片存储均为可选功能；开启方法见下文。检查 Cloudflare 当前套餐、额度、费用及账户告警。
- 下载包：GitHub Release / Actions artifact 中的 `cloudflare-pages-blog-pages.zip` 是部署产物；本仓库源码包含文档和示例。**不要把源码 ZIP 当作部署包上传。**

> 更新现有站点时，先备份原 D1 和外部图片；继续绑定原有 D1、保留原有 Secrets、AI、Turnstile 和图片存储配置。部署包不含线上数据，也不会自动导入示例文章。

## 一、Cloudflare 控制台直接上传

1. 在 Cloudflare 的 **Storage & databases → D1** 创建数据库，例如 `my-blog-db`。首次 API 请求会自动创建所需数据表，无需手动执行 `schema.sql`。
2. 在 **Workers & Pages → Create application → Pages → Direct Upload / Drag and drop** 创建 Pages 项目，上传 `cloudflare-pages-blog-pages.zip`。ZIP 根目录应直接包含 `index.html` 和 `_worker.js`，也可上传解压后的内容目录。界面名称可能随 Cloudflare 调整。
3. 在项目 **Settings → Bindings**，为 Production 添加 D1 绑定，变量名精确填写 **`DB`**，选择刚创建的数据库。新项目可将 Pages Functions 兼容性日期设为 `2025-04-01`；已有项目不要未经测试就回退日期。
4. 在 **Settings → Variables and Secrets** 为 Production 配置：

   | 名称 | 类型 | 作用 |
   | --- | --- | --- |
   | `ADMIN_PASSWORD` | Secret | 后台密码，至少 16 字符 |
   | `SESSION_SECRET` | Secret | 独立随机会话签名密钥，至少 32 字符 |

5. 保存后重新部署：在 **Deployments** 重新部署当前版本；若没有该操作，重新上传同一个部署包。此前因未绑定数据库而出现的错误，配置完成后再检查。
6. 访问 `https://你的项目.pages.dev/api/me`，未登录应返回 `{"admin":false}`；访问 `/admin/`，使用管理员密码登录。然后在后台设置站点标题和内容。
7. 可在 **Custom domains** 添加域名；证书生效后，在后台站点设置填写首选的 HTTPS 根域名作为 canonical，例如 `https://example.com`。本项目不会自动把其他域名重定向到它。

Production 和 Preview 的绑定及变量分别配置；建议 Preview 使用独立测试 D1 和密钥，避免测试修改正式数据。更改绑定或 Secret 后重新部署。Cloudflare 仪表盘直传不会编译源码中的 `functions/`：本项目已将服务端代码打包进 `public/_worker.js`。

## 二、Git 集成或 Wrangler 部署

### GitHub / GitLab 自动构建

1. 使用本仓库（根目录含 `.node-version`、`package.json`、`app/`、`tools/` 和 `public/`）。不要提交 `.dev.vars`、数据库文件或密钥。
2. 在 Cloudflare 新建 **Pages → Connect to Git** 项目，选择仓库和生产分支：

   | 配置 | 值 |
   | --- | --- |
   | 框架预设 | None |
   | 构建命令 | `npm ci && npm run build` |
   | 输出目录 | `public` |
   | Node.js | 22（由 `.node-version` 指定；必要时设置 `NODE_VERSION=22`） |

3. 首次部署后，按[控制台部署](#一cloudflare-控制台直接上传)配置 `DB` 和两个 Secrets，按需添加其他绑定并重新部署。后续向生产分支推送代码即可触发构建；后台发文不需要推送代码。

Pages Direct Upload 项目无法原地切换为 Git 集成，反之亦然；迁移方式是新建项目并谨慎绑定或迁移数据。切换前先备份，验证完成前不要删除原项目或数据库。

### Wrangler

在项目根目录使用 Node.js 22。先在 Cloudflare 创建 Pages 项目，并配置所需绑定和 Secrets，再执行：

```bash
npm ci
npm test
npx wrangler login
npm run deploy -- --project-name 你的Pages项目名 --branch 你的生产分支
```

部署命令会先构建，再上传 `public/`。分支应与 Pages 的生产分支一致，否则可能产生 Preview 部署。项目默认没有 Wrangler 配置文件，生产绑定以 Pages 控制台为准；引入 `wrangler.toml` / `wrangler.jsonc` 可能改变配置来源，需先核对 Cloudflare 的配置规则。仓库另附可选的 GitHub Actions 部署工作流；不要同时启用重复的自动部署。

## 三、首次使用与日常发布

1. 打开 `/admin/`，在「设置」填写网站名称、介绍和规范域名；在「外观」选择主题、背景图与不透明度、模糊度。新主题「留白手记」采用窄版阅读布局与日期文章列表，可在内置主题中安装并启用。
2. 在「文章」中选择「新建文章」或使用「写一条」。快捷发布的第一行作为标题；可输入 Markdown、标签并上传图片。发布后直接写入 D1，无需部署。
3. 导入自己的文章：选择「一键导入」。支持 ZIP（`.md` / `.markdown` 与相对路径引用的图片，frontmatter 支持 `title`、`slug`、`date`、`tags`、`summary`、`cover`、`draft`）、WordPress 后台导出的 XML（WXR，含分类/标签/草稿状态，附件与修订版自动跳过）、Hexo 或通用 Markdown 文件多选（frontmatter 支持 `categories`、`abbrlink`）。
4. 在「导航」添加网站，可每行一个网址或 `名称 | 网址 | 分类 | 描述` 批量粘贴，一次最多 100 条。在「设置」填写赞助链 / 网络和收款地址。

**导入限制与风险**

- 普通 Markdown ZIP 最大 5 MB、最多 20 个文件；单个解压文件最多 1 MB，解压总量最多 10 MB。图片必须是 PNG、JPEG、GIF 或 WebP，单张最多 500 KB。
- **普通导入会覆盖相同 slug 的文章**。先备份、核对 slug；中断可能留下部分文章或图片，重试前先检查。
- 单独提供的文章 ZIP 不会随网站自动导入；普通导入可能覆盖已有同名 slug。删除文章不会自动删除图片。
- 外链图片不会复制到本站，显示取决于第三方。导航图标自动读取目标网站声明，失败时尝试其他图标和站点 favicon；防盗链、动态加载和图标文件自带边框可能导致失败，可手动填 HTTPS 图标地址。

## 中英文与自动翻译

首次访问依据浏览器语言，用户也可在导航栏切换；选择保存在当前浏览器。添加名为 **`AI`** 的 Workers AI 绑定并重新部署后，发布或更新公开文章、导入 ZIP 时会尝试后台翻译，译文片段存入 D1；访问时优先读取已有缓存。旧文章和未缓存内容可能在访问时补译。

- 可设置普通变量 `AI_DAILY_LIMIT`，范围 1–1000，默认 **100 次模型调用 / UTC 日**，不是费用上限。长文可能拆成多次调用，并发请求也可能重复调用。
- 后台翻译不是持久队列：长文、批量导入、执行时间限制、服务错误或额度不足可能导致译文不完整。AI 不可用时保留原文；已有缓存仍可使用。请检查日志和用量，不保证发布后立即完整双语或刷新时绝无等待。
- 公开文本会发送给 Cloudflare Workers AI；草稿、留言和后台私有设置不发送。代码块不翻译，复杂格式、长段落和混合语言可能保留原文，译文需自行核对。
- 导航网站名称、赞助自定义介绍、链名称和收款地址保持原文；固定界面按钮和提示仍随语言切换。中英文共用 URL，没有独立语言 URL 或 hreflang，不保证英文内容被独立索引。

## 留言板（可选）

1. 在 Cloudflare Turnstile 创建正式 Widget，允许 `pages.dev` 和要使用的自定义域名。
2. 在 Pages 项目添加普通变量 `TURNSTILE_SITE_KEY` 和加密 Secret `TURNSTILE_SECRET_KEY`，保存并重新部署；不要在线上使用测试密钥。
3. 在 `/guestbook` 测试提交，再到后台「留言」审核。未配置或验证失败时不接受留言。

限制为全站滚动 1 秒最多 2 条、同一 IP 60 秒最多 1 条、全站 24 小时最多 200 条、待审核最多 100 条；达到限制会提示稍后再发。同一 NAT 的访客共享 IP 配额。限流并不能防止所有攻击或费用，建议配置 Cloudflare WAF、监控用量并设置告警。

## 图片存储（可选）

在后台「设置 → 图片存储」选择**之后新上传图片**的存储位置；切换不迁移已有图片。D1 仍保存文章、设置、主题、留言、译文缓存及图片位置索引，因此始终需要绑定 `DB`。

| 位置 | 配置 | 注意事项 |
| --- | --- | --- |
| D1 | 默认，无需额外绑定 | 图片占用 D1 空间，注意容量和费用。 |
| R2 | 创建 bucket，绑定为 `MEDIA_BUCKET`，重新部署后在后台选择 R2 | 图片经 `/media/<id>` 提供，bucket 可不公开；不要更换原 bucket 或删除仍在使用的对象。 |
| GitHub | 设置 `GITHUB_MEDIA_REPO`（`owner/repo`）、`GITHUB_MEDIA_BRANCH`；将仅限该仓库且具有 Contents 读写权限的 token 保存为 Secret `GITHUB_MEDIA_TOKEN`，重新部署后选择 GitHub | 建议专用图片仓库与已有分支；每次上传产生提交。限流、分支保护或 token 失效可能影响上传和旧图读取。 |

所有上传图片都可通过本站 URL 公开访问，包括草稿和私有 GitHub 仓库中的图片；不要上传敏感内容。外部服务与 D1 的写入不是跨服务事务，故障可能留下孤立对象。请同时备份 D1 和外部存储；配置变更后确保旧图片仍可访问。

## 备份、恢复和更新

- **备份整个站点**：按 Cloudflare 的 D1 备份方式备份数据库，并分别备份 R2 / GitHub 图片和保存好部署配置、Secrets。定期验证恢复。
- **后台完整文章备份 ZIP**：包含文章、草稿、已登记上传图片及译文缓存；**不含**网站设置、背景、导航、留言、主题、密钥或第三方外链图片。备份含草稿，应妥善保管。
- **恢复完整文章备份**：先备份目标 D1，暂停写入，只恢复可信文件。同 slug 文章和已有译文键会跳过；同图片 ID 内容冲突会拒绝恢复。恢复图片写入目标 D1，完成后核对结果。备份并非时间点快照；单次大小约限 40 MiB、文章/图片/译文合计最多 4000 项，平台资源限制可能更低。
- **Markdown ZIP**：用于迁移和阅读，不是完整恢复格式；普通导入的文件数量和大小限制仍然适用。
- **更新部署**：重新上传部署包或推送源码，保留现有生产 `DB` 与所有仍在使用的存储绑定和密钥。更新前备份；后台发文与设置变更不需要重新部署。

## 常见问题

| 问题 | 检查方法 |
| --- | --- |
| 页面提示没有 D1 | 检查绑定名是否为 `DB`、是否绑定正确的 Production / Preview 环境，以及保存后是否重新部署。 |
| 无法登录 | 检查两个 Secret 的名称、长度和环境；多次失败可能触发 15 分钟限流。更改 `SESSION_SECRET` 会使已有会话失效，单改密码不会立即注销旧会话。 |
| 文章未翻译或仍显示原文 | 检查 `AI` 绑定、重新部署、Workers AI 用量和日志；后台任务可能未完成或额度耗尽。 |
| 留言不能提交 | 检查 Turnstile 域名、Site Key、Secret Key、环境和重新部署情况；核查是否触发限流。 |
| 图片丢失 | 检查原 D1、R2 bucket 或 GitHub 仓库、分支及 token；切换新图片存储不会迁移旧图。 |
| 导入后文章被覆盖 | 普通导入按 slug 覆盖，使用事先准备的 D1 备份恢复；导入前应先核对 slug。 |

## 自动编译 Pages 发布包

GitHub Actions 工作流 `.github/workflows/release-pages.yml` 会在推送到 `main`、手动运行或推送 `v*` 标签时自动执行：安装锁定依赖 → 单元测试 → 编译 `public/`（含 `_worker.js`、浏览器库与十款主题包）→ 完整性检查 → 打包为 `cloudflare-pages-blog-pages.zip`（附 SHA-256 校验文件）。推送到 `main` 时发布包保存在该次运行的 artifact 中 30 天；推送 `v*` 标签时还会发布到 GitHub Release，可直接下载后按[控制台直接上传](#一cloudflare-控制台直接上传)部署。本地等价命令：

```bash
npm ci
npm run package:pages   # 生成 dist/cloudflare-pages-blog-pages.zip
```

该工作流只打包、不部署。自动部署可二选一：Cloudflare Pages 原生 Git 集成，或可选的 `.github/workflows/pages-deploy.yml`（需配置仓库变量与 Cloudflare Secrets，见该文件注释）；不要同时启用两者，以免重复部署。完整文件清单见[项目结构](docs/PROJECT_STRUCTURE.md)。

## 本地开发

```bash
npm ci
cp .dev.vars.example .dev.vars
# 修改 .dev.vars，填入仅供本地使用的测试密钥
npm run dev
```

访问 `http://localhost:8788/admin/`；本地 D1 与线上独立。Windows 用户可手动复制 `.dev.vars.example`。不要提交 `.dev.vars`。

```bash
npm test                 # 单元测试
npm run build            # 生成 public/_worker.js、浏览器依赖和主题包
npm run package:pages    # 构建并打包 Pages 发布 ZIP 到 dist/
npm run check            # 检查主题包与构建产物
npm run test:integration # 本地 D1/R2 集成测试
```

`public/` 是可部署目录；`app/`、`functions/`、`tools/` 为源码和构建工具；`samples/` 包含主题及导入样例。修改源码后需重新构建，勿直接编辑生成的 `_worker.js` 与主题 ZIP。完整文件清单见[项目结构](docs/PROJECT_STRUCTURE.md)。自定义主题格式和限制见[主题开发](docs/THEMING.md)。

## 安全与生产验证

使用强密码并保护 Cloudflare 账号，仅允许可信管理员写作、导入和安装主题。服务端解析导航图标有安全限制，但不构成完整的 DNS rebinding 防护。登录限流、Turnstile 和 WAF 均不能保证抵御所有攻击。图片、外链、翻译及第三方服务可能产生请求和费用。

自动测试和本地模拟不能代替真实环境验证。部署后请实测登录、发文、备份恢复、域名，以及实际启用的 Workers AI、Turnstile、R2 或 GitHub；配置监控、告警并审查 Cloudflare 账单。本项目未声明经过独立安全审计。

## 致谢

- [freedns.me](https://freedns.me)：提供域名服务。
- [Wallhaven](https://wallhaven.cc)：博客网站背景壁纸（[wallhaven-yqkyyx](https://w.wallhaven.cc/full/yq/wallhaven-yqkyyx.jpg)）。
- [Cloudflare](https://www.cloudflare.com)：Pages、D1、R2、Workers AI 与 Turnstile 等基础设施。
- [marked](https://github.com/markedjs/marked)：Markdown 解析。
- [highlight.js](https://github.com/highlightjs/highlight.js)：代码语法高亮。
- [fflate](https://github.com/101arrowz/fflate)：ZIP 压缩与解压。
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator)：二维码生成（作者 Kazuhiko Arase）。
- [esbuild](https://github.com/evanw/esbuild) 与 [Wrangler](https://github.com/cloudflare/workers-sdk)：构建与本地开发工具。
- [Node.js](https://nodejs.org) 与 [GitHub Actions](https://github.com/features/actions)：运行环境与自动化构建/发布。
- 所有使用、反馈与支持这个项目的朋友。

## 参考与许可

[Pages 直接上传](https://developers.cloudflare.com/pages/get-started/direct-upload/) · [Pages Git 集成](https://developers.cloudflare.com/pages/configuration/git-integration/) · [Pages 绑定](https://developers.cloudflare.com/pages/functions/bindings/) · [D1 限制](https://developers.cloudflare.com/d1/platform/limits/) · [Workers AI 定价](https://developers.cloudflare.com/workers-ai/platform/pricing/) · [Turnstile](https://developers.cloudflare.com/turnstile/get-started/)

项目采用 [MIT License](LICENSE)；第三方组件许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

页面切换会优先读取目标页面的已有译文，慢网络下最多等待约 0.8 秒后继续跳转；加载条表示正在处理，并非实际下载百分比。文章和界面仍采用普通多页面导航，浏览器不支持页面过渡时会退回普通跳转。

## 联系与赞助

- **联系开发者**：[alexkunde2001@outlook.com](mailto:alexkunde2001@outlook.com)
- 如果这个项目对你有帮助，欢迎赞助开发者，支持持续维护与更新：

| 网络 | 收款地址 |
| --- | --- |
| Ethereum | `0xab6a74B217D0F1A35c46dcfa5298cE0edB8676dD` |
| Polygon | `0xab6a74B217D0F1A35c46dcfa5298cE0edB8676dD` |
| Bitcoin | `bc1qhn4m5674pkrapty3m9euycf63vvrc25828wdk0` |
| Solana | `37zrfoYkB6RLjmKHdvgHhZmRQs62NCiTq6gnHdPhCGy6` |
| Tron | `TUgimJHWz7bpVF9J8wha7n6QtQD3TsioY1` |

> 转账前请务必核对网络与地址；不同网络的资产不可互转，误转无法找回。
