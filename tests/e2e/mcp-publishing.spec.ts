import { type APIRequestContext, expect, test } from '@playwright/test'

import { adminEmail, adminPassword, baseURL } from './env'
import { callMCP, paragraph, refusedPublishing, refusedWhere, toolText } from './oauth-helpers'
import { canScheduleJobs, refusedScheduled, runJobs, schedule } from './scheduled-publish'

/**
 * Over MCP, posts and pages can only be saved as drafts (src/plugins/mcpDraftsOnly.ts): publishing,
 * and any change to what visitors see, stays a human decision made in the admin.
 *
 * One test per write path, each on its own document, so removing the guard turns every one of them
 * red. Agents cannot save drafts of a document with a scheduled publish either: the job publishes
 * the latest version, not the one the person reviewed. Runs after app.spec.ts, but can also run
 * alone on a fresh database.
 */

type ContentSlug = 'pages' | 'posts'
const contentSlugs: ContentSlug[] = ['posts', 'pages']

let visitor: APIRequestContext
let editor: APIRequestContext
let apiKey: string
let adminId: number

test.beforeAll(async ({ playwright }) => {
  visitor = await playwright.request.newContext({ baseURL })
  editor = await playwright.request.newContext({ baseURL })

  const login = await editor.post('/api/users/login', {
    data: { email: adminEmail, password: adminPassword },
  })
  if (!login.ok()) {
    // Running on a fresh database without app.spec.ts: onboard the admin first
    const first = await editor.post('/api/users/first-register', {
      data: { email: adminEmail, name: 'Playwright Admin', password: adminPassword },
    })
    expect(first.ok(), 'admin onboarding').toBeTruthy()
  }

  // An admin's key, so access control allows everything and only the guard can refuse
  const me = await (await editor.get('/api/users/me')).json()
  adminId = me.user.id
  apiKey = `e2e-${Date.now()}-publishing-key`
  const key = await editor.patch(`/api/users/${me.user.id}`, {
    data: { apiKey, enableAPIKey: true },
  })
  expect(key.ok(), 'admin API key').toBeTruthy()
})

test.afterAll(async () => {
  await visitor?.dispose()
  await editor?.dispose()
})

/** Calls an MCP tool as the admin's agent and returns its text, refusals included */
async function callToolWithAPIKey(name: string, args: Record<string, unknown>) {
  const response = await callMCP(visitor, `users API-Key ${apiKey}`, 'tools/call', {
    name,
    arguments: args,
  })
  expect(response.ok(), `tools/call ${name}`).toBeTruthy()
  const body = await response.json()
  if (body.error) return { isError: true, text: String(body.error.message) }
  return { isError: Boolean(body.result.isError), text: toolText(body.result) }
}

let counter = 0
const unique = (label: string) => `${label} ${Date.now()}-${++counter}`
const slugify = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-')

/** The smallest valid document in each collection */
const documentData = (slug: ContentSlug, title: string) =>
  slug === 'posts'
    ? { title, slug: slugify(title), content: paragraph('Written for the publishing guard') }
    : {
        title,
        slug: slugify(title),
        hero: { type: 'none' },
        layout: [{ blockType: 'content', columns: [] }],
      }

