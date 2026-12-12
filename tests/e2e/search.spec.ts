import { type APIRequestContext, expect, type Page, test } from '@playwright/test'

import { baseURL } from './env'
import { paragraph, signInAsAdmin } from './helpers'

/**
 * The search plugin (src/plugins/index.ts) indexes posts into the `search` collection, and the
 * public /search page lists what matches `?q=`. These tests follow a post through its whole
 * lifecycle as an anonymous visitor would see it, on /search and over the public REST API.
 *
 * Every test makes its own posts under run-scoped terms, so seed content never matches, and
 * deletes them afterwards. Runs after app.spec.ts, but can also run alone on a fresh database.
 */

let editor: APIRequestContext
let visitor: APIRequestContext
let visitorPage: Page

test.beforeAll(async ({ browser, playwright }) => {
  editor = await playwright.request.newContext({ baseURL })
  visitor = await playwright.request.newContext({ baseURL })
  visitorPage = await (await browser.newContext()).newPage()

  await signInAsAdmin(editor)
})

test.afterAll(async () => {
  await visitorPage?.context().close()
  await visitor?.dispose()
  await editor?.dispose()
})

const runID = Date.now().toString(36)
let counter = 0
/** A single word no other post contains, so a search for it only finds this test's posts */
const uniqueTerm = (label: string) => `${label}${runID}x${++counter}`

const createdPosts: number[] = []
const createdCategories: number[] = []

// Leave nothing behind: deleting a post also deletes its search entry. Every delete is tried
// before any failure is reported, so one failed delete does not strand the rest
test.afterEach(async () => {
  const posts = createdPosts.splice(0)
  const failed: string[] = []
  for (const id of posts) {
    if (!(await editor.delete(`/api/posts/${id}`)).ok()) failed.push(`post ${id}`)
  }
  for (const id of createdCategories.splice(0)) {
    if (!(await editor.delete(`/api/categories/${id}`)).ok()) failed.push(`category ${id}`)
  }
  for (const id of posts) {
    if ((await searchEntries(id)).length > 0) failed.push(`search entry of post ${id}`)
  }
  expect(failed, 'left behind').toEqual([])
})

type PostData = {
  categories?: number[]
  meta?: { description?: string; title?: string }
  title: string
}

/**
 * A post a person made in the admin, published or saved as a draft only. Its slug holds none of
 * the title's terms: /search matches slugs too, so a renamed post would otherwise still be found
 * by its old title.
 */
