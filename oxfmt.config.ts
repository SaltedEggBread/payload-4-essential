import type { OxfmtConfig } from 'oxfmt'

export default {
  ignorePatterns: [
    '**/payload-types.ts',
    // Generated files: formatting them would make every regeneration fail `check`
    '**/importMap.js',
    'src/migrations/**',
    // Vendored skills, pinned by hash in skills-lock.json
    '.claude/skills/**',
    '.tmp',
    '**/.git',
    '**/.hg',
    '**/.pnp.*',
    '**/.svn',
    '**/.yarn/**',
    '**/build',
    '**/dist/**',
    '**/node_modules',
    '**/temp',
    '**/docs/**',
    'tsconfig.json',
  ],
  printWidth: 100,
  semi: false,
  singleQuote: true,
  sortPackageJson: false,
  trailingComma: 'all',
} satisfies OxfmtConfig
