# Coding standards

Judgement rules for code review. They cover what no tool can check. Anything mechanical belongs in `corepack pnpm check` (tsc, ESLint, oxfmt), not here.

## Security guarantees

The e2e suite covers these. A change that weakens one is a finding, even when the suite still passes.

- **Content and comments:** drafts and commenter emails stay private, visitors cannot approve their own comments, and the demo author cannot log in.
- **OAuth for `/api/mcp`** (`src/plugins/mcp-oauth`):
  - Anonymous MCP requests get a 401 with a `WWW-Authenticate` challenge.
  - PKCE S256 is mandatory.
  - Codes and refresh tokens are single-use, and only their hashes are stored.
  - Redirect URIs are https or loopback and match exactly.
  - The `oauth-*` collections stay hidden from the admin, REST, GraphQL and MCP.
  - User API keys keep working alongside OAuth.

