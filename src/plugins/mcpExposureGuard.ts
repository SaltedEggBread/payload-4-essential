import { definePlugin } from 'payload'

export type MCPExposureGuardOptions = {
  /** Collection slugs listed in the MCP config in `src/plugins/mcp.ts` */
  collections: readonly string[]
  /** Global slugs listed in the MCP config in `src/plugins/mcp.ts` */
  globals: readonly string[]
  /** Exact slugs another plugin decides MCP exposure for. Never a prefix. */
  exempt: readonly string[]
}

/**
 * Throws when the config has a collection or global whose MCP exposure nobody decided.
 *
 * The MCP plugin gives every collection and global every built-in tool unless the MCP config
 * turns it off, so a slug missing from that config is fully writable over MCP, delete included.
 * Every exempt slug must exist, so the list cannot go stale.
 */
export const checkMCPExposure = (
  config: { collections?: Array<{ slug: string }>; globals?: Array<{ slug: string }> },
  { collections, globals, exempt }: MCPExposureGuardOptions,
): void => {
  const collectionSlugs = (config.collections ?? []).map((collection) => collection.slug)
  const globalSlugs = (config.globals ?? []).map((global) => global.slug)
  const allSlugs = new Set<string>([...collectionSlugs, ...globalSlugs])

  const problems: string[] = []

  for (const slug of exempt) {
    if (!allSlugs.has(slug)) {
      problems.push(
        `"${slug}" is exempt from the MCP exposure check but no such collection or global exists. Remove it from the exempt list.`,
      )
    }
  }

  const unlisted = (kind: 'collection' | 'global', slugs: string[], listed: readonly string[]) => {
    for (const slug of slugs) {
      if (listed.includes(slug) || exempt.includes(slug)) continue
      problems.push(
        `The ${kind} "${slug}" is missing from the MCP config, so agents get every built-in tool for it, delete included. Decide its exposure in src/plugins/mcp.ts.`,
      )
    }
  }
  unlisted('collection', collectionSlugs, collections)
  unlisted('global', globalSlugs, globals)

  if (problems.length > 0) {
    throw new Error(`MCP exposure check failed:\n- ${problems.join('\n- ')}`)
  }
}

/**
 * Runs `checkMCPExposure` while the config is built, so `next dev` and the build fail instead of
 * exposing a new collection over MCP.
 */
export const mcpExposureGuard = definePlugin<MCPExposureGuardOptions>({
  slug: 'mcp-exposure-guard',
  // Plugins run sorted by `order` (default 0; @payloadcms/plugin-mcp is 10). Run last, so the
  // check sees every collection and global that any plugin adds.
  order: Number.MAX_SAFE_INTEGER,
  plugin: ({ config, options }) => {
    checkMCPExposure(config, options)
    return config
  },
})
