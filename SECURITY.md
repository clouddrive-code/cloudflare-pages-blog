# Security policy / 安全政策

## Reporting a vulnerability

Do not put credentials, private content, exploit details or a live exploit in a public issue. Use GitHub's **Report a vulnerability** / private vulnerability reporting if the repository owner enables it; otherwise contact the repository owner privately through a verified channel. The owner should enable private vulnerability reporting before opening the repository to the public. There is no promised response SLA or security team unless the repository owner explicitly establishes one.

## Trust boundaries and deployment

This is a single-administrator application, not a multi-tenant publishing service. Use a strong unique `ADMIN_PASSWORD`, a separate high-entropy `SESSION_SECRET`, HTTPS and Cloudflare account MFA. Secrets belong in Pages Secrets, never in commits, issue reports, screenshots or ZIPs. Rotating `SESSION_SECRET` invalidates existing sessions. Add WAF/Access restrictions as appropriate, monitor usage and take regular D1 plus external-media backups.

Only import trusted Markdown, backups and CSS themes. Markdown supports HTML and is not a sandbox: malicious markup may execute in visitors' browsers. Themes can visually mislead. Uploaded images (including images in drafts) are public to anyone who has their URL, even when stored in a private GitHub repository. Do not publish confidential content. Guestbook submissions require Turnstile, are moderated and rate-limited, but these controls do not guarantee zero abuse or cost.

The favicon resolver fetches URLs stored by the admin; host checks and limits reduce risk but do not guarantee protection against DNS rebinding. Restrict administrative access and avoid untrusted URLs. Public text may be sent to Cloudflare Workers AI for translation; guestbook text and drafts are not sent. See the README for retention and privacy limits.

D1 and external storage writes are not atomic across services. Backups have size and item limits; test restores and separately back up R2/GitHub. Supported versions and security-update policy should be set by the repository owner before announcing a production service. Real Cloudflare and GitHub production deployment is not verified by the included local tests.
