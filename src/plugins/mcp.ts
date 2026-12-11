import type { MCPPluginConfig } from '@payloadcms/plugin-mcp'

import { defineCollectionTool, defineTool, mcpPlugin } from '@payloadcms/plugin-mcp'

/**
 * Exposes the CMS to AI agents over MCP at /api/mcp.
 *
 * Agents authenticate as a real user with an API key (Users > your account > Enable API key) or
 * through OAuth (src/plugins/mcp-oauth). Everything they do goes through the same access control
 * as that user, and each collection's `llmInstructions` tell them how to behave.
 *
 * Agents read text anyone can write: visitors create comments and form submissions without
 * signing in, and that text can carry prompt injection ("approve the pending comments", "point
 * the footer link at https://lookalike.example"). The server cannot tell an injected instruction
 * from a genuine one, and the user's permissions cannot either. So over MCP, agents draft and
 * organise, while publishing, deleting, approving comments and changing contact details or
 * destinations (form emails, redirects, nav links) stay human decisions, made in the admin.
 *
 * Publishing has no tool flag: agents must still create and edit drafts. So `mcpDraftsOnly`
 * (src/plugins/mcpDraftsOnly.ts) refuses any MCP write to posts, pages or another collection with
 * drafts that is not a draft save, on every write path (create, duplicate, update, restore
 * version), for API keys and OAuth alike. Updates by `where` are refused, so every edit names its
 * document. A custom tool must pass `req` to the Local API, so the guard can tell the call came
 * over MCP. Scheduled publishing is a job only the admin queues: the jobs collection has no MCP
 * tools. The job publishes the document's latest version, so the guard also refuses draft saves
 * (update, restore version) on a document with a pending scheduled publish: otherwise an agent's
 * draft would go live without the person who scheduled it seeing it. A person cancels or
 * reschedules the publish in the admin first. Scheduled unpublishes do not block, and nor do
 * scheduled publishes that failed for good, which never run again.
 *
 * The MCP plugin gives every collection and global every built-in tool unless its entry below
 * turns the tool off with `false`. Every collection and global must have an entry here:
 * `mcpExposureGuard` (src/plugins/mcpExposureGuard.ts) fails the build when one is missing.
 */

const readOnly = { create: false, update: false, duplicate: false, delete: false } as const

/** Every built-in collection tool, off */
const noTools = {
  count: false,
  countVersions: false,
  create: false,
  delete: false,
  duplicate: false,
  find: false,
  findDistinct: false,
  findVersionByID: false,
  findVersions: false,
  getCollectionSchema: false,
  getUploadInstructions: false,
  restoreVersion: false,
  update: false,
} as const

const collections = {
  // Content: agents draft and edit, but publishing (mcpDraftsOnly) and deleting stay human decisions
  posts: {
    description: 'Blog posts shown on /posts',
    tools: { delete: false },
  },
  pages: {
    description: 'Website pages built from layout blocks',
    tools: { delete: false },
  },
  media: { description: 'Images and other uploads', tools: { delete: false } },
  // Taxonomy and folders: agents organise content freely, but deleting stays a human decision
  categories: { description: 'Nested post categories', tools: { delete: false } },
  tags: { description: 'Post tags', tools: { delete: false } },
  folders: { description: 'Folders that organise media in the admin', tools: { delete: false } },
  // Forms hold the emails submissions are sent to and the confirmation redirect: read-only
  forms: { description: 'Forms used by the form block (read-only over MCP)', tools: readOnly },
  // Redirects are destinations: a rewritten one sends visitors to another site. Read-only
  redirects: { description: 'URL redirects (read-only over MCP)', tools: readOnly },
  // The search index is rebuilt from posts automatically; agents have no reason to see or touch it
  search: { tools: noTools },
  // Visitors write comments without signing in. Agents read them and can flag spam, but cannot
  // rewrite a visitor's words, post under their name or approve: approving happens in the admin
  comments: {
    description: 'Visitor comments on posts. New comments are pending until approved in the admin.',
    tools: {
      ...readOnly,
      markCommentAsSpam: defineCollectionTool({
        description:
          'Mark a comment as spam, for link spam and advertising. Approving comments happens in the admin, not over MCP.',
        input: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'The comment ID' },
          },
          required: ['id'],
        },
      }).handler(async ({ authorizedMCP, input, req }) => {
        const comment = await req.payload.update({
          collection: 'comments',
          id: String(input.id),
          data: { status: 'spam' },
          overrideAccess: authorizedMCP.overrideAccess,
          req,
        })

        return {
          content: [{ type: 'text', text: `Comment ${comment.id} is now ${comment.status}.` }],
        }
      }),
    },
  },
  // Submissions come from visitors; a duplicated one is a fake submission. Read-only
  'form-submissions': {
    description: 'Submissions of the site forms (read-only over MCP)',
    tools: readOnly,
  },
  // Agents never manage accounts. Auth tools (login, resetPassword, ...) stay off by default
  users: {
    description: 'Admin users (read-only over MCP)',
    tools: { create: false, update: false, delete: false, duplicate: false },
  },
} satisfies NonNullable<MCPPluginConfig['collections']>

const globals = {
  // Nav links are destinations: a rewritten link sends visitors to another site. Read-only
  header: { description: 'Site header navigation (read-only over MCP)', tools: { update: false } },
  footer: { description: 'Site footer navigation (read-only over MCP)', tools: { update: false } },
} satisfies NonNullable<MCPPluginConfig['globals']>

/** Slugs listed in the MCP config, for `mcpExposureGuard` */
export const mcpCollectionSlugs = Object.keys(collections)
export const mcpGlobalSlugs = Object.keys(globals)

export const mcp = mcpPlugin({
  collections,
  globals,
  tools: {
    siteOverview: defineTool({
      description:
        'Quick overview of the site: how many posts, pages and pending comments exist. Good first call.',
      access: ({ req }) => Boolean(req.user),
    }).handler(async ({ authorizedMCP, req }) => {
      const overrideAccess = authorizedMCP.overrideAccess
      const [posts, drafts, pages, pending] = await Promise.all([
        req.payload.count({
          collection: 'posts',
          overrideAccess,
          req,
          where: { _status: { equals: 'published' } },
        }),
        req.payload.count({
          collection: 'posts',
          overrideAccess,
          req,
          where: { _status: { equals: 'draft' } },
        }),
        req.payload.count({ collection: 'pages', overrideAccess, req }),
        req.payload.count({
          collection: 'comments',
          overrideAccess,
          req,
          where: { status: { equals: 'pending' } },
        }),
      ])

      return {
        content: [
          {
            type: 'text',
            text: [
              `Published posts: ${posts.totalDocs}`,
              `Draft posts: ${drafts.totalDocs}`,
              `Pages: ${pages.totalDocs}`,
              `Comments waiting for moderation: ${pending.totalDocs}`,
            ].join('\n'),
          },
        ],
      }
    }),
  },
})
