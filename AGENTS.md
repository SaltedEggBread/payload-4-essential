# AGENTS.md

- **Payload API**: `node_modules/payload/skills/payload/SKILL.md`. Parts of it predate Payload 4; when it disagrees with the installed `.d.ts` types or the [v4 beta docs](https://payloadcms.com/docs/beta), trust the types.
- **Project rules** (access control, drafts, media URLs, seeding, build-time queries, security guarantees): `CODING_STANDARDS.md`. Read it before writing code.
- **Dependency bumps and audit fixes**: `docs/dependencies.md`.
- **Setup, schema changes and e2e**: `README.md`. Update it in the same change when any of those change.

Agents push to `staging`; a human merges to `main`.

Verify every change: a regression test goes red with the fix reverted and green with it restored, and any change beyond docs and comments runs `corepack pnpm test:e2e`. The e2e stack runs in its own Compose project and never touches the development database.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Agent skills

### Issue tracker

Issues live in GitHub Issues on `SaltedEggBread/payload-4-essential`, used through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root, created only when needed. See `docs/agents/domain.md`.