async function createPost(status: 'draft' | 'published', data: PostData) {
  const slug = `search-${runID}-${++counter}`
  const response = await editor.post('/api/posts', {
    ...(status === 'draft' ? { params: { draft: 'true' } } : {}),
    data: {
      ...data,
      slug,
      content: paragraph('Written for the search tests'),
      ...(status === 'published' ? { _status: 'published' } : {}),
    },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  const id = (await response.json()).doc.id as number
  createdPosts.push(id)
  return { id, slug, title: data.title }
}

async function createCategory(title: string) {
  const response = await editor.post('/api/categories', { data: { title } })
  expect(response.ok(), await response.text()).toBeTruthy()
  const id = (await response.json()).doc.id as number
  createdCategories.push(id)
  return { id, title }
}

async function updatePost(id: number, data: Record<string, unknown>, draft = false) {
  const response = await editor.patch(`/api/posts/${id}`, {
    ...(draft ? { params: { draft: 'true' } } : {}),
    data,
  })
  expect(response.ok(), await response.text()).toBeTruthy()
}

type SearchEntry = {
  categories?: Array<{ categoryID: string; relationTo: string; title: string }>
  meta?: { description?: null | string; title?: null | string }
  slug?: null | string
  title?: null | string
}

/** The post's entries in the search index, read without signing in */
async function searchEntries(postID: number) {
  const response = await visitor.get('/api/search', {
    params: {
      depth: '0',
      'where[doc.relationTo][equals]': 'posts',
      'where[doc.value][equals]': String(postID),
    },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  return (await response.json()).docs as SearchEntry[]
}

/**
 * Opens /search as an anonymous visitor. The page reads `searchParams`, so Next.js renders it on
 * every request and never caches it: each check sees the index as it is now. The header
 * assertions catch a cached hit (ISR or a CDN). They cannot catch every way the page could stop
 * reflecting the query, such as `dynamic = 'force-static'`, which keeps the headers but empties
 * `searchParams`. The content assertions catch that: each test expects a different result for a
 * different query on the same, unchanged index.
 */
async function search(query: string) {
  const response = await visitorPage.goto(`/search?${new URLSearchParams({ q: query })}`)
  expect(response?.ok(), `/search?q=${query}`).toBeTruthy()
  const headers = response!.headers()
  expect(headers['cache-control'], 'a fresh render of /search').toMatch(/no-store/)
  expect(headers['x-nextjs-cache'], 'a fresh render of /search').toBeUndefined()
  // The search box shows what was searched for
  await expect(searchBox(visitorPage)).toHaveValue(query)
  return visitorPage
}

const searchBox = (page: Page) => page.getByLabel('Search', { exact: true })

/** The query the page's URL holds, or null for a bare /search */
const urlQuery = (page: Page) => new URL(page.url()).searchParams.get('q')

/** The page lists exactly this post, under this title */
async function onlyResult(page: Page, post: { slug: string; title: string }, title = post.title) {
  await expect(page.locator('article')).toHaveCount(1)
  await expect(page.locator(`article a[href="/posts/${post.slug}"]`)).toHaveText(title)
  return page.locator('article')
}

async function noResults(page: Page) {
  await expect(page.getByText('No results found.')).toBeVisible()
  await expect(page.locator('article')).toHaveCount(0)
}

test('publishing a post makes it findable by its title and meta description', async () => {
  const titleTerm = uniqueTerm('title')
  const descriptionTerm = uniqueTerm('description')
  // A meta title of its own, so the title term matches the post title and nothing else
  const post = await createPost('published', {
    title: `Search publish ${titleTerm}`,
    meta: { title: 'Search publish meta title', description: `About ${descriptionTerm}` },
  })

  await onlyResult(await search(titleTerm), post)
  const card = await onlyResult(await search(descriptionTerm), post)
  await expect(card).toContainText(descriptionTerm)
})

test('a draft that was never published stays out of the index', async () => {
  const term = uniqueTerm('draft')
  const post = await createPost('draft', { title: `Search draft ${term}` })

  expect(await searchEntries(post.id)).toEqual([])
  await noResults(await search(term))
})

test('a new draft keeps the published entry until it is published', async () => {
  const publishedTerm = uniqueTerm('published')
  const draftTerm = uniqueTerm('redraft')
  const post = await createPost('published', { title: `Search published ${publishedTerm}` })
  const draftTitle = `Search redraft ${draftTerm}`

  await updatePost(post.id, { title: draftTitle }, true)

  // Visitors still find the published version, and nothing of the draft
  await onlyResult(await search(publishedTerm), post)
  await noResults(await search(draftTerm))

  // Publishing the draft, as the admin's Publish button does, updates the entry
  await updatePost(post.id, { title: draftTitle, _status: 'published' })

  await onlyResult(await search(draftTerm), post, draftTitle)
  await noResults(await search(publishedTerm))
})

test('unpublishing a post removes it from the index', async () => {
  const term = uniqueTerm('unpublish')
  const post = await createPost('published', { title: `Search unpublish ${term}` })
  await onlyResult(await search(term), post)

  await updatePost(post.id, { _status: 'draft' })

  expect(await searchEntries(post.id)).toEqual([])
  await noResults(await search(term))
})

test('deleting a post removes it from the index', async () => {
  const term = uniqueTerm('delete')
  const post = await createPost('published', { title: `Search delete ${term}` })
  await onlyResult(await search(term), post)
  expect(await searchEntries(post.id)).toHaveLength(1)

  const response = await editor.delete(`/api/posts/${post.id}`)
  expect(response.ok(), await response.text()).toBeTruthy()
  createdPosts.splice(createdPosts.indexOf(post.id), 1)

  expect(await searchEntries(post.id)).toEqual([])
  await noResults(await search(term))
})

test('the entry stores the slug, the category titles and the post title as meta title', async () => {
  const term = uniqueTerm('mapping')
  const first = await createCategory(`Search category ${uniqueTerm('first')}`)
  const second = await createCategory(`Search category ${uniqueTerm('second')}`)
  // No meta title, so the entry falls back to the post title
  const post = await createPost('published', {
    title: `Search mapping ${term}`,
    categories: [first.id, second.id],
  })

  const entries = await searchEntries(post.id)
  expect(entries).toHaveLength(1)
  const [entry] = entries
  expect(entry!.slug).toBe(post.slug)
  expect(entry!.meta?.title).toBe(post.title)
  expect(entry!.categories).toEqual([
    expect.objectContaining({
      relationTo: 'categories',
      categoryID: String(first.id),
      title: first.title,
    }),
    expect.objectContaining({
      relationTo: 'categories',
      categoryID: String(second.id),
      title: second.title,
    }),
  ])

  // Visitors see the same: the card links to the slug and lists both categories
  const card = await onlyResult(await search(term), post)
  await expect(card).toContainText(first.title, { ignoreCase: true })
  await expect(card).toContainText(second.title, { ignoreCase: true })
})

test('a query that matches nothing shows "No results found."', async () => {
  await noResults(await search(uniqueTerm('nomatch')))
})

test('a search link keeps its query once the page has hydrated', async () => {
  const term = uniqueTerm('hydrate')
  const post = await createPost('published', { title: `Search hydrate ${term}` })

  const page = await search(term)
  // The search box debounces for 200ms after hydrating; give any navigation it starts time to land
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(2000)

  expect(new URL(page.url()).pathname).toBe('/search')
  expect(urlQuery(page)).toBe(term)
  await expect(searchBox(page)).toHaveValue(term)
  await onlyResult(page, post)
})

test('typing in the search box updates the query and the results', async () => {
  const firstTerm = uniqueTerm('typefirst')
  const secondTerm = uniqueTerm('typesecond')
  const first = await createPost('published', { title: `Search type ${firstTerm}` })
  const second = await createPost('published', { title: `Search type ${secondTerm}` })

  const page = await search(firstTerm)
  await page.waitForLoadState('networkidle')
  await onlyResult(page, first)

  await searchBox(page).fill(secondTerm)
  await expect.poll(() => urlQuery(page)).toBe(secondTerm)
  await onlyResult(page, second)

  // Clearing the box lists every entry under a bare /search
  await searchBox(page).fill('')
  await expect.poll(() => page.url()).toBe(new URL('/search', page.url()).href)
  await expect(page.getByText('No results found.')).toHaveCount(0)
  await expect(page.locator('article').first()).toBeVisible()
  await expect(searchBox(page)).toHaveValue('')
})

/**
 * History in the search box (GLOSSARY.md: Opened search, Typing pause). Each visit's first change
 * pushes one entry and later changes replace it, so back skips the typing pauses and returns to the
 * opened search. Each test opens its own tab, so the only entry before /search is the blank page.
 */
test.describe('search box history', () => {
  let page: Page

  test.beforeEach(async () => {
    page = await visitorPage.context().newPage()
  })

  test.afterEach(async () => {
    await page.close()
  })

  /** Opens /search in this test's tab and waits for the box to hydrate */
  async function open(query: string) {
    await page.goto(query ? `/search?${new URLSearchParams({ q: query })}` : '/search')
    await page.waitForLoadState('networkidle')
    await expect(searchBox(page)).toHaveValue(query)
  }

  /** Sets the box to this value, then waits for the debounced navigation to reach the URL */
  async function typeQuery(value: string) {
    await searchBox(page).fill(value)
    await expect.poll(() => urlQuery(page) ?? '').toBe(value)
  }

  /** Goes back and expects /search showing this query in the URL and the box */
  async function backTo(query: string) {
    await page.goBack()
    await expect.poll(() => new URL(page.url()).pathname).toBe('/search')
    await expect.poll(() => urlQuery(page)).toBe(query || null)
    await expect(searchBox(page)).toHaveValue(query)
  }

  /** Goes back and expects to have left /search */
  async function backLeavesSearch() {
    await page.goBack()
    await expect.poll(() => new URL(page.url()).pathname).not.toBe('/search')
  }

  test('back from a changed query returns to the opened search, then leaves', async () => {
    const term = uniqueTerm('histopen')
    const opened = await createPost('published', { title: `Search history ${term}` })
    const changed = await createPost('published', { title: `Search history ${term}b` })

    await open(term)
    await typeQuery(`${term}b`)
    await onlyResult(page, changed)

    await backTo(term)
    // The opened search's results: both posts contain its term
    await expect(page.locator(`article a[href="/posts/${opened.slug}"]`)).toBeVisible()
    await expect(page.locator(`article a[href="/posts/${changed.slug}"]`)).toBeVisible()

    // Forward restores the changed query and its results
    await page.goForward()
    await expect.poll(() => urlQuery(page)).toBe(`${term}b`)
    await expect(searchBox(page)).toHaveValue(`${term}b`)
    await onlyResult(page, changed)

    await backTo(term)
    await backLeavesSearch()
  })

  test('typing pauses add no entries of their own', async () => {
    const term = uniqueTerm('histpause')

    await open('')
    await typeQuery(term)
    await typeQuery(`${term} cms`)

    await backTo('')
    await backLeavesSearch()
  })

  test('clearing the box is an ordinary change', async () => {
    const opened = uniqueTerm('histclear')
    const typed = uniqueTerm('histretype')

    await open(opened)
    await typeQuery('')
    await typeQuery(typed)

    await backTo(opened)
    await backLeavesSearch()
  })

  test('going back starts a new visit, so the next change pushes again', async () => {
    const term = uniqueTerm('histrevisit')

    await open(term)
    await typeQuery(`${term}b`)
    await backTo(term)

    await typeQuery(`${term}c`)
    await backTo(term)
    await backLeavesSearch()
  })

  // Typing back to the opened search leaves a duplicate entry (accepted, see #27). Going back
  // onto the opened search's entry lands on the same query, and must still start a new visit
  test('going back to the same query still starts a new visit', async () => {
    const term = uniqueTerm('histsame')

    await open(term)
    await typeQuery(`${term}b`)
    await typeQuery(term)
    await backTo(term)

    await typeQuery(`${term}c`)
    await backTo(term)
    await backLeavesSearch()
  })
})
