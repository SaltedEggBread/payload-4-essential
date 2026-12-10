# Dependencies

Rules for bumping dependencies and fixing audit warnings.

## Fixing advisories

Fix advisories by upgrading the direct dependency in `package.json` and letting `corepack pnpm install` re-resolve the lockfile. This repository uses no `pnpm.overrides`. When no supported upgrade fixes an advisory, leave it visible in `corepack pnpm audit --json` and report it as an upstream transitive, naming the package that blocks it. When an upgrade needs code changes, make them in the same change.

## Payload

- `payload` and every `@payloadcms/*` package are pinned to the same exact version. No ranges while Payload 4 is in beta.
- Betas can break between releases. Before bumping, read the release notes and the [v4 migration guide](https://payloadcms.com/docs/beta/migration-guide/v4) for everything since the current version. Past upgrade notes live in `docs/research/`.
- Update the Payload version in README "Version Info" in the same change.

## Node

When changing `engines.node` or `.node-version`, update the Node versions in README "Local Setup" and "Requirements" in the same change.

## Verification

Any dependency bump runs `corepack pnpm test:e2e`.
