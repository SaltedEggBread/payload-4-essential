import type { CollectionBeforeOperationHook } from 'payload'

import { APIError, definePlugin, hasDraftsEnabled } from 'payload'

/** The write operations that can publish: create (which duplicate runs), update and restoreVersion */
const writeOperations = new Set(['create', 'update', 'restoreVersion'])

/**
 * Over MCP, documents in a collection with drafts can only be saved as drafts. Publishing, and any
 * change to what visitors see (unpublishing included), stays a human decision made in the admin.
 *
 * Keys off `req.payloadAPI`, which the MCP endpoint sets on every request, whether the agent signed
 * in with an API key or OAuth. Every Local API call a tool makes with that `req` is covered: the
 * built-in tools and custom ones alike.
 *
 * Refuses instead of turning the write into a draft: restoreVersion reads `draft` before this hook
 * runs, so it cannot be changed here, and a refusal tells the agent its publish did not happen.
 */
export const refuseMCPPublishing: CollectionBeforeOperationHook = ({
  args,
  collection,
  operation,
  req,
}) => {
  if (req.payloadAPI !== 'MCP' || !writeOperations.has(operation)) return

  const { data, draft, publishAllLocales, unpublishAllLocales } = args as {
    data?: { _status?: unknown }
    draft?: boolean
    publishAllLocales?: boolean
    unpublishAllLocales?: boolean
  }
  const isDraftSave =
    draft === true && data?._status !== 'published' && !publishAllLocales && !unpublishAllLocales
  if (isDraftSave) return

  throw new APIError(
    `Agents can only save drafts of ${collection.slug} over MCP: pass draft: true, and leave out _status, publishAllLocales and unpublishAllLocales. A person publishes in the admin.`,
    403,
    undefined,
    true,
  )
}

/**
 * Adds `refuseMCPPublishing` to every collection with drafts, so a new one is covered without
 * anyone remembering to add it.
 */
export const mcpDraftsOnly = definePlugin({
  slug: 'mcp-drafts-only',
  // Plugins run sorted by `order` (default 0). Run last, so collections other plugins add with
  // drafts get the hook too.
  order: Number.MAX_SAFE_INTEGER,
  plugin: ({ config }) => ({
    ...config,
    collections: (config.collections ?? []).map((collection) =>
      hasDraftsEnabled(collection)
        ? {
            ...collection,
            hooks: {
              ...collection.hooks,
              beforeOperation: [...(collection.hooks?.beforeOperation ?? []), refuseMCPPublishing],
            },
          }
        : collection,
    ),
  }),
})
