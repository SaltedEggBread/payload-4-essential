<p align="center">
  <a href="https://railway.com?referralCode=-Yg50p">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://railway.app/brand/logo-light.svg">
      <source media="(prefers-color-scheme: light)" srcset="https://railway.app/brand/logo-dark.svg">
      <img alt="Railway logo" src="https://railway.app/brand/logo-light.svg" width=100>
    </picture>
  </a>
</p>

<h2 align="center">
  Payload CMS 4 Website Template (beta)<br>
  One-click deploy on Railway
</h2>

<p align="center">
  A production-ready Payload CMS 4 website with PostgreSQL, built to showcase what is new in Payload 4.
</p>

> **Payload 4 is in beta.** This template tracks the Payload 4 beta releases and is pinned to an exact version. Expect breaking changes between betas until Payload 4 is stable.
> Looking for the stable line? Use the [Payload 3 boilerplate](https://github.com/rpuls/payload-3-boilerplate).

## About this boilerplate

A pre-configured, ready-to-deploy Payload CMS 4 website builder: a backend, the new Payload 4 admin panel and a production-ready Next.js website. It is optimized for deployment on [Railway](https://railway.com?referralCode=-Yg50p) and uses PostgreSQL for both local development and production.

It is the Payload 4 sibling of the [Payload 3 boilerplate](https://github.com/rpuls/payload-3-boilerplate). Payload 4 changes defaults, database schemas and the toolchain, so existing Payload 3 projects should stay on the Payload 3 template instead of being upgraded in place.

## Version Info

- **Payload CMS**: `4.0.0-beta.12` (all `@payloadcms/*` packages on the same version)

Every other version is in [package.json](package.json).

## What's included

### Payload 4 features on display

- **New admin UI**: the redesigned Payload 4 admin, styled with CSS tokens instead of SCSS
- **Modular dashboard**: a custom "Pending comments" widget next to the built-in activity and collection widgets. Editors can add, move and resize widgets themselves
- **Hierarchy**: nested categories built on Payload 4's core hierarchy feature (no nested-docs plugin)
- **Tags**: a tags collection, with a tag picker on posts and a tags tab in the admin sidebar
- **Folders and grid view**: organize media in folders and browse uploads as a grid
- **MCP for AI agents**: `/api/mcp` lets ChatGPT and other MCP clients read and write content as a real user, with custom `siteOverview` and `markCommentAsSpam` tools
- **OAuth sign-in for MCP**: the site is its own OAuth 2.1 authorization server. ChatGPT adds it as a custom connector, the user signs in on the site's own login and consent page, and the agent gets exactly that user's permissions. User API keys keep working for other clients
- **Connected apps**: every user sees which apps may act as them and can revoke each one; admins see all of them
- **LLM instructions**: per-collection guidance that agents receive over MCP, editable in the admin
- **Scheduled publishing**: the jobs queue runs inside the server, so "Schedule publish" works on Railway without an external cron
- **Versions and authorship**: version history and `createdBy`/`updatedBy` are on by default
- **Image variants**: `@payloadcms/transformer-sharp` generates responsive image variants

### Website and content

- **Layout builder** with hero, content, media, call-to-action, archive and form blocks
- **Draft preview and live preview** for pages and posts
- **Comments** with moderation. New comments stay pending until approved, commenter emails are never public, and a honeypot blocks naive bots
- **Roles**: the first account is an admin; later accounts are editors. Only admins manage users and seed content
- **SEO, redirects, search, sitemaps** and a contact form
- **Demo content** you can seed from the dashboard, fully bundled with the template (no external downloads)

### Production setup

- **Database migrations** run automatically on every start (`payload migrate && next start`)
- **Database-free build**: the app builds without database access, which is how Railway builds work
- **S3-compatible storage** for uploads (Railway Bucket, AWS S3, Cloudflare R2, MinIO). The Railway template includes a private Railway Bucket, and files are served through Payload. Without a bucket, uploads go to local disk, which is wiped on redeploy
- **Optional SMTP email** for password resets. Without it, emails are written to the log
- **Healthcheck** at `/api/health`, used by Railway

## Railway Setup

The template deploys the website, a PostgreSQL database and a Railway Bucket for uploads. After the deploy:

1. Open `https://<your-domain>/admin` and create the first user. It becomes the admin.
2. Click **Seed your database** on the dashboard for demo content (optional).

The service's Railway settings (build and start commands, health check, restart policy and the deploy branch for each environment) live in [.railway/railway.ts](.railway/railway.ts), Railway's Infrastructure as Code. The file ships with placeholders: set your own GitHub repository and Railway project name before using it. Railway does not read that file during deploys: after editing it, run `npx @railway/cli config plan` and then `npx @railway/cli config apply` once per environment (production deploys `main`, other environments deploy `staging`). The file manages only the website service, so applying it never touches the database or the bucket.

`pnpm start` applies committed Payload migrations before starting Next.js. Migrations do not run during `pnpm build`, because Railway private networking is unavailable while the image builds.

### Environment variables

| Variable                                                                                    | Required   | Description                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                              | yes        | PostgreSQL connection string. On Railway: `${{Postgres.DATABASE_URL}}`                                                                                                                |
| `PAYLOAD_SECRET`                                                                            | yes        | Long random string used to sign auth tokens                                                                                                                                           |
| `NEXT_PUBLIC_SERVER_URL`                                                                    | yes        | Public URL without trailing slash. On Railway: `https://${{RAILWAY_PUBLIC_DOMAIN}}`                                                                                                   |
| `PORT`                                                                                      | on Railway | `3000`. Must match the port the public domain targets, or Railway answers every request with "Application failed to respond"                                                          |
| `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`         | no         | S3-compatible storage for uploads. On Railway, reference the bucket: `${{storage-bucket.BUCKET}}`, `${{storage-bucket.ENDPOINT}}` and so on. Set `S3_FORCE_PATH_STYLE=true` for MinIO |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME` | no         | SMTP for outgoing email                                                                                                                                                               |
| `PREVIEW_SECRET`                                                                            | no         | Long random string that enables draft and live preview. Without it, preview links answer with 403                                                                                     |
| `CRON_SECRET`                                                                               | no         | Lets an external cron call `/api/payload-jobs/run`                                                                                                                                    |
| `DISABLE_JOBS_AUTORUN`                                                                      | no         | Set to `true` to stop the in-process job runner                                                                                                                                       |

See [.env.example](.env.example) for a local starting point.

## Connect an AI agent (MCP)

The site exposes an MCP server at `https://<your-domain>/api/mcp`. Agents act with the permissions of the user they sign in as: they can draft posts and pages and organise categories, tags and folders, but cannot publish or delete anything. Over MCP, posts and pages can only be saved as drafts, one document at a time, and a person publishes them in the admin. Agents cannot edit a post or page with a scheduled publish until a person cancels or reschedules it, so the version that goes live is the one that person reviewed. Comments, forms, form submissions, redirects, users and the header and footer are read-only over MCP: agents can mark comments as spam, but approving comments and changing form emails, redirects or nav links happen in the admin, because agents read text that anonymous visitors write. Everything they change is recorded under that user's name. See [src/plugins/mcp.ts](src/plugins/mcp.ts).

The MCP plugin turns on every built-in tool for a collection or global unless the config turns it off, so every collection and global you add needs an entry in `src/plugins/mcp.ts`. The build fails until it has one.

### ChatGPT (OAuth)

> **Note:** the OAuth sign-in was made by Fable 5.1 for demonstration purposes only. Use it at your own risk; see the disclaimer in [src/plugins/mcp-oauth/README.md](src/plugins/mcp-oauth/README.md).

1. In ChatGPT, open **Settings → Connectors** and create a custom connector (custom MCP connectors may require ChatGPT's developer mode, under **Advanced**). Enter the MCP server URL `https://<your-domain>/api/mcp` and choose **OAuth** as the authentication. Leave any client ID and secret fields empty: ChatGPT identifies itself with its client ID metadata document, or registers itself dynamically.
2. When ChatGPT connects, it opens the site's own login page. Sign in with your normal admin or editor account.
3. On the consent page, check who is asking and where you will be sent back to, then click **Allow**. ChatGPT now works with exactly your permissions.

The same flow works for any MCP client that supports OAuth, for example the MCP Inspector. Discovery documents are served at `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server`, and the authorization server lives in [src/plugins/mcp-oauth](src/plugins/mcp-oauth). It needs no configuration beyond `NEXT_PUBLIC_SERVER_URL`.

### API keys

Clients that cannot do OAuth keep working as before:

1. In the admin, open your user account and generate an API key.
2. Point the client at `https://<your-domain>/api/mcp` with the header `Authorization: users API-Key <your-key>`.

### Revoking access

Open your account in the admin (`/admin/account`). Under **Connected apps**, click **Revoke** next to the app. Its tokens stop working immediately, and it has to ask you again. Admins see every user's connected apps under **Connected apps** in the sidebar (`/admin/connected-apps`).

Access tokens expire after one hour and are renewed with rotating refresh tokens, so revoking in the admin is all it takes. Deleting a user also removes their connected apps.

## Local Setup

1. Clone or fork this repository. Or deploy on Railway first and then clone your new repository.
2. Use Node.js 24.22.3 or newer (`.node-version`), and enable pnpm through Corepack: `corepack enable`
3. Copy `.env.example` to `.env`
4. Start PostgreSQL: `docker compose up -d postgres`
5. Install dependencies: `corepack pnpm install`
6. Run development mode: `corepack pnpm dev`, then open http://localhost:3000/admin

Uploads are stored on local disk by default. To use a bucket like production does, start MinIO with `docker compose up -d minio minio-init` and fill in the MinIO values listed in `.env.example`.

To run the production build locally: `corepack pnpm build && corepack pnpm start`

### Checks

`corepack pnpm check` runs the typecheck, ESLint and the oxfmt format check. `corepack pnpm format` fixes formatting. Installing dependencies points git at `.githooks`, so `check` also runs before every commit, and CI (`.github/workflows/check.yml`) runs it on pull requests to `staging` and `main` and on every push to `staging`.

### Building a private site from this template

GitHub does not allow a private fork of a public repository. To keep your own frontend and design system private while still pulling in template updates:

1. Create an empty **private** repository on GitHub.
2. Clone this template, then turn it into a remote named `upstream` and point `origin` at your private repository:
   ```sh
   git clone https://github.com/SaltedEggBread/payload-4-essential.git my-site
   cd my-site
   git remote rename origin upstream
   git remote add origin https://github.com/<you>/<your-private-repo>.git
   git push -u origin main
   ```
3. Set your private repository and Railway project in `.railway/railway.ts`, and give the Railway GitHub app access to the private repository.
4. To pick up template updates later: `git fetch upstream && git merge upstream/main`. Never push your site back to `upstream`.

Keep in mind that the HTML, CSS and JavaScript your site sends to browsers are always visible to visitors. A private repository protects your source code, not the rendered result.

### Changing the schema

In development, Payload pushes schema changes straight to your local database. Before you deploy, create a migration so production gets the same change:

```bash
corepack pnpm migrate:create my-change
```

Commit the generated file in `src/migrations`. It runs automatically on the next start.

After changing collections or admin components, regenerate the types and the admin import map, and commit the results:

```bash
corepack pnpm generate:types
corepack pnpm generate:importmap
```

## End-to-End Testing

The Playwright suite:

1. Starts a fresh PostgreSQL container (port `54344`) and a private MinIO bucket (port `54345`) in their own Docker Compose project, so your development database is never touched and uploads go to a bucket, like on Railway
2. Builds the app and starts it with `pnpm start`, the same way Railway does (migrations included)
3. Creates the first admin through the onboarding UI
4. Seeds the demo content
5. Checks the public site, tags, comments and that every image renders
6. Checks the security rules: no public drafts or commenter emails, no self-approved comments, the honeypot, and no demo login
7. Submits a comment, approves it in the admin and verifies it appears
8. Calls the MCP endpoint with an admin's API key and checks that the MCP config refuses every tool it turns off (deleting, writing to read-only collections and globals, the search index), and that agents can mark comments as spam but not approve them
9. Checks every way an MCP tool could publish a post or page, or change a published one (create, duplicate, update by ID or query, restore version, scheduled publish), that updates by query are refused and that an agent's draft cannot be saved on a document with a scheduled publish (unless that publish failed for good), and that agents can still save drafts
10. Signs an editor in to the MCP endpoint through OAuth the way ChatGPT does: discovery, client registration, login and consent in the browser, the PKCE code exchange, MCP calls with exactly that user's permissions and no publishing, token refresh, and revocation from the admin. Then the failure cases: a wrong PKCE verifier, a replayed code, an unregistered redirect URI, a token for another resource, a denied consent, a reused refresh token, forged consent submissions, and a made-up `X-Forwarded-For` that tries to get around the registration rate limit
11. Follows posts through the search index as an anonymous visitor on `/search` and the public `/api/search`: publishing makes a post findable by title and meta description, drafts stay out, a new draft keeps the published entry until it is published, unpublishing and deleting remove the entry, and each entry stores the post's slug, category titles and meta title (falling back to the post title). With JavaScript on, a `/search?q=` link keeps its query once the page hydrates, the search box shows it, and typing in the box updates the query and the results. Back from a changed query returns to the opened search (typing pauses add no history entries, clearing the box counts as a change), forward restores the changed query, and going back (even onto the same query) starts a new visit whose next change pushes again

Make sure Docker is running, then:

1. Install everything required for e2e: `corepack pnpm e2e:install`
2. Run the suite headlessly: `corepack pnpm test:e2e`
3. Run the suite with a visible browser: `corepack pnpm test:e2e:headed`
4. Run the suite slowly and keep the browser open for manual review: `corepack pnpm test:e2e:manual`

The Compose project is named after the checkout's directory with an `-e2e` suffix (for example `payload-4-essential-e2e`), and each run starts by removing that project's containers and volumes. Projects made from this template therefore never delete each other's e2e data. Two checkouts in directories with the same name (such as git worktrees) would share a project, so set `E2E_COMPOSE_PROJECT` to a unique name in one of them. The ports stay `54344` and `54345` unless you set `E2E_POSTGRES_PORT` and `E2E_MINIO_PORT`: if another project's e2e stack is running on them, the run fails with a port conflict instead of touching it.

`e2e:install` installs dependencies, rebuilds native dependencies (`sharp`, `esbuild`) and downloads Chromium for Playwright.

`test:e2e:manual` runs headed with a visible slowdown and pauses at the end of the happy path, so you can click around the admin and the public pages. Resume or stop the session from the Playwright inspector when you are done.

### Against a deployed environment

To test a real Railway deploy instead of the local Docker stack, point the suite at it:

```sh
PLAYWRIGHT_BASE_URL=https://<your-e2e-domain> corepack pnpm test:e2e
```

- The target must be a separate environment (for example a Railway `e2e` environment deploying from `staging`) with an **empty database**: the suite onboards the first admin, and seeding wipes all content. Recreate the environment before each run.
- Never point it at production. The config refuses any host name containing `production`.
- Set `PREVIEW_SECRET` to the deployed app's value, so the suite can open draft preview.
- Steps 1 and 2 above are skipped; the deployed app runs its own migrations and uses its own bucket.
- The scheduled publish tests are skipped: they queue jobs straight into the local e2e database, because REST cannot create jobs.
- The OAuth rate limit test is skipped: the deployed app's proxy may replace the client address headers it sends.

Where Playwright ships no Chromium build (macOS 13, for example), add `PLAYWRIGHT_CHANNEL=chrome` to use an installed Google Chrome. This works for local runs too.

## Requirements

- **Database**: PostgreSQL
- **Node.js**: 24.22.3 or newer (or 26.13.1 or newer)
- **Docker**: for local PostgreSQL, the optional MinIO bucket and the e2e suite

## License

MIT. See [LICENSE](LICENSE).

## Useful Resources

- **Payload 4 beta documentation**: [payloadcms.com/docs/beta](https://payloadcms.com/docs/beta/getting-started/what-is-payload)
- **Payload 3 to 4 migration guide**: [payloadcms.com/docs/beta/migration-guide/v4](https://payloadcms.com/docs/beta/migration-guide/v4)
- **Payload 3 version of this template**: [rpuls/payload-3-boilerplate](https://github.com/rpuls/payload-3-boilerplate)

This repo was ported from [payload-3-boilerplate](https://github.com/rpuls/payload-3-boilerplate) by Claude Opus 5.5.

<p align="center">
  <a href="https://funkyton.com/">
    A template by,
    <br><br>
    <picture>
      <img alt="FUNKYTON logo" src="https://res-5.cloudinary.com/hczpmiapo/image/upload/q_auto/v1/ghost-blog-images/funkyton-logo.png" width=200>
    </picture>
  </a>
</p>
