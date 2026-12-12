import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Locator,
  type Page,
} from '@playwright/test'

import {
  adminEmail,
  adminName,
  adminPassword,
  commentText,
  demoAuthorEmail,
  featuredPost,
  moderatedPost,
  moderatedPostApprovedComments,
  previewSecret,
  seededPosts,
  targetPost,
} from './env'

const manualReviewMode = process.env.E2E_MANUAL_REVIEW === 'true'

// The tests build on each other: onboarding -> seed -> public site -> moderation -> MCP
test.describe.configure({ mode: 'serial' })

let adminPage: Page
let publicPage: Page

async function fillFirst(locator: Locator, value: string) {
  await expect(locator.first()).toBeVisible()
  await locator.first().fill(value)
}

// Wait for React to hydrate before typing: input filled earlier is lost from the form state
async function gotoAndHydrate(page: Page, url: string) {
  const response = await page.goto(url)
  await page.waitForLoadState('networkidle')
  return response
}

// Scrolls through the page so lazy images load, then lists every image that failed to render
async function brokenImages(page: Page, url: string) {
  await page.goto(url)
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight) {
      window.scrollTo(0, y)
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  })
  await page.waitForLoadState('networkidle')

  return page
    .locator('img')
    .evaluateAll((images) =>
      (images as HTMLImageElement[])
        .filter((image) => !image.complete || image.naturalWidth === 0)
        .map((image) => image.currentSrc || image.src),
    )
}

async function newPage(browser: Browser) {
  const context = await browser.newContext()
  return context.newPage()
}

async function createFirstAdmin(page: Page) {
  await gotoAndHydrate(page, '/admin')
  await expect(page).toHaveURL(/\/admin\/create-first-user/)

  await fillFirst(page.locator('input[name="email"]'), adminEmail)
  const nameField = page.locator('input[name="name"]')
  if (await nameField.count()) await nameField.fill(adminName)
  await fillFirst(page.getByLabel('New Password'), adminPassword)
  await fillFirst(page.getByLabel('Confirm Password'), adminPassword)

  await page
    .getByRole('button', { name: /create|continue/i })
    .first()
    .click()

  await expect(page.getByRole('button', { name: /seed your database/i })).toBeVisible({
    timeout: 30000,
  })
}

async function findComments(request: APIRequestContext, where: Record<string, string>) {
  const params: Record<string, string> = { depth: '0', limit: '100' }
  for (const [key, value] of Object.entries(where)) params[`where[${key}][equals]`] = value

  const response = await request.get('/api/comments', { params })
  expect(response.ok()).toBeTruthy()

  return (await response.json()).docs as Array<Record<string, any>> // eslint-disable-line @typescript-eslint/no-explicit-any
}

async function approveCommentInAdmin(page: Page, commentID: string) {
  await gotoAndHydrate(page, `/admin/collections/comments/${commentID}`)
  await expect(page.getByText(commentText).first()).toBeVisible({ timeout: 30000 })

  // Status is a select field in the sidebar: open it and pick "Approved"
  const statusField = page.locator('#field-status')
  await statusField.click()
  await page.getByRole('option', { name: 'Approved' }).click()
  await page
    .getByRole('button', { name: /^save$/i })
    .first()
    .click()
  await expect(page.getByText(/updated successfully|saved successfully/i).first()).toBeVisible()
}

test('first user becomes an admin and can seed the database', async ({ browser }) => {
  adminPage = await newPage(browser)
  await createFirstAdmin(adminPage)

  const me = await (await adminPage.request.get('/api/users/me')).json()
  expect(me.user.roles).toEqual(['admin'])

  // The custom Payload 4 dashboard widget is part of the default layout
  await expect(adminPage.getByText('Comments waiting for review')).toBeVisible()

  // New owners land in /admin, so the dashboard links prominently to the website itself
  await expect(
    adminPage.getByRole('link', { name: /visit your website/i }).first(),
  ).toHaveAttribute('href', '/')

  await adminPage.getByRole('button', { name: /seed your database/i }).click()
  await expect(adminPage.getByText(/database seeded!/i)).toBeVisible({ timeout: 180000 })
})

