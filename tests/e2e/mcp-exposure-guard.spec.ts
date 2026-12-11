import { expect, test } from '@playwright/test'

import { checkMCPExposure } from '../../src/plugins/mcpExposureGuard'

// The real config passing the check is covered by the app starting at all; these cover the failures
const options = {
  collections: ['posts', 'comments'],
  globals: ['header'],
  exempt: ['oauth-tokens'],
}
const slugs = (...names: string[]) => names.map((slug) => ({ slug }))

test('every collection and global listed or exempt passes', () => {
  expect(() =>
    checkMCPExposure(
      { collections: slugs('posts', 'comments', 'oauth-tokens'), globals: slugs('header') },
      options,
    ),
  ).not.toThrow()
})

test('a collection missing from the MCP config fails, naming the slug', () => {
  expect(() =>
    checkMCPExposure(
      {
        collections: slugs('posts', 'comments', 'oauth-tokens', 'events'),
        globals: slugs('header'),
      },
      options,
    ),
  ).toThrow(/collection "events" is missing from the MCP config.*src\/plugins\/mcp\.ts/)
})

test('a global missing from the MCP config fails, naming the slug', () => {
  expect(() =>
    checkMCPExposure(
      {
        collections: slugs('posts', 'comments', 'oauth-tokens'),
        globals: slugs('header', 'banner'),
      },
      options,
    ),
  ).toThrow(/global "banner" is missing from the MCP config/)
})

test('exemptions match exact slugs, not prefixes', () => {
  expect(() =>
    checkMCPExposure(
      {
        collections: slugs('posts', 'comments', 'oauth-tokens', 'oauth-tokens-archive'),
        globals: slugs('header'),
      },
      options,
    ),
  ).toThrow(/collection "oauth-tokens-archive" is missing/)
})

test('an exempt slug that does not exist fails, so the list cannot go stale', () => {
  expect(() =>
    checkMCPExposure(
      { collections: slugs('posts', 'comments'), globals: slugs('header') },
      options,
    ),
  ).toThrow(/"oauth-tokens" is exempt .* but no such collection or global exists/)
})
