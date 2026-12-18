# SvelteFrame

SvelteFrame is a site framework built on [SvelteKit](https://svelte.dev/docs/kit)
that adds a complete content-management layer to a SvelteKit project:

- **Visual editor** — edit pages and components in the browser, with
  click-to-source mapping, prop/style inspectors, CKEditor rich text,
  media library, and AI-assisted voice editing (OpenRouter).
- **User portal & accounts** — registration with email verification,
  password and passkey (WebAuthn) sign-in, device tokens, encrypted
  user profiles, and admin key management with DNS/GitHub fingerprint
  verification.
- **ACL-based access control** — per-path read/write/admin permissions
  guarding routes, editor features, protected file sharing, and SSO
  between registered sites.
- **Site plumbing** — first-run setup wizard, templated email
  (SMTP / Brevo / Microsoft Graph), cron jobs, mobile capture sessions
  (photo/signature/ID from a phone via QR code), and an API explorer.

Editor-only markup is compiled in **only for editing builds**: the
`data-sp-id` / `data-sp-file` attributes the editor uses to map clicks
back to source files are injected by a Svelte preprocessor that is
enabled for `vite dev` and disabled for production builds, so shipped
HTML stays clean. See `DEVELOPMENT.svelteframe.md` for details.

## Quick start

Requires [Bun](https://bun.sh) (Node 20+ with npm also works; scripts
below use Bun).

```sh
bun install
bun run dev
```

No `.env` editing is needed for a first run. SvelteFrame opens the setup
wizard at `/svelteframe/setup` (it generates a `0-SvelteFrame-Admin.confirm`
file in the project root; upload it to prove you run the server). The
wizard writes your configuration, creates and verifies the admin account,
and takes you straight to creating your admin passkey — then sign in at
`/svelteframe/auth/login` and open the portal at `/svelteframe/portal`
or the editor at `/svelteframe`.

Two integrations are optional until you configure them, so a first run
needs no third-party accounts:

- **Bot protection (Cloudflare Turnstile)** — leave both keys blank to
  run without it (registration still gets honeypot + rate-limit
  protection). Add both keys in Setup → Security & Licensing before
  going public; `SVELTEFRAME_REQUIRE_TURNSTILE=1` fails closed if keys
  go missing.
- **Email** — choose SMTP, Brevo, or Microsoft Graph in Setup → Email
  Delivery Method (with a test-send button), or pick "No email
  provider" and verification links print to the server console.

The portal shows a setup-health banner to admins while either is
unconfigured.

Runtime state (users, sessions, keys, uploads, logs) is stored as JSON
files under `data/` — back that directory up, and never commit it.

## Production

```sh
bun run build
bun build/index.js     # serves on $PORT (default 3000)
```

or with Docker:

```sh
docker build -t svelteframe .
docker run -p 3000:3000 --env-file .env -v svelteframe-data:/app/data svelteframe
```

Production builds are compiled sites: the visual editor needs source
files, so editing happens against a dev (`bun run dev`) instance, and
the compiled build is what you deploy. Set `ORIGIN` to your public URL
and keep `data/` on persistent storage. The build always runs with
`NODE_ENV=production`, even if your `.env` says `development` for local
editing — a development-mode server bundle paired with the production
client bundle breaks hydration.

### Live site editing (experimental)

If the `src/` tree is present alongside the production build, set
`SVELTEFRAME_LIVE_EDIT=1` to serve editor-modified pages from source:
saves are recorded in `data/modified-routes.json`, requests for a
modified page (or any page, after a shared component/layout edit) are
rerouted to a source-compiled rendering, and everything else serves
from the compiled build. `DELETE /svelteframe/api/live-registry?path=<sourcePath>`
(admin/editor) reverts a file to the built version. Phase 1 limits:
live pages render client-side with empty `data`; `+page.server.ts`,
layouts' server loads, and form actions are not executed live and
still need a rebuild. Only enable this where editors are trusted —
live rendering serves compiled source modules to visitors.

With `SVELTEFRAME_LIVE_GIT_PUSH=1` (and the site running from a git
checkout with push credentials), saves are also committed and pushed
in the background — debounced (`SVELTEFRAME_LIVE_GIT_DEBOUNCE_MS`,
default 15000) so bursts of edits become one commit — triggering CI
(e.g. GitHub Actions) to rebuild and redeploy the compiled site. Only
edited `src/` files are staged. Sync status is at
`GET /svelteframe/api/live-registry`. If the checkout has no working
upstream/credentials, the editor offers a setup walkthrough on first
save: set the repository address, generate a dedicated SSH deploy
key (stored in `data/ssh/`, git configured to use it), copy the
public key into GitHub's Deploy keys page (linked, with write
access), then test/publish from the same dialog.

## Integrating into an existing SvelteKit project

SvelteFrame lives under `src/routes/svelteframe/` plus a small host
scaffolding (`src/hooks.server.ts`, `src/lib/authExceptions.ts`,
`src/lib/portal-actions/`, and a few support modules under `src/lib/`).
The setup wizard's integration step can copy that scaffolding into a
target project, and `/svelteframe/pushupdate` can sync a standalone
copy of the framework. `DEVELOPMENT.svelteframe.md` documents the
extension points (portal actions, auth exceptions, public components,
templates, and the HTTP APIs).

## Configuration

All configuration is via environment variables; `.env.example` lists
every key with notes. The essentials:

| Variable | Purpose |
| --- | --- |
| `PUBLIC_APP_NAME`, `PUBLIC_SITE_URL` | Site name/URL shown in the UI and emails |
| `ADMINUSER` | Username of the first admin account |
| `ORIGIN`, `RPID` | Public origin and WebAuthn relying-party ID |
| `PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile bot protection |
| `MAIL_*` / `BREVO_*` / `MSGRAPH_*` | Outgoing email (pick one transport) |
| `OPENROUTER_API_KEY` | AI voice editing (optional) |
| `SVELTEFRAME_GH_TOKEN`, `SVELTEFRAME_GITHUB_REPO` | Content-edit pull requests (optional) |
| `SVELTEFRAME_EDITOR_ATTRS` | Force editor attributes on (`1`) or off (`0`) |
| `SVELTEFRAME_CSP_ORIGINS` | Extra origins to allow in the Content Security Policy |

## Security notes

- Admin public keys are only *trusted* after their fingerprints match
  DNS TXT records (`_adminkeys.<your-domain>`) or an optional GitHub
  keystore (`PUBLIC_GITHUB_KEYSTORE_URL`). The key registry endpoints
  under `/api/crypto/` therefore accept registrations that remain
  untrusted until verified out-of-band.
- Mobile capture sessions are reachable anonymously by design (a phone
  scans a QR code); session codes are unguessable and short-lived.
- The setup wizard is protected by a confirmation file
  (`0-*.confirm`) that must exist on the server before setup changes
  are accepted.

## Documentation

- `README.svelteframe.md` — framework overview and feature notes.
- `DEVELOPMENT.svelteframe.md` — development and extension guide.
- `THIRD-PARTY-NOTICES.md` — bundled third-party components.

## License

SvelteFrame is free software: you can redistribute it and/or modify it
under the terms of the GNU General Public License as published by the
Free Software Foundation, either version 3 of the License, or (at your
option) any later version. See the `LICENSE` file for the full text.

Third-party components retain their own licenses (see
`THIRD-PARTY-NOTICES.md` and `package.json`).
