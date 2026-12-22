# Changelog

## Unreleased

- Added AI post summaries via Workers AI: one-click generation in the editor, optional auto-generation on publish when the summary is empty (`AI_SUMMARY_AUTO=1` forces it server-side), graceful excerpt fallback without an AI binding, shared daily AI budget with translation. Summaries now also display on the post page.
- Added one-click import from WordPress export XML (WXR) and Hexo / Markdown files (multi-select, `categories`/`abbrlink` frontmatter), alongside the existing ZIP import; import reports imported/skipped counts.
- Added an animated demo GIF (`docs/demo.gif`) to both READMEs.

- Thanked freedns.me in the README acknowledgements for providing the domain service.

- Organized the repository as `cloudflare-pages-blog`: added a project-structure/file-list document, generated theme and demo ZIP packages from source during build (no duplicate binaries in Git), and added a GitHub Actions workflow that automatically builds the Cloudflare Pages release ZIP (artifact on `main`, GitHub Release on `v*` tags).

- Added navigation loading feedback and bounded prefetch of saved translations while keeping normal browser navigation.

- Added the Quiet Journal theme, with a compact profile and date-led home list.

- Added article-card reading insets and narrow-screen layouts across themes.
- Kept user-provided sponsor content and link names in their original languages.
- Attempted translation on publication/import and batch-loaded stored translations before initial display.
- Added background blur and improved background contrast, favicon fallback and support QR presentation.
- Redesigned nine themes with distinct layouts and responsive light/dark styles.
- Added MIT licensing, third-party notices, project documentation, CI and local D1/R2 integration checks.
- Refreshed pinned dependencies and made browser assets reproducible.
