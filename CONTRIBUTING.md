# Contributing / 贡献指南

Thanks for helping improve the project. Please keep changes focused and do not submit secrets, personal data, untrusted content or generated local state.

## Setup

Use Node 22, then run:

```sh
npm ci
npm test
npm run build
npm run check
npm run test:integration
```

The integration test starts Wrangler with temporary local D1/R2 state; it does not contact a real Cloudflare account. `npm run dev` starts the local Pages emulator. Copy `.dev.vars.example` to `.dev.vars`, set local-only credentials, and never commit the resulting file. Production bindings and secrets are configured in Cloudflare. See [README.md](README.md) or [README.en.md](README.en.md).

## Changes and review

1. Open an issue describing the problem and intended behaviour for nontrivial changes. Discuss breaking data or deployment changes before implementation.
2. Add or update tests and documentation. Preserve backwards compatibility for persisted D1 data and keep post data separate from presentation.
3. Run the commands above, test responsive and dark/light layouts when editing UI, and explain both what was verified and what was not.
4. Open a pull request with a clear summary, risk/rollback notes and screenshots for visual changes. Never include real API keys or private content.

Theme CSS sources live in `samples/themes/<id>/`; the source, `samples/themes/<id>.zip` and `public/assets/themes/<id>.zip` must match. See [docs/THEMING.md](docs/THEMING.md). `public/_worker.js` and browser vendor files are built outputs kept for Direct Upload. After changing dependencies or source, run `npm run build` and commit the resulting files.

Contributions are accepted under the repository's MIT license. Ensure your contribution is yours to submit and third-party material has compatible attribution.
