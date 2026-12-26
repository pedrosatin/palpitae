# Palpitae

Free football prediction pools for groups of friends. Sign in with Google, invite people with a code or a link, predict each match and follow the group's leaderboard live.

**[Play at palpitae.com.br](https://palpitae.com.br)**, on a phone or a computer, with nothing to install. The interface is in Brazilian Portuguese.

<p>
  <img src="web/public/screenshots/palpites.png" alt="Predictions screen with the score of each match in the round" width="32%" align="top">
  <img src="web/public/screenshots/ranking.png" alt="Group leaderboard with round points, total and exact scores" width="32%" align="top">
  <img src="web/public/screenshots/grupos.png" alt="List of the user's groups" width="32%" align="top">
</p>

Names and scores in the screenshots are fictional.

- **Three competitions.** Brasileirão Série A, the Champions League and the Premier League. Each group follows one of them.
- **Scoring that rewards precision.** An exact score is worth 3 points and the right result is worth 1. The group's admin can change those values when creating it.
- **A leaderboard that moves during the match.** It updates while games are being played.
- **Private groups.** Anyone can create one, and friends join with the invite code or link.
- **No money involved.** Palpitae is not a betting site: nobody deposits, wagers or gets paid through the app.

## Run it locally

You need Node.js 24 or newer. The web app and the API are separate packages:

```bash
git clone https://github.com/pedrosatin/palpitae.git
cd palpitae/web && npm install && npm run dev
```

The API also needs a local D1 database and Google OAuth credentials, described below.

> [!IMPORTANT]
> Inside `api/`, always pass `--config ./wrangler.toml` to Wrangler. The npm scripts already do.

<details>
<summary>API: local database, secrets and commands</summary>

- [Node.js](https://nodejs.org/) 24+
- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/): installed by `npm install` in `api/`, run it with `npx wrangler`
- A Cloudflare account (`npx wrangler login`)

The `--config` flag is there for a reason. Wrangler looks for `wrangler.json` and `wrangler.jsonc` in every parent directory before it accepts a `wrangler.toml`. Until November 2026 a root `wrangler.jsonc` won over `api/wrangler.toml` and sent secrets to a stray `palpitae-web` Worker. That file is gone, but the flag stays so a config file recreated above `api/` cannot redirect commands again. The npm scripts (`dev`, `dev:cron`, `deploy`) already pass the flag.

#### First-time setup

```bash
cd api
npm install

# 1. Create the D1 database and copy the database_id into wrangler.toml
npx wrangler d1 create palpitae --config ./wrangler.toml

# 2. Apply the schema migrations locally
npx wrangler d1 migrations apply palpitae --local --config ./wrangler.toml

# 3. Set up local secrets (Wrangler uses .dev.vars instead of .env — see note below)
cp .dev.vars.example .dev.vars
# Edit .dev.vars with your Google OAuth credentials and a JWT secret
```

> **Why `.dev.vars` and not `.env`?**
> Cloudflare Workers have no `process.env`. Environment values are injected as *bindings* (accessible via `env.JWT_SECRET` in handler code). Wrangler reads `.dev.vars` locally to simulate those bindings during `npm run dev`. Production secrets are set via `npx wrangler secret put <KEY> --config ./wrangler.toml` and never stored in files.

#### Running

```bash
# Start local dev server (http://localhost:8787)
npm run dev

# Run tests
npm test

# Type-check
npm run typecheck
```

</details>

<details>
<summary>API: deployment and migrations</summary>

A push to `main` that touches `api/` deploys through `.github/workflows/deploy-api.yml`: it applies the D1 migrations first and publishes the Worker after. If the publish fails, the previous Worker keeps running on the new schema, so every migration must follow the expand/contract rule in [docs/operations/migrations.md](docs/operations/migrations.md).

Manual steps, from `api/`:

```bash
# Set production secrets (one-time, stored encrypted in Cloudflare)
npx wrangler secret put JWT_SECRET --config ./wrangler.toml
npx wrangler secret put GOOGLE_CLIENT_ID --config ./wrangler.toml
npx wrangler secret put GOOGLE_CLIENT_SECRET --config ./wrangler.toml

# Apply migrations to production D1
npx wrangler d1 migrations apply palpitae --remote --config ./wrangler.toml

# Deploy the Worker
npm run deploy
```

</details>

<details>
<summary>Web: tests, build and deployment</summary>

```bash
# From web/
# Start local dev server
npm run dev

# Run tests
npm test

# Type-check
npm run type-check
```

Deploy Web (`.github/workflows/deploy-web.yml`) runs the web type check, tests, build and `csp:verify` whenever a pull request or a push to `main` touches `web/` or the workflow itself; run it by hand from the Actions tab to check the web without deploying. CI runs lint across the repository, the API checks and the `scripts/` tests. The web imports no code or configuration from the root or the API, so changes to the root `package.json` or lockfile only go through CI.

In a pull request, the Test job runs only the web tests that import a changed file, plus the tests that read files outside the import graph (`?raw`, `node:fs`). A change to a file listed in `forceRerunTriggers` (`web/vite.config.ts`), such as the lockfile, the test setup, `scripts/test-changed.sh` or the workflow, runs the whole suite; a renamed file counts under both its old and new path. A push to `main` always runs the whole suite. To run the same selection locally against `main` (it compares commits up to `HEAD`, so uncommitted changes are left out):

```bash
bash scripts/test-changed.sh origin/main
```

#### Building and deploying

```bash
# Builds the client bundle, an SSR bundle for prerendering, and prerenders
# static routes into dist/
npm run build
```

The `dist/` output, together with the Pages functions under `web/functions/`,
is deployed to Cloudflare Pages via Wrangler.

The optional [TBBC feedback pilot](docs/feedback.md) asks about saving predictions.
Set the public build variable `VITE_TBBC_SITE_KEY` to enable it; leaving it empty
disables the prompt and feedback requests. The GitHub Actions build reads the
repository variable of the same name.

</details>

<details>
<summary>Stack and repository layout</summary>

The API runs on [Cloudflare Workers](https://developers.cloudflare.com/workers/)
with [Hono](https://hono.dev/), backed by [D1](https://developers.cloudflare.com/d1/)
(SQLite) and scheduled crons that handle fixture discovery, live-match polling,
scoring, and round reminder emails. The web app is [React](https://react.dev/)
and [React Router](https://reactrouter.com/) on [Vite](https://vitejs.dev/),
deployed to Cloudflare Pages with server-rendered prerendering.

Auth is Google OAuth 2.0 (PKCE) with HMAC-signed JWT session cookies.
Observability is split between server-side events sent to Cloudflare Analytics
Engine (`logEvent`) and client-side click tracking through GA4 (`trackEvent`).

Architecture decisions are recorded as ADRs in
[`docs/architecture/decisions.md`](docs/architecture/decisions.md).

```
api/    Cloudflare Worker (Hono): REST API, D1 migrations, cron jobs
web/    React app (Vite): UI, Cloudflare Pages functions
docs/   Architecture decisions, schema, observability and analytics conventions
```

</details>

## Contributing

Found a bug or have a suggestion? Open an issue at
[github.com/pedrosatin/palpitae/issues](https://github.com/pedrosatin/palpitae/issues).

Made by [@pedrosatin](https://github.com/pedrosatin). MIT, see [LICENSE](LICENSE).