test('seeded posts render publicly with tags and comments', async ({ browser }) => {
  publicPage = await newPage(browser)

  // The newest post is featured in the home page's "Latest posts" block
  await publicPage.goto('/')
  await expect(publicPage.getByText(featuredPost.title).first()).toBeVisible()

  // Seeded images render on the website, not only in the admin
  for (const url of ['/', `/posts/${featuredPost.slug}`]) {
    expect(await brokenImages(publicPage, url), `broken images on ${url}`).toEqual([])
  }

  await publicPage.goto('/posts')
  await expect(publicPage.getByRole('heading', { name: 'Posts' })).toBeVisible()
  for (const post of seededPosts) {
    await expect(publicPage.getByRole('link', { name: post.title }).first()).toBeVisible()
  }

  for (const post of seededPosts) {
    const response = await publicPage.goto(`/posts/${post.slug}`)
    expect(response?.ok(), `/posts/${post.slug} should respond successfully`).toBeTruthy()
    await expect(publicPage.getByRole('heading', { level: 1, name: post.title })).toBeVisible()
    await expect(publicPage.getByRole('heading', { name: /^comments/i })).toBeVisible()
  }

  // Payload 4 tags are shown on the post
  await publicPage.goto(`/posts/${targetPost.slug}`)
  await expect(publicPage.getByRole('list', { name: 'Tags' })).toContainText('#Payload')

  // Only approved seeded comments are shown
  await publicPage.goto(`/posts/${moderatedPost.slug}`)
  await expect(publicPage.locator('#comments-heading')).toContainText(
    `(${moderatedPostApprovedComments})`,
  )
})

test('public API hides pending comments, author emails and drafts', async () => {
  const comments = await findComments(publicPage.request, {})
  expect(comments.length).toBeGreaterThan(0)
  for (const comment of comments) {
    expect(comment.status).toBe('approved')
    expect(comment.author?.email).toBeUndefined()
  }

  // Version history (drafts, autosaves) is private even though published posts are public
  const versions = await publicPage.request.get('/api/posts/versions')
  if (versions.ok()) {
    expect((await versions.json()).docs).toHaveLength(0)
  } else {
    expect(versions.status()).toBe(403)
  }

  // The seeded demo author is not a usable login
  const login = await publicPage.request.post('/api/users/login', {
    data: { email: demoAuthorEmail, password: 'password' },
  })
  expect(login.ok()).toBeFalsy()
})

test('archive blocks hide never-published posts from visitors but not from draft preview', async () => {
  const runID = Date.now().toString(36)
  const draftSlug = `archive-draft-${runID}`
  const pageSlug = `archive-check-${runID}`
  const api = adminPage.request

  const published = await (
    await api.get('/api/posts', {
      params: { depth: '0', 'where[slug][equals]': targetPost.slug },
    })
  ).json()
  const publishedID = published.docs[0].id

  // Saved as a draft only, so it has never been published
  const draftResponse = await api.post('/api/posts?draft=true', {
    data: { title: `Never published ${runID}`, slug: draftSlug, _status: 'draft' },
  })
  expect(draftResponse.ok()).toBeTruthy()
  const draftID = (await draftResponse.json()).doc.id
  let pageID: number | string | undefined

  try {
    const pageResponse = await api.post('/api/pages', {
      data: {
        title: `Archive check ${runID}`,
        slug: pageSlug,
        _status: 'published',
        hero: { type: 'none' },
        layout: [
          { blockType: 'archive', populateBy: 'collection', relationTo: 'posts', limit: 20 },
          {
            blockType: 'archive',
            populateBy: 'selection',
            selectedDocs: [
              { relationTo: 'posts', value: draftID },
              { relationTo: 'posts', value: publishedID },
            ],
          },
        ],
      },
    })
    expect(pageResponse.ok()).toBeTruthy()
    pageID = (await pageResponse.json()).doc.id

    const draftCards = (page: Page) => page.locator(`a[href="/posts/${draftSlug}"]`)
    const publishedCards = (page: Page) => page.locator(`a[href="/posts/${targetPost.slug}"]`)

    // Anonymous visitors see the published post in both blocks, and the draft in neither
    expect((await publicPage.goto(`/${pageSlug}`))?.ok()).toBeTruthy()
    await expect(publishedCards(publicPage)).toHaveCount(2)
    await expect(draftCards(publicPage)).toHaveCount(0)

    // A signed-in editor previewing the page sees the draft in both blocks
    await adminPage.goto(
      `/next/preview?${new URLSearchParams({ path: `/${pageSlug}`, previewSecret })}`,
    )
    await expect(adminPage).toHaveURL(new RegExp(`/${pageSlug}$`))
    await expect(draftCards(adminPage)).toHaveCount(2)
    await expect(publishedCards(adminPage)).toHaveCount(2)
    await adminPage.goto('/next/exit-preview')
  } finally {
    if (pageID !== undefined) await api.delete(`/api/pages/${pageID}`)
    await api.delete(`/api/posts/${draftID}`)
  }
})

