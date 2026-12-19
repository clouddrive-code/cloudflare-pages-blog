# Architecture / 架构说明

## Boundaries

The deployable directory is `public/`. `tools/build.mjs` bundles `tools/worker-entry.js` into the Pages advanced-mode `_worker.js` and builds browser libraries from pinned dependencies. The Worker serves APIs, SEO pages, media, sitemap and RSS; other assets are served by the Pages asset binding. Do not upload the source ZIP as the deployable directory.

D1 is required for posts and rendered HTML, metadata, settings, theme records, guestbook, translation cache and image location records. Images default to D1; new uploads may instead go to a bound R2 bucket or a GitHub repository. `/media/<id>` resolves the original backend. Switching provider does not migrate earlier images. Database, R2, GitHub and AI are independent services; cross-service writes are not transactional. See README for setup and recovery.

Public HTML uses the existing page structure and CSS themes. Theme CSS is fetched from `/api/theme.css`; theme installation and activation do not modify article data. Theme bundles must not contain arbitrary scripts or external resources; trusted CSS can still change what visitors see. The admin uses its own CSS and is not themed by public themes.

The UI is localised in the browser. Published content translation is attempted in the background on publish/import and via a limited Worker AI endpoint on demand; translated fragments are cached in D1 and read in batches. Background work is best-effort, not a durable queue. Cache entries persist in D1 until manually removed or the database is lost. A changed source text or model can need a new translation. Drafts and guestbook messages are excluded from AI. The current single-URL language switching is not independent-language SEO.

## Security and operations

See [SECURITY.md](../SECURITY.md) for trust boundaries. Only authenticated administrators may alter content, import, restore or manage themes. Mutations check Origin. Session cookies are signed; login and guestbook have rate-limiting, while Turnstile is required for guestbook submission. These are not guarantees against high-volume traffic or billing. Images are public, even those referenced by drafts. Markdown supports raw HTML; only trusted administrators and imports are appropriate.

Backups include all posts, uploaded media accessible at export time and translation cache, subject to 40 MiB / 4000-item and platform limits. Restore skips existing slugs and writes recovered image bytes to D1. Site settings, links, themes, guestbook, secrets, external URL image files and budgets are not in the article backup. Always separately back up D1, external stores and configuration; verify restores.

Schema creation is performed at API startup with additive `CREATE ... IF NOT EXISTS` statements in `app/db.js`. Treat `schema.sql` as a reference, not a general migration framework; schema changes need explicit, tested backward-compatible migrations. Keep `DB` bound to the existing database during upgrades. Test in a separate Preview environment and have a rollback/backup plan.

## Scope

This is a personal single-admin application. It does not claim a security audit, multi-user isolation, distributed transactional writes, reliable globally unique analytics, complete translation or automatic multilingual SEO. Local tests cannot prove production Cloudflare/GitHub integrations, costs, availability or security. Do not store regulated or highly sensitive data.
