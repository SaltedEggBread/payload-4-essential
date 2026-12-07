import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Shared by env.ts (Playwright) and web-server.mjs, so both always agree on the name

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

// Used when nothing of the directory name survives sanitizing
const fallbackProjectBase = 'payload'

/**
 * Turns a directory name into a Docker Compose project name: lowercase letters, digits,
 * `-` and `_`, starting with a letter or digit, with an `-e2e` suffix.
 * @param {string} directoryName
 */
function e2eComposeProjectName(directoryName) {
  const base =
    directoryName
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^[^a-z0-9]+/, '') || fallbackProjectBase

  return `${base}-e2e`
}

// Named after the checkout's directory, so `down --volumes` at the start of a run can only
// remove this project's e2e stack, never one from another project made from this template.
// Checkouts with the same directory name (e.g. worktrees) must set E2E_COMPOSE_PROJECT.
// `||`, not `??`: an empty E2E_COMPOSE_PROJECT means unset, since `-p ''` is invalid.
export const composeProject =
  process.env.E2E_COMPOSE_PROJECT || e2eComposeProjectName(path.basename(repoRoot))