test('header, footer and redirects skip pages visitors cannot read until they are published', async () => {
  const runID = Date.now().toString(36)
  const draftSlug = `nav-draft-${runID}`
  const draftLabel = `Nav draft ${runID}`
  const controlLabel = `Nav control ${runID}`
  const draftFrom = `/redirect-draft-${runID}`
  const controlFrom = `/redirect-control-${runID}`
  const api = adminPage.request

  const savedHeader = await (await api.get('/api/globals/header?depth=0')).json()
  const savedFooter = await (await api.get('/api/globals/footer?depth=0')).json()

  const pageResponse = await api.post('/api/pages?draft=true', {
    data: {
      title: draftLabel,
      slug: draftSlug,
      _status: 'draft',
      hero: { type: 'none' },
      // Publishing validates the page, and a published page needs at least one block
      layout: [{ blockType: 'archive', populateBy: 'collection', relationTo: 'posts', limit: 1 }],
    },
  })
  expect(pageResponse.ok()).toBeTruthy()
  const pageID = (await pageResponse.json()).doc.id

  const published = await (
    await api.get('/api/posts', {
      params: { depth: '0', 'where[slug][equals]': targetPost.slug },
    })
  ).json()
  const publishedPostID = published.docs[0].id

  const redirectIDs: (number | string)[] = []

  // Each global gets the never-published page plus a control link that always renders, so
  // the "missing" checks only run once the visitor is served the freshly saved global
  const navItems = (existing: { navItems?: unknown[] }) => [
    ...(existing.navItems ?? []),
    {
      link: {
        type: 'reference',
        label: draftLabel,
        reference: { relationTo: 'pages', value: pageID },
      },
    },
    { link: { type: 'custom', label: controlLabel, url: `/search?control=${runID}` } },
  ]

  const visitorRegion = async (region: 'header' | 'footer') => {
    await publicPage.goto('/')
    return publicPage.locator(region)
  }

  try {
    for (const [slug, saved] of [
      ['header', savedHeader],
      ['footer', savedFooter],
    ] as const) {
      const response = await api.post(`/api/globals/${slug}`, {
        data: { navItems: navItems(saved) },
      })
      expect(response.ok(), `saving the ${slug}`).toBeTruthy()
    }

    for (const [from, reference] of [
      [draftFrom, { relationTo: 'pages', value: pageID }],
      [controlFrom, { relationTo: 'posts', value: publishedPostID }],
    ] as const) {
      const response = await api.post('/api/redirects', {
        data: { from, to: { type: 'reference', reference } },
      })
      expect(response.ok(), `creating the redirect from ${from}`).toBeTruthy()
      redirectIDs.push((await response.json()).doc.id)
    }

    // Visitors see neither a link nor a dead label for the never-published page
    for (const region of ['header', 'footer'] as const) {
      await expect(async () => {
        const links = await visitorRegion(region)
        await expect(links.getByRole('link', { name: controlLabel })).toHaveCount(1, {
          timeout: 1000,
        })
      }).toPass({ timeout: 30000 })
      const links = await visitorRegion(region)
      await expect(links.locator(`a[href="/${draftSlug}"]`)).toHaveCount(0)
      await expect(links.getByText(draftLabel)).toHaveCount(0)
      await expect(links.locator('a[href=""]')).toHaveCount(0)
    }

    // A redirect to the never-published page acts like no redirect at all
    await expect(async () => {
      await publicPage.goto(controlFrom)
      expect(new URL(publicPage.url()).pathname).toBe(`/posts/${targetPost.slug}`)
    }).toPass({ timeout: 30000 })
    const draftRedirect = await publicPage.goto(draftFrom)
    expect(draftRedirect?.status()).toBe(404)
    expect(new URL(publicPage.url()).pathname).toBe(draftFrom)

    // Publishing the page is enough: the header and footer are not saved again
    const publish = await api.patch(`/api/pages/${pageID}`, { data: { _status: 'published' } })
    expect(publish.ok(), await publish.text()).toBeTruthy()

    for (const region of ['header', 'footer'] as const) {
      await expect(async () => {
        const links = await visitorRegion(region)
        await expect(links.locator(`a[href="/${draftSlug}"]`)).toHaveText(draftLabel, {
          timeout: 1000,
        })
      }).toPass({ timeout: 30000 })
    }

    await expect(async () => {
      await publicPage.goto(draftFrom)
      expect(new URL(publicPage.url()).pathname).toBe(`/${draftSlug}`)
    }).toPass({ timeout: 30000 })
  } finally {
    await api.post('/api/globals/header', { data: { navItems: savedHeader.navItems ?? [] } })
    await api.post('/api/globals/footer', { data: { navItems: savedFooter.navItems ?? [] } })
    for (const id of redirectIDs) await api.delete(`/api/redirects/${id}`)
    await api.delete(`/api/pages/${pageID}`)
  }
})

