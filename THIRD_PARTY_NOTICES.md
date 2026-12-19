# Third-party notices

The project is MIT licensed; third-party components retain their own licenses. The build bundles these production libraries:

- [marked](https://github.com/markedjs/marked), MIT; see `licenses/marked-LICENSE.md`.
- [highlight.js](https://github.com/highlightjs/highlight.js), BSD-3-Clause; see `licenses/highlight.js-LICENSE`. Its GitHub color themes are distributed by highlight.js.
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), MIT, copyright Kazuhiko Arase; see `licenses/qrcode-generator-LICENSE`. QR Code is a registered trademark of DENSO WAVE INCORPORATED.
- [fflate](https://github.com/101arrowz/fflate), MIT; see `licenses/fflate-LICENSE`.

Versions are pinned in `package-lock.json`. The build also uses development tools (including esbuild and Wrangler) and their transitive dependencies; inspect their packages and lockfile for complete notices. Copies of the four production notices and the project license are included in `public/licenses/` for direct-upload distribution. No trademark rights are granted by these notices.