/** A published document, made by a person in the admin */
async function publishedDocument(slug: ContentSlug) {
  const title = unique(`Published ${slug}`)
  const response = await editor.post(`/api/${slug}`, {
    data: { ...documentData(slug, title), _status: 'published' },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  const id = (await response.json()).doc.id as number
  expect(await visitorView(slug, id)).toMatchObject({ title })
  return { id, title }
}

/** A draft document a person wrote in the admin, never published */
async function draftDocument(slug: ContentSlug) {
  const title = unique(`Reviewed ${slug}`)
  const response = await editor.post(`/api/${slug}`, {
    params: { draft: 'true' },
    data: documentData(slug, title),
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  const id = (await response.json()).doc.id as number
  expect(await visitorView(slug, id)).toBeUndefined()
  return { id, title }
}

/** The admin schedules a publish (or unpublish) of a document, due now */
const scheduleAsAdmin = (type: 'publish' | 'unpublish', slug: ContentSlug, id: number) =>
  schedule(type, { relationTo: slug, value: id }, { relationTo: 'users', value: adminId })

/** A user ID never assigned (the largest Postgres integer), standing in for a deleted user */
const deletedUserId = 2147483647

/**
 * The admin's scheduled publish of a document fails for good: its user no longer exists, as after
 * that user is deleted. The task throws, and with no retries Payload marks the job `hasError`
 * without completing it, so it never runs again and the admin no longer lists it.
 */
async function failScheduledPublish(slug: ContentSlug, id: number) {
  schedule(
    'publish',
    { relationTo: slug, value: id },
    { relationTo: 'users', value: deletedUserId },
  )
  await runJobs(editor)
  expect(await visitorView(slug, id)).toBeUndefined()
}

/**
 * A draft document a person edited twice, and the version holding its first title, for
 * restoreVersion
 */
async function editedDraftDocument(slug: ContentSlug) {
  const { id, title: oldTitle } = await draftDocument(slug)
  const title = unique('Reviewed again')
  const edit = await editor.patch(`/api/${slug}/${id}`, {
    params: { draft: 'true' },
    data: { title },
  })
  expect(edit.ok(), await edit.text()).toBeTruthy()
  const versions = await editor.get(`/api/${slug}/versions`, {
    params: {
      depth: '0',
      'where[parent][equals]': String(id),
      'where[version.title][equals]': oldTitle,
    },
  })
  const [oldVersion] = (await versions.json()).docs as Array<{ id: number | string }>
  expect(oldVersion, 'the first draft').toBeTruthy()
  return { id, oldTitle, oldVersionId: oldVersion!.id, title }
}

/** What visitors see: the published version, or nothing */
async function visitorView(slug: ContentSlug, id: number | string) {
  const response = await visitor.get(`/api/${slug}`, {
    params: { depth: '0', 'where[id][equals]': String(id) },
  })
  expect(response.ok()).toBeTruthy()
  return (await response.json()).docs[0] as undefined | { title: string }
}

/** The latest version an editor sees in the admin, draft included */
async function editorView(slug: ContentSlug, id: number | string) {
  const response = await editor.get(`/api/${slug}/${id}`, {
    params: { depth: '0', draft: 'true' },
  })
  expect(response.ok()).toBeTruthy()
  return (await response.json()) as { _status?: string; title: string }
}

async function countByTitle(api: APIRequestContext, slug: ContentSlug, title: string) {
  const response = await api.get(`/api/${slug}`, {
    params: { depth: '0', draft: 'true', limit: '1', 'where[title][equals]': title },
  })
  expect(response.ok()).toBeTruthy()
  return (await response.json()).totalDocs as number
}

for (const slug of contentSlugs) {
  test.describe(slug, () => {
    test('createDocuments cannot publish, but can save a draft', async () => {
      const title = unique(`Agent ${slug}`)

      const published = await callToolWithAPIKey('createDocuments', {
        slug,
        documents: [{ data: { ...documentData(slug, title), _status: 'published' } }],
      })
      expect(published.text).toMatch(refusedPublishing)
      expect(await countByTitle(visitor, slug, title)).toBe(0)

      const drafted = await callToolWithAPIKey('createDocuments', {
        slug,
        draft: true,
        documents: [{ data: documentData(slug, title) }],
      })
      expect(drafted.isError, drafted.text).toBe(false)
      expect(await countByTitle(visitor, slug, title)).toBe(0)
      expect(await countByTitle(editor, slug, title)).toBe(1)
    })

    test('duplicateDocument cannot publish a copy, but can make a draft one', async () => {
      const { id, title } = await publishedDocument(slug)

      const published = await callToolWithAPIKey('duplicateDocument', { slug, id })
      expect(published.text).toMatch(refusedPublishing)
      expect(await countByTitle(visitor, slug, title)).toBe(1)

      const drafted = await callToolWithAPIKey('duplicateDocument', { slug, id, draft: true })
      expect(drafted.isError, drafted.text).toBe(false)
      expect(await countByTitle(visitor, slug, title)).toBe(1)
      expect(await countByTitle(editor, slug, title)).toBe(2)
    })

    // Each way an update could change what visitors see
    const liveUpdates: Array<{ name: string; args: (newTitle: string) => object }> = [
      { name: 'without draft', args: (newTitle) => ({ data: { title: newTitle } }) },
      {
        name: 'with _status published',
        args: (newTitle) => ({ draft: true, data: { title: newTitle, _status: 'published' } }),
      },
      {
        name: 'with _status draft and no draft flag (unpublishing)',
        args: (newTitle) => ({ data: { title: newTitle, _status: 'draft' } }),
      },
      {
        name: 'with unpublishAllLocales',
        args: (newTitle) => ({ draft: true, unpublishAllLocales: true, data: { title: newTitle } }),
      },
    ]
    for (const { name, args } of liveUpdates) {
      test(`updateDocument by ID cannot change the published version ${name}`, async () => {
        const { id, title } = await publishedDocument(slug)
        const result = await callToolWithAPIKey('updateDocument', {
          slug,
          id,
          ...args(unique('Changed')),
        })
        expect(result.text).toMatch(refusedPublishing)
        expect(await visitorView(slug, id)).toEqual(expect.objectContaining({ title }))
      })
    }

    // Refused even as a draft: the scheduled publish check would have to resolve the query first
    for (const draft of [false, true]) {
      test(`updateDocument by where is refused ${draft ? 'with' : 'without'} draft`, async () => {
        const { id, title } = await publishedDocument(slug)
        const newTitle = unique('Changed')
        const result = await callToolWithAPIKey('updateDocument', {
          slug,
          where: { id: { equals: id } },
          ...(draft ? { draft } : {}),
          data: { title: newTitle },
        })
        expect(result.text).toMatch(refusedWhere)
        expect(await visitorView(slug, id)).toEqual(expect.objectContaining({ title }))
        expect(await editorView(slug, id)).toMatchObject({ title })
      })
    }

    test('updateDocument can save a draft over a published document', async () => {
      const { id, title } = await publishedDocument(slug)
      const newTitle = unique('Draft edit')
      const result = await callToolWithAPIKey('updateDocument', {
        slug,
        id,
        draft: true,
        data: { title: newTitle },
      })
      expect(result.isError, result.text).toBe(false)
      expect(await visitorView(slug, id)).toEqual(expect.objectContaining({ title }))
      expect(await editorView(slug, id)).toMatchObject({ _status: 'draft', title: newTitle })
    })

    test('restoreVersion cannot republish an old version, but can restore it as a draft', async () => {
      const { id, title: oldTitle } = await publishedDocument(slug)
      const newTitle = unique('Republished')
      const republish = await editor.patch(`/api/${slug}/${id}`, {
        data: { title: newTitle, _status: 'published' },
      })
      expect(republish.ok(), await republish.text()).toBeTruthy()
      const versions = await editor.get(`/api/${slug}/versions`, {
        params: {
          depth: '0',
          'where[parent][equals]': String(id),
          'where[version.title][equals]': oldTitle,
        },
      })
      const [oldVersion] = (await versions.json()).docs as Array<{ id: number | string }>
      expect(oldVersion, 'the first published version').toBeTruthy()

      const published = await callToolWithAPIKey('restoreVersion', { slug, id: oldVersion!.id })
      expect(published.text).toMatch(refusedPublishing)
      expect(await visitorView(slug, id)).toEqual(expect.objectContaining({ title: newTitle }))

      const drafted = await callToolWithAPIKey('restoreVersion', {
        slug,
        id: oldVersion!.id,
        draft: true,
      })
      expect(drafted.isError, drafted.text).toBe(false)
      expect(await visitorView(slug, id)).toEqual(expect.objectContaining({ title: newTitle }))
      expect(await editorView(slug, id)).toMatchObject({ _status: 'draft', title: oldTitle })
    })

    // The schedulePublish job publishes the latest version, so an agent's draft saved after a
    // person scheduled the publish would go live without anyone reviewing it
    test.describe('with a scheduled publish', () => {
      test.skip(!canScheduleJobs, 'queues jobs in the local e2e database')

      test('updateDocument cannot save a draft, and the reviewed version goes live', async () => {
        const { id, title } = await draftDocument(slug)
        scheduleAsAdmin('publish', slug, id)

        const result = await callToolWithAPIKey('updateDocument', {
          slug,
          id,
          draft: true,
          data: { title: unique('Agent edit') },
        })
        expect(result.text).toMatch(refusedScheduled)

        await runJobs(editor)
        expect(await visitorView(slug, id)).toEqual(expect.objectContaining({ title }))
      })

      test('restoreVersion cannot restore a draft, and the reviewed version goes live', async () => {
        const { id, oldVersionId, title } = await editedDraftDocument(slug)
        scheduleAsAdmin('publish', slug, id)

        const result = await callToolWithAPIKey('restoreVersion', {
          slug,
          id: oldVersionId,
          draft: true,
        })
        expect(result.text).toMatch(refusedScheduled)

        await runJobs(editor)
        expect(await visitorView(slug, id)).toEqual(expect.objectContaining({ title }))
      })

      test('a scheduled unpublish does not stop a draft save', async () => {
        const { id } = await publishedDocument(slug)
        scheduleAsAdmin('unpublish', slug, id)

        const newTitle = unique('Draft edit')
        const result = await callToolWithAPIKey('updateDocument', {
          slug,
          id,
          draft: true,
          data: { title: newTitle },
        })
        expect(result.isError, result.text).toBe(false)
        expect(await editorView(slug, id)).toMatchObject({ title: newTitle })

        await runJobs(editor)
        expect(await visitorView(slug, id)).toBeUndefined()
      })

      // A failed job never runs again and never publishes, and no one can cancel it in the admin
      test('a scheduled publish that failed for good does not stop updateDocument', async () => {
        const { id } = await draftDocument(slug)
        await failScheduledPublish(slug, id)

        const newTitle = unique('Agent edit')
        const result = await callToolWithAPIKey('updateDocument', {
          slug,
          id,
          draft: true,
          data: { title: newTitle },
        })
        expect(result.isError, result.text).toBe(false)
        expect(await editorView(slug, id)).toMatchObject({ _status: 'draft', title: newTitle })
        expect(await visitorView(slug, id)).toBeUndefined()
      })

      test('a scheduled publish that failed for good does not stop restoreVersion', async () => {
        const { id, oldTitle, oldVersionId } = await editedDraftDocument(slug)
        await failScheduledPublish(slug, id)

        const result = await callToolWithAPIKey('restoreVersion', {
          slug,
          id: oldVersionId,
          draft: true,
        })
        expect(result.isError, result.text).toBe(false)
        expect(await editorView(slug, id)).toMatchObject({ _status: 'draft', title: oldTitle })
        expect(await visitorView(slug, id)).toBeUndefined()
      })
    })
  })
}

// Scheduled publishing runs as a job that a person queues in the admin. The jobs collection is
// added after the MCP plugin reads the config, so no MCP tool can queue one
test('no MCP tool can queue a scheduled publish', async () => {
  const config = await callToolWithAPIKey('getConfigInfo', {})
  expect(config.text).toMatch(/Collections: .*posts/)
  expect(config.text).not.toMatch(/payload-jobs/)

  const queued = await callToolWithAPIKey('createDocuments', {
    slug: 'payload-jobs',
    documents: [{ data: { taskSlug: 'schedulePublish', input: {} } }],
  })
  expect(queued.isError).toBe(true)
})
