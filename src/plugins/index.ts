import { formBuilderPlugin } from '@payloadcms/plugin-form-builder'
import { redirectsPlugin } from '@payloadcms/plugin-redirects'
import { seoPlugin } from '@payloadcms/plugin-seo'
import { searchPlugin } from '@payloadcms/plugin-search'
import { Plugin } from 'payload'
import { revalidateRedirects } from '@/hooks/revalidateRedirects'
import { GenerateTitle, GenerateURL } from '@payloadcms/plugin-seo/types'
import { FixedToolbarFeature, HeadingFeature, lexicalEditor } from '@payloadcms/richtext-lexical'
import { searchFields } from '@/search/fieldOverrides'
import { beforeSyncWithSearch } from '@/search/beforeSync'

import { Page, Post } from '@/payload-types'
import { getServerSideURL } from '@/utilities/getURL'
import { mcp, mcpCollectionSlugs, mcpGlobalSlugs } from './mcp'
import { mcpDraftsOnly } from './mcpDraftsOnly'
import { mcpExposureGuard } from './mcpExposureGuard'
import { mcpOAuthPlugin } from './mcp-oauth'

const generateTitle: GenerateTitle<Post | Page> = ({ doc }) => {
  return doc?.title ? `${doc.title} | Payload 4 Website` : 'Payload 4 Website'
}

const generateURL: GenerateURL<Post | Page> = ({ collectionSlug, doc }) => {
  const url = getServerSideURL()

  if (!doc?.slug) return url
  if (collectionSlug === 'posts') return `${url}/posts/${doc.slug}`

  return doc.slug === 'home' ? url : `${url}/${doc.slug}`
}

export const plugins: Plugin[] = [
  redirectsPlugin({
    collections: ['pages', 'posts'],
    overrides: {
      // @ts-expect-error - This is a valid override, mapped fields don't resolve to the same type
      fields: ({ defaultFields }) => {
        return defaultFields.map((field) => {
          if ('name' in field && field.name === 'from') {
            return {
              ...field,
              admin: {
                description: 'You will need to rebuild the website when changing this field.',
              },
            }
          }
          return field
        })
      },
      hooks: {
        afterChange: [revalidateRedirects],
      },
    },
  }),
  seoPlugin({
    generateTitle,
    generateURL,
  }),
  formBuilderPlugin({
    fields: {
      payment: false,
    },
    formOverrides: {
      fields: ({ defaultFields }) => {
        return defaultFields.map((field) => {
          if ('name' in field && field.name === 'confirmationMessage') {
            return {
              ...field,
              editor: lexicalEditor({
                features: ({ rootFeatures }) => {
                  return [
                    ...rootFeatures,
                    FixedToolbarFeature(),
                    HeadingFeature({ enabledHeadingSizes: ['h1', 'h2', 'h3', 'h4'] }),
                  ]
                },
              }),
            }
          }
          return field
        })
      },
    },
  }),
  searchPlugin({
    collections: ['posts'],
    beforeSync: beforeSyncWithSearch,
    searchOverrides: {
      fields: ({ defaultFields }) => {
        return [...defaultFields, ...searchFields]
      },
    },
  }),
  mcp,
  // Lets ChatGPT and other MCP clients sign in as a user through OAuth (see src/plugins/mcp-oauth)
  mcpOAuthPlugin(),
  // Over MCP, posts and pages (every collection with drafts) can only be saved as drafts (see ./mcp.ts)
  mcpDraftsOnly(),
  // Fails the build when a collection or global has no entry in the MCP config (see ./mcp.ts)
  mcpExposureGuard({
    collections: mcpCollectionSlugs,
    globals: mcpGlobalSlugs,
    // mcpOAuthPlugin turns every MCP tool off for its own bookkeeping collections
    exempt: ['oauth-clients', 'oauth-authorization-codes', 'oauth-grants', 'oauth-tokens'],
  }),
]
