# Coding standards

Judgement rules for code review. They cover what no tool can check. Anything mechanical belongs in `corepack pnpm check` (tsc, ESLint, oxfmt), not here.

## Project rules

- **Access control in the Local API:** Payload 4 defaults to `overrideAccess: false`. Public pages query as anonymous visitors. Endpoints and admin code acting for a logged-in user pass `user` (or `req`) so that user's permissions apply. Only trusted system work (seeding, hooks, jobs) passes `overrideAccess: true`.
- **Versions:** a collection with public `read` access sets `readVersions` explicitly, so drafts and version history stay private.
- **Database-free build:** the build runs without database access, because Railway builds without private networking. Data is fetched at request time; `generateStaticParams` and other build-time queries are out.
- **Media URLs** come from `getMediaUrl`, which handles both local paths and the S3 adapter's query strings.
- **MCP exposure:** every collection and global has an entry in the MCP config (`src/plugins/mcp.ts`) with a comment saying what agents may do and why; `mcpExposureGuard` fails the build when one is missing. The MCP plugin turns on every built-in tool unless the entry sets it to `false`. No entry allows delete, and publishing, approving comments and contact or destination fields (form emails, redirects, nav links) stay human decisions in the admin. Publishing has no tool flag, so `mcpDraftsOnly` (`src/plugins/mcpDraftsOnly.ts`) refuses every MCP write to a collection with drafts that is not a draft save by ID (updates by `where` are refused), and refuses draft saves on a document with a pending scheduled publish, because the `schedulePublish` job publishes the latest version, not the one a person reviewed; a custom MCP tool passes `req` to the Local API so the guard sees it. Agents read text visitors write without signing in, which can carry prompt injection, and neither the server nor the user's permissions can tell an injected instruction from a real one, so capability limits are the protection.
- **Seeding** is deterministic: every seed asset is bundled in `src/endpoints/seed/assets`, and seeding makes no network requests.

## Security guarantees

The e2e suite covers these. A change that weakens one is a finding, even when the suite still passes.

- **Onboarding:** the first user always becomes an admin.
- **Content and comments:** drafts and commenter emails stay private, visitors cannot approve their own comments, and the demo author cannot log in.
- **OAuth for `/api/mcp`** (`src/plugins/mcp-oauth`):
  - Anonymous MCP requests get a 401 with a `WWW-Authenticate` challenge.
  - PKCE S256 is mandatory.
  - Codes and refresh tokens are single-use, and only their hashes are stored.
  - Redirect URIs are https or loopback and match exactly.
  - The `oauth-*` collections stay hidden from the admin, REST, GraphQL and MCP.
  - User API keys keep working alongside OAuth.
- **MCP publishing:** over MCP, posts and pages can only be saved as drafts, and an agent's draft never goes live through a scheduled publish a person queued before it, whether the agent signed in with an API key or OAuth.
