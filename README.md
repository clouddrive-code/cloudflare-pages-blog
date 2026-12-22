# Personal Blog · Cloudflare Pages + D1

[简体中文](README.zh-CN.md)

[![CI](https://github.com/clouddrive-code/cloudflare-pages-blog/actions/workflows/ci.yml/badge.svg)](https://github.com/clouddrive-code/cloudflare-pages-blog/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## Screenshots

Live demo: [notebook.kz.ci](https://notebook.kz.ci)

![Demo](docs/demo.gif)

| Home (dark) | Home (light) |
| --- | --- |
| ![Home dark](docs/screenshots/home-dark.jpg) | ![Home light](docs/screenshots/home-light.jpg) |
| Blog list | Post page |
| ![Blog list](docs/screenshots/blog-list.jpg) | ![Post page](docs/screenshots/post.jpg) |
| Navigation | Admin dashboard |
| ![Navigation](docs/screenshots/nav.jpg) | ![Admin dashboard](docs/screenshots/admin.jpg) |

[中文](README.md) · [Project structure](docs/PROJECT_STRUCTURE.md) · [Theming](docs/THEMING.md) · [Architecture and data](docs/ARCHITECTURE.md) · [Security](SECURITY.md)

A single-admin personal blog running on Cloudflare Pages, with D1 for articles and site data. Live style demo: [notebook.kz.ci](https://notebook.kz.ci). Publish Markdown from the web dashboard without redeploying for each post. Deploy by direct upload, Git integration, or Wrangler.

## Features

- **Writing:** Markdown editor, drafts, images, tags, search, table of contents, and bulk post deletion.
- **One-click import:** ZIP (Markdown + images), WordPress export XML (WXR), and Hexo / Markdown files (multi-select), parsing titles, dates, tags, categories, and draft state automatically.
- **AI summaries:** generate a post summary with Workers AI from the editor, or automatically on publish when the summary is left empty; falls back to an excerpt when no AI binding is configured. Summaries show on the post list and post page.
- **Pages:** home, blog, links, support, and a moderated guestbook; ten themes, light/dark modes, and configurable background image opacity and blur.
- **Languages:** Chinese and English UI; public posts can be translated with Workers AI and cached in D1. Machine translation has limitations; see [Languages](#languages-and-automatic-translation).
- **Navigation:** a lightweight loading indicator and cached-translation prefetch keep the current page visible while preparing the next; normal browser navigation remains intact.
- **Data:** D1 is required. New uploads default to D1; R2 and GitHub are optional image stores. Post backups and Markdown export are available.
- **SEO:** public post HTML, sitemap, RSS, canonical URLs, and structured data. Post views are a simple count, not unique-visitor analytics.

This is a single-admin project, not a multi-user CMS. Markdown supports raw HTML: import only trusted content. Uploaded image URLs are public, including images in drafts.

## Before deployment

- A Cloudflare account, a Pages project, and a D1 database. **GitHub and R2 are not required.**
- Two different random secrets: an administrator password of at least 16 characters and a session secret of at least 32 characters.
- Translation, the guestbook, R2, and GitHub image storage are optional. Check current Cloudflare plan limits, pricing, usage and alerts.
- `cloudflare-pages-blog-pages.zip` (GitHub Release / Actions artifact, or `npm run package:pages`) is the ready-to-upload deployment package. This repository contains source code, documentation and examples. **Do not upload a source ZIP as the deployment package.**

> When upgrading, back up the existing D1 database and external images first. Keep the existing D1, Secrets, AI, Turnstile and image-storage bindings. The deployment package contains no online data and does not automatically import example posts.

## 1. Direct upload in the Cloudflare dashboard

1. Under **Storage & databases → D1**, create a database such as `my-blog-db`. The app creates its tables on the first API request; manually applying `schema.sql` is not required.
2. Under **Workers & Pages → Create application → Pages → Direct Upload / Drag and drop**, create a Pages project and upload `cloudflare-pages-blog-pages.zip`. Its root must contain `index.html` and `_worker.js`; alternatively upload the extracted contents. Dashboard labels may change.
3. In the project's **Settings → Bindings**, add a D1 binding to Production named exactly **`DB`**, selecting the database. For a new project, set the Pages Functions compatibility date to `2025-04-01`. Do not downgrade an existing compatibility date without testing.
4. Under **Settings → Variables and Secrets**, add to Production:

   | Name | Type | Purpose |
   | --- | --- | --- |
   | `ADMIN_PASSWORD` | Secret | Administrator password, at least 16 characters |
   | `SESSION_SECRET` | Secret | Different random session-signing secret, at least 32 characters |

5. Redeploy from **Deployments** after saving. If the dashboard does not offer redeployment, upload the same deployment package again. An error before configuring D1 is expected; check again after redeploying.
6. Visit `https://YOUR_PROJECT.pages.dev/api/me`; while logged out it should return `{"admin":false}`. Open `/admin/`, sign in with `ADMIN_PASSWORD`, and configure the site.
7. Optionally add a domain under **Custom domains**. Once HTTPS is active, set the preferred HTTPS root origin in the admin, for example `https://example.com`. The app does not automatically redirect other domains to it.

Production and Preview bindings and variables are configured separately. Use a separate Preview D1 database and test secrets to avoid changing production data. Redeploy after changing bindings or secrets. Dashboard uploads do not compile the source `functions/` folder: the project bundles the server into `public/_worker.js`.

## 2. Git integration or Wrangler

### GitHub / GitLab builds

1. Use this repository (its root contains `.node-version`, `package.json`, `app/`, `tools/`, and `public/`). Never commit `.dev.vars`, database files, or secrets.
2. Create a new **Pages → Connect to Git** project in Cloudflare, select the repository and production branch, then configure:

   | Setting | Value |
   | --- | --- |
   | Framework preset | None |
   | Build command | `npm ci && npm run build` |
   | Output directory | `public` |
   | Node.js | 22, specified by `.node-version`; set `NODE_VERSION=22` if needed |

3. After the first deployment, configure `DB` and the two Secrets as in [direct upload](#1-direct-upload-in-the-cloudflare-dashboard), add any optional bindings, and redeploy. Later pushes to the production branch trigger builds; publishing in the admin does not require a Git push.

A Pages Direct Upload project cannot be converted in place to Git integration, or vice versa. Create a new project to migrate, back up first, and bind or migrate data carefully. Do not delete the old project or database until the new site has been verified.

### Wrangler

Use Node.js 22 in the project root. Create the Pages project and configure its bindings and secrets in Cloudflare first:

```bash
npm ci
npm test
npx wrangler login
npm run deploy -- --project-name YOUR_PAGES_PROJECT --branch YOUR_PRODUCTION_BRANCH
```

The command builds and deploys `public/`. The branch must match the Pages production branch, otherwise it may create a Preview deployment. This project does not include a Wrangler configuration file by default; production bindings are managed in the dashboard. Introducing `wrangler.toml` or `wrangler.jsonc` can change the configuration source; review Cloudflare's rules first. An optional GitHub Actions deploy workflow is included; avoid enabling duplicate automatic deployments.

## 3. Set up and publish

1. Open `/admin/`. Under Settings, configure the site title, introduction, and canonical origin. Under Appearance, choose a theme, background image, opacity, and blur. The bundled Quiet Journal theme uses a narrow reading column and a date-led article list.
2. Under Posts, choose New post or use the quick-post form. The first line of a quick post becomes its title. Add Markdown, tags, and images; publishing writes to D1 without redeployment.
3. To import posts, use One-click import. It accepts a ZIP (`.md` / `.markdown` plus relative image references; frontmatter: `title`, `slug`, `date`, `tags`, `summary`, `cover`, `draft`), a WordPress export XML (WXR, including categories/tags/draft state; attachments and revisions are skipped), or multiple Hexo / Markdown files (frontmatter: `categories`, `abbrlink`).
4. Under Links, add sites individually or paste up to 100 lines of `Name | URL | Category | Description`, or one URL per line. Under Settings, enter support networks and receiving addresses.

**Import limits and risks**

- A normal Markdown ZIP is limited to 5 MB compressed, 20 files, 1 MB per extracted file, and 10 MB extracted total. Images must be PNG, JPEG, GIF, or WebP, up to 500 KB each.
- **Ordinary import overwrites posts with matching slugs.** Back up and inspect slugs first. An interrupted import can leave partial posts or images; inspect the result before retrying.
- Separately supplied article ZIPs are not imported automatically. Deleting a post does not automatically delete its images.
- External images remain external and depend on the third party. Link favicons are discovered from the target site with fallback candidates; hotlink blocking, dynamic icons and borders embedded in an image can prevent the desired result. A public HTTPS icon can be entered manually.

## Languages and automatic translation

The initial language follows the browser; a visitor can switch it in the navigation, with the choice saved in that browser. Add a Workers AI binding named **`AI`** and redeploy. When a public post is published or updated, or a ZIP imported, the app attempts background translation and stores translated fragments in D1. Visitors first read cached translations; older or uncached content can be translated on demand.

- Optional variable `AI_DAILY_LIMIT` is 1–1000, default **100 model calls per UTC day**. It is not a spending cap. Long text can use multiple calls, and concurrent requests can duplicate calls.
- Background translation is not a durable queue. Long posts, bulk imports, execution limits, service errors, or exhausted quotas can leave translations incomplete. Original text remains when AI is unavailable; existing cache remains usable. Check logs and usage. Immediate complete translation and zero wait on refresh are not guaranteed.
- Public text is sent to Cloudflare Workers AI. Drafts, guest messages, and private admin settings are not sent. Code blocks are not translated; complex markup, long text, and mixed languages can remain unchanged. Review machine translations.
- Website names on Links, custom support introductions, network names, and receiving addresses remain as written. Fixed UI controls and messages still change language. Languages share one URL; there are no separate language URLs or hreflang, so independent indexing is not guaranteed.

## Guestbook (optional)

1. Create a production Turnstile widget in Cloudflare and allow the `pages.dev` and custom domains you use.
2. Add `TURNSTILE_SITE_KEY` as a variable and `TURNSTILE_SECRET_KEY` as an encrypted Secret to Pages; save and redeploy. Do not use test keys in production.
3. Submit a test message at `/guestbook` and approve it in the admin. Submissions are disabled if Turnstile is unconfigured or validation fails.

Limits are two successful submissions per rolling second site-wide, one per IP per 60 seconds, 200 per rolling 24 hours site-wide, and 100 pending. Visitors behind the same NAT share an IP limit. These controls cannot prevent all attacks or costs; configure Cloudflare WAF, monitor usage, and set alerts.

## Image storage (optional)

In Admin → Settings → Image storage, choose where **new uploads** go. Switching does not migrate existing images. D1 remains required for posts, settings, themes, messages, translations, and image-location records.

| Provider | Setup | Notes |
| --- | --- | --- |
| D1 | Default; no extra binding | Images use D1 capacity; monitor storage and cost. |
| R2 | Create a bucket, bind it as `MEDIA_BUCKET`, redeploy, and select R2 in the admin | Images are served through `/media/<id>`; the bucket need not be public. Do not replace the original bucket or delete referenced objects. |
| GitHub | Set `GITHUB_MEDIA_REPO` (`owner/repo`) and `GITHUB_MEDIA_BRANCH`. Store a repository-scoped token with Contents read/write as Secret `GITHUB_MEDIA_TOKEN`; redeploy and select GitHub | Prefer a dedicated image repository and an existing branch. Each upload creates a commit. Rate limits, branch protection or token expiry can affect writes and old image reads. |

All uploaded images are publicly accessible through site URLs, including images in drafts or private GitHub repositories. Do not upload sensitive images. External storage and D1 writes are not a distributed transaction; failures can leave orphaned objects. Back up D1 and external storage separately and verify old image access after changing configuration.

## Backup, restore, and updates

- **Whole site:** use Cloudflare's D1 backup procedures, back up R2 / GitHub images separately, and preserve deployment configuration and Secrets. Test recovery regularly.
- **Full post backup ZIP:** includes posts, drafts, registered uploaded images, and translation cache. It **does not include** site/background settings, links, guestbook, themes, secrets, or third-party external images. It contains drafts: protect it.
- **Restore:** back up the destination D1, pause writes, and restore only trusted archives. Matching post slugs and existing translation keys are skipped; image IDs with conflicting content reject the restore. Images are restored to D1. Verify results. Export is not a point-in-time snapshot. The approximate limit is 40 MiB and 4,000 combined posts, images, and translation entries; platform limits may be lower.
- **Markdown ZIP:** for portability and reading, not lossless restoration. Ordinary import has its own file and size limits.
- **Upgrade:** upload the new deployment package or push source changes, retaining the existing production `DB`, required storage bindings, and secrets. Back up first. Publishing or changing settings in the admin does not require redeployment.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Missing D1 | The binding name must be `DB`, in the correct Production / Preview environment; redeploy after saving. |
| Cannot sign in | Check both Secret names, lengths and environment. Repeated failures may trigger a 15-minute limit. Changing `SESSION_SECRET` invalidates existing sessions; changing only the password does not immediately log them out. |
| Translation missing or original text shown | Check the `AI` binding, redeployment, Workers AI usage and logs; background translation may be incomplete or the quota exhausted. |
| Guestbook submission fails | Check the Turnstile allowed domains, Site Key, Secret Key, environment, redeployment and rate limits. |
| Images missing | Check the original D1, R2 bucket, or GitHub repository, branch and token. Switching the new-upload provider does not move old images. |
| A post was overwritten on import | Ordinary imports overwrite matching slugs. Restore from a previously prepared D1 backup; inspect slugs before importing. |

## Automatic Pages release package

The GitHub Actions workflow `.github/workflows/release-pages.yml` runs on pushes to `main`, manual dispatch, and `v*` tags: install locked dependencies, run unit tests, build `public/` (including `_worker.js`, browser libraries and the ten theme packages), verify integrity, then package `cloudflare-pages-blog-pages.zip` with a SHA-256 checksum file. Pushes to `main` keep the package as a workflow artifact for 30 days; `v*` tags also publish it to GitHub Releases for direct-upload deployment. Local equivalent:

```bash
npm ci
npm run package:pages   # writes dist/cloudflare-pages-blog-pages.zip
```

This workflow only packages; it does not deploy. For automatic deployment choose either Cloudflare Pages Git integration or the optional `.github/workflows/pages-deploy.yml` (repository variables and Cloudflare secrets required; see its comments), not both. See [Project structure](docs/PROJECT_STRUCTURE.md) for the full file list.

## Local development

```bash
npm ci
cp .dev.vars.example .dev.vars
# Edit .dev.vars and use local test secrets only
npm run dev
```

Open `http://localhost:8788/admin/`. Local D1 is independent of production. On Windows, copy `.dev.vars.example` manually. Do not commit `.dev.vars`.

```bash
npm test                 # unit tests
npm run build            # generate public/_worker.js, browser dependencies and theme packages
npm run package:pages    # build and package the Pages release ZIP into dist/
npm run check            # verify theme packages and build artifacts
npm run test:integration # isolated local D1/R2 integration test
```

`public/` is the deployable directory. `app/`, `functions/`, and `tools/` contain source and build tools; `samples/` contains optional import and theme examples. Rebuild after source changes; do not edit generated `_worker.js` or theme ZIPs directly. See [Project structure](docs/PROJECT_STRUCTURE.md) for the full file list. See [Theming](docs/THEMING.md) for the custom theme format and restrictions.

## Security and production verification

Use strong passwords and protect the Cloudflare account. Only trusted administrators should write, import, or install themes. Server-side favicon discovery has restrictions but is not complete DNS-rebinding protection. Login limits, Turnstile, and WAF do not guarantee protection from all attacks. Images, external URLs, AI and third-party services can incur requests and costs.

Automated tests and local emulators do not replace production verification. After deployment, test sign-in, publishing, backup/restore, domains and any enabled Workers AI, Turnstile, R2 or GitHub integration. Configure monitoring and alerts and review billing. The project does not claim an independent security audit.

## Acknowledgements

- [freedns.me](https://freedns.me) for providing the domain service.
- [Wallhaven](https://wallhaven.cc) for the blog background wallpaper ([wallhaven-yqkyyx](https://w.wallhaven.cc/full/yq/wallhaven-yqkyyx.jpg)).
- [Cloudflare](https://www.cloudflare.com) for Pages, D1, R2, Workers AI and Turnstile infrastructure.
- [marked](https://github.com/markedjs/marked) for Markdown parsing.
- [highlight.js](https://github.com/highlightjs/highlight.js) for syntax highlighting.
- [fflate](https://github.com/101arrowz/fflate) for ZIP compression.
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase for QR code generation.
- [esbuild](https://github.com/evanw/esbuild) and [Wrangler](https://github.com/cloudflare/workers-sdk) for build and local development tooling.
- [Node.js](https://nodejs.org) and [GitHub Actions](https://github.com/features/actions) for the runtime and automated builds/releases.
- Everyone who uses, reports issues for, and supports this project.

## References and license

[Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) · [Pages Git integration](https://developers.cloudflare.com/pages/configuration/git-integration/) · [Pages bindings](https://developers.cloudflare.com/pages/functions/bindings/) · [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) · [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) · [Turnstile](https://developers.cloudflare.com/turnstile/get-started/)

[MIT License](LICENSE). Third-party licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Navigation looks up existing translations for the destination, waiting at most about 0.8 seconds before continuing on a slow connection. The loading bar is an activity indicator, not a download percentage. The site remains multi-page; browsers without view transitions fall back to normal navigation.

## Contact & Support

- **Contact the developer**: [alexkunde2001@outlook.com](mailto:alexkunde2001@outlook.com)
- If this project helps you, consider sponsoring the developer to support ongoing maintenance:

| Network | Address |
| --- | --- |
| Ethereum | `0xab6a74B217D0F1A35c46dcfa5298cE0edB8676dD` |
| Polygon | `0xab6a74B217D0F1A35c46dcfa5298cE0edB8676dD` |
| Bitcoin | `bc1qhn4m5674pkrapty3m9euycf63vvrc25828wdk0` |
| Solana | `37zrfoYkB6RLjmKHdvgHhZmRQs62NCiTq6gnHdPhCGy6` |
| Tron | `TUgimJHWz7bpVF9J8wha7n6QtQD3TsioY1` |

> Always double-check the network and address before sending; assets sent on the wrong network cannot be recovered.

## One-click deploy

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/clouddrive-code/cloudflare-pages-blog)

Cloudflare copies this repository to your GitHub account, provisions the D1 database and R2 bucket, prompts for the admin password and session secret (Turnstile is optional), then builds and deploys. Add your own domain in the Cloudflare dashboard afterwards. The Pages Direct Upload / Git integration options below also remain available.