test('visitors cannot self-approve comments or get past the honeypot', async () => {
  const post = await (
    await publicPage.request.get('/api/posts', {
      params: { 'where[slug][equals]': targetPost.slug, depth: '0' },
    })
  ).json()
  const postID = post.docs[0].id

  const selfApproved = await publicPage.request.post('/api/comments', {
    data: {
      author: { email: 'sneaky@example.com', name: 'Sneaky' },
      content: 'I approve of myself',
      post: postID,
      status: 'approved',
    },
  })
  expect(selfApproved.ok()).toBeTruthy()
  const created = (await selfApproved.json()).doc
  // The public response is filtered by read access, so check the stored status as the admin
  const stored = await (await adminPage.request.get(`/api/comments/${created.id}`)).json()
  expect(stored.status).toBe('pending')

  const bot = await publicPage.request.post('/api/comments', {
    data: {
      author: { email: 'bot@example.com', name: 'Bot' },
      content: 'Buy now',
      post: postID,
      website: 'https://spam.example.com',
    },
  })
  expect(bot.status()).toBe(400)
})

test('visitor comment appears after an admin approves it', async () => {
  await gotoAndHydrate(publicPage, `/posts/${targetPost.slug}`)

  await fillFirst(publicPage.getByLabel(/^name$/i), 'Playwright Visitor')
  await fillFirst(publicPage.getByLabel(/^email/i), 'visitor@example.com')
  await fillFirst(publicPage.getByLabel(/^comment$/i), commentText)
  await publicPage.getByRole('button', { name: /submit comment/i }).click()

  await expect(publicPage.getByText(/comment submitted successfully/i)).toBeVisible()
  await expect(publicPage.getByText(commentText)).toHaveCount(0)

  const [pending] = await findComments(adminPage.request, { content: commentText })
  expect(pending.status).toBe('pending')

  await approveCommentInAdmin(adminPage, String(pending.id))

  await expect
    .poll(async () => (await findComments(publicPage.request, { content: commentText })).length, {
      timeout: 30000,
    })
    .toBe(1)

  await expect
    .poll(
      async () => {
        await publicPage.reload()
        return publicPage.getByText(commentText).count()
      },
      { timeout: 30000 },
    )
    .toBe(1)

  if (manualReviewMode) {
    await publicPage.bringToFront()
    await publicPage.pause()
  }
})

// Set by the first MCP test: an admin's API key, so the admin's access control allows everything
// and only the MCP config in src/plugins/mcp.ts can refuse a tool
let mcpApiKey: string

type MCPToolResult = { content: Array<{ text?: string; type: string }>; isError?: boolean }

async function callMCP(body: Record<string, unknown>) {
  return publicPage.request.post('/api/mcp', {
    data: { jsonrpc: '2.0', id: 1, ...body },
    headers: {
      Accept: 'application/json, text/event-stream',
      Authorization: `users API-Key ${mcpApiKey}`,
    },
  })
}

/** Calls an MCP tool and returns its text, whether the tool answered or the server refused it */
async function callMCPTool(name: string, args: Record<string, unknown>) {
  const response = await callMCP({ method: 'tools/call', params: { name, arguments: args } })
  expect(response.ok(), `tools/call ${name}`).toBeTruthy()
  const body = await response.json()
  if (body.error) return { isError: true, text: String(body.error.message) }
  const result = body.result as MCPToolResult
  return {
    isError: Boolean(result.isError),
    text: result.content.map((block) => block.text ?? '').join('\n'),
  }
}

test('AI agents can use the MCP endpoint with a user API key', async () => {
  const me = await (await adminPage.request.get('/api/users/me')).json()
  mcpApiKey = `e2e-${Date.now()}-mcp-key`

  const update = await adminPage.request.patch(`/api/users/${me.user.id}`, {
    data: { apiKey: mcpApiKey },
  })
  expect(update.ok()).toBeTruthy()

  const response = await callMCP({
    method: 'tools/call',
    params: { name: 'siteOverview', arguments: {} },
  })
  expect(response.ok()).toBeTruthy()
  expect(await response.text()).toContain(`Published posts: ${seededPosts.length}`)
})

