import type { CollectionBeforeOperationHook, CollectionSlug, PayloadRequest } from 'payload'

import { APIError, definePlugin, hasDraftsEnabled } from 'payload'

/** The write operations that can publish: create (which duplicate runs), update and restoreVersion */
const writeOperations = new Set(['create', 'update', 'restoreVersion'])

/**
 * Over MCP, documents in a collection with drafts can only be saved as drafts, one document at a
 * time (by ID, not by `where`). Publishing, and any change to what visitors see (unpublishing
 * included), stays a human decision made in the admin.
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

  // Update by where: refused even as a draft, since checking each match for a scheduled publish
  // (refuseMCPDraftsBeforeScheduledPublish) would mean resolving the query first
  if (operation === 'update' && (args as { id?: unknown }).id == null) {
    throw new APIError(
      `Agents cannot update ${collection.slug} by where over MCP: update each document by its id instead. Nothing was saved.`,
      403,
      undefined,
      true,
    )
  }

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
 * Over MCP, refuses a draft save on a document with a pending scheduled publish. Payload's
 * `schedulePublish` job publishes the document's latest version, not the one the person reviewed
 * when they scheduled it, so an agent's draft saved in between would go live unseen.
 *
 * Scheduled unpublishes do not block, since unpublishing puts no agent text in front of visitors.
 * Nor do jobs that failed for good, since they never run again and so never publish.
 * Runs after `refuseMCPPublishing`, so only draft saves by ID reach the query.
 */
export const refuseMCPDraftsBeforeScheduledPublish: CollectionBeforeOperationHook = async ({
  args,
  collection,
  operation,
  req,
}) => {
  if (req.payloadAPI !== 'MCP') return
  if (operation !== 'update' && operation !== 'restoreVersion') return

  const { id } = args as { id?: number | string }
  if (id == null) return

  // restoreVersion takes the version's ID: find the document it belongs to
  const documentID =
    operation === 'restoreVersion' ? await findVersionParent(req, collection.slug, id) : id
  if (documentID == null) return

  if (await hasPendingScheduledPublish(req, collection.slug, documentID)) {
    throw new APIError(
      `${collection.slug} ${documentID} has a scheduled publish, which would publish this draft without anyone reviewing it. A person must cancel or reschedule the publish in the admin first. Nothing was saved.`,
      403,
      undefined,
      true,
    )
  }
}

async function findVersionParent(
  req: PayloadRequest,
  slug: CollectionSlug,
  versionID: number | string,
) {
  const { docs } = await req.payload.db.findVersions({
    collection: slug,
    limit: 1,
    pagination: false,
    req,
    where: { id: { equals: versionID } },
  })
  const parent = docs[0]?.parent as { id: number | string } | number | string | undefined
  return typeof parent === 'object' ? parent.id : parent
}

/**
 * Whether a `schedulePublish` job will publish the document. Same filter as Payload's
 * `deleteScheduledPublishJobs`, except that a job processing right now still counts. A job that
 * failed for good (`hasError`) does not: the runner never picks it again, and the admin no longer
 * lists it, so no one could cancel it. A missing `input.type` means publish, as in the task.
 */
async function hasPendingScheduledPublish(
  req: PayloadRequest,
  slug: CollectionSlug,
  id: number | string,
): Promise<boolean> {
  const { docs } = await req.payload.find({
    collection: 'payload-jobs',
    depth: 0,
    // payload-jobs denies all access; this is the guard's own check, not the agent's read
    overrideAccess: true,
    pagination: false,
    req,
    where: {
      and: [
        { completedAt: { exists: false } },
        // Payload's runner never picks a job that failed for good, so it never publishes
        { hasError: { not_equals: true } },
        { taskSlug: { equals: 'schedulePublish' } },
        { 'input.doc.relationTo': { equals: slug } },
        // Stored as a string (payload#10481)
        { 'input.doc.value': { equals: String(id) } },
      ],
    },
  })
  return docs.some((job) => {
    const type = (job.input as { type?: unknown } | null | undefined)?.type
    return type === 'publish' || type == null
  })
}

/**
 * Adds `refuseMCPPublishing` and `refuseMCPDraftsBeforeScheduledPublish` to every collection with
 * drafts, so a new one is covered without anyone remembering to add it.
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
              beforeOperation: [
                ...(collection.hooks?.beforeOperation ?? []),
                refuseMCPPublishing,
                refuseMCPDraftsBeforeScheduledPublish,
              ],
            },
          }
        : collection,
    ),
  }),
})
