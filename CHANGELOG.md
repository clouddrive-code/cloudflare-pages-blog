# Changelog

## Unreleased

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
