# Theme development / 主题开发

## Use a bundled theme

In the admin choose **Appearance**, then **Install & activate** for one of the bundled themes. The nine redesigned themes use version-2 names so old installed themes remain untouched; Quiet Journal is a separate tenth theme. Choosing an earlier installed theme still loads its earlier CSS. Remove old themes only after switching away from them. Themes change presentation only; they do not change post records.

The collection `samples/themes/` contains ten editable source folders (`theme.json` + `theme.css`); these folders are the source of truth. `npm run build` generates the matching ZIPs in `samples/themes/` and the deployable catalog ZIPs in `public/assets/themes/` (both git-ignored), and `npm run check` verifies the generated ZIPs match each source. To edit a theme, change its source folder and rebuild; do not edit ZIPs by hand. Keep the catalog names in `public/admin/admin.js` consistent.

## Contract

```json
{"version": 1, "name": "My trusted theme"}
```

Package only `theme.json` and UTF-8 `theme.css` at ZIP root, then upload in Appearance → Install custom theme ZIP. `version: 1` is the **package format**, not the version of a visual design. The stylesheet loads after base styles on public pages only. Site-wide visual adaptation rules load after the selected theme, so background contrast and responsive card spacing remain consistent, including for installed themes. It can use page classes and design variables such as `--bg`, `--surface`, `--text`, `--muted`, `--accent`, `--font`, and `--serif`. See existing themes for responsive grid, typography and light/dark examples.

For security, the installer rejects CSS backslashes, `url()` and @ rules other than `@media`, `@supports`, `@keyframes` and `@container`. Package limit 128 KiB; individual files 64 KiB. Images and fonts are not included. Use the separate site background setting or D1/R2/GitHub media for assets. CSS is not a sandbox: install only trusted themes. Avoid hiding functional controls or essential content, and test long user-generated content, image covers, focus, mobile, desktop, light/dark and reduced motion.

No CSS theme is a separate HTML template: all themes share page markup, content and feature behaviour. Some themes hide auto-generated placeholder artwork for a text-first layout, but retain actual article cover images. Test across the homepage, article list, article detail, navigation, support and guestbook before release.