// No document has this ID, so a tool the MCP config failed to turn off answers "not found" instead
const missingID = '999999999'
const writeToolArgs: Record<string, Record<string, unknown>> = {
  createDocuments: { documents: [{ data: {} }] },
  updateDocument: { id: missingID, data: {} },
  duplicateDocument: { id: missingID },
  deleteDocuments: { id: missingID },
  updateGlobal: { data: {} },
}
const readOnlyTools = ['createDocuments', 'updateDocument', 'duplicateDocument', 'deleteDocuments']

// The exposure table from src/plugins/mcp.ts: each tool listed here is off for that slug
const turnedOff: Array<{ slugs: string[]; kind: 'collection' | 'global'; tools: string[] }> = [
  { slugs: ['posts', 'pages', 'media'], kind: 'collection', tools: ['deleteDocuments'] },
  { slugs: ['categories', 'tags', 'folders'], kind: 'collection', tools: ['deleteDocuments'] },
  { slugs: ['forms'], kind: 'collection', tools: readOnlyTools },
  { slugs: ['redirects'], kind: 'collection', tools: readOnlyTools },
  { slugs: ['search'], kind: 'collection', tools: [...readOnlyTools, 'findDocuments'] },
  { slugs: ['comments'], kind: 'collection', tools: readOnlyTools },
  { slugs: ['form-submissions'], kind: 'collection', tools: readOnlyTools },
  // Payload already turns duplicate off for auth collections
  {
    slugs: ['users'],
    kind: 'collection',
    tools: ['createDocuments', 'updateDocument', 'deleteDocuments'],
  },
  { slugs: ['header', 'footer'], kind: 'global', tools: ['updateGlobal'] },
]

for (const { slugs, kind, tools } of turnedOff) {
  test(`MCP refuses ${tools.join(', ')} on ${slugs.join(', ')}`, async () => {
    // Collect every tool that got through, so one failing run names all of them
    const allowed: string[] = []
    for (const slug of slugs) {
      for (const tool of tools) {
        const result = await callMCPTool(tool, { slug, ...writeToolArgs[tool] })
        // A tool that is off for every slug is not registered at all, so the server does not know it
        const refused = new RegExp(
          `MCP access to "${tool}" is not enabled for ${kind} "${slug}"|Tool ${tool} not found`,
        )
        if (!refused.test(result.text)) allowed.push(`${tool} on ${slug}: ${result.text}`)
      }
    }
    expect(allowed).toEqual([])
  })
}

test('MCP agents cannot see the search index', async () => {
  const result = await callMCPTool('getConfigInfo', {})
  expect(result.text).toMatch(/Collections: .*posts/)
  expect(result.text).not.toMatch(/\bsearch\b/)
})

test('MCP agents can mark a comment as spam but cannot approve it', async () => {
  const post = await (
    await publicPage.request.get('/api/posts', {
      params: { 'where[slug][equals]': targetPost.slug, depth: '0' },
    })
  ).json()
  const created = await publicPage.request.post('/api/comments', {
    data: {
      author: { email: 'spammer@example.com', name: 'Spammer' },
      content: `Cheap watches ${Date.now()}`,
      post: post.docs[0].id,
    },
  })
  expect(created.ok()).toBeTruthy()
  const commentID = String((await created.json()).doc.id)
  const storedStatus = async () =>
    (await (await adminPage.request.get(`/api/comments/${commentID}`)).json()).status

  expect(await storedStatus()).toBe('pending')

  const marked = await callMCPTool('markCommentAsSpam', { slug: 'comments', id: commentID })
  expect(marked.isError, marked.text).toBe(false)
  expect(await storedStatus()).toBe('spam')

  // The tool has no status input, so asking it to approve cannot work either
  await callMCPTool('markCommentAsSpam', { slug: 'comments', id: commentID, status: 'approved' })
  expect(await storedStatus()).toBe('spam')

  const list = await callMCP({ method: 'tools/list', params: {} })
  const listed = (await list.json()).result.tools as Array<{
    inputSchema: { properties?: Record<string, unknown> }
    name: string
  }>
  const names = listed.map((tool) => tool.name)
  expect(names).toContain('markCommentAsSpam')
  expect(names).not.toContain('moderateComment')
  const spamTool = listed.find((tool) => tool.name === 'markCommentAsSpam')
  expect(Object.keys(spamTool?.inputSchema.properties ?? {})).not.toContain('status')
})
