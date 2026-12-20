/// <reference lib="esnext" />
'use strict'

// backend/.dependency-cruiser.cjs follows fixture tests so this includes their direct imports.
/** @type {import('dependency-cruiser').IForbiddenRuleType} */
const noApiFixturesTypescriptReachability = {
  name: 'no-api-fixtures-typescript-reachability',
  comment: 'API fixture helpers must not import the TypeScript compiler at runtime.',
  severity: 'error',
  from: { path: '^backend/test-helpers/api-fixtures/' },
  to: {
    dependencyTypesNot: ['type-only'],
    // Match both direct `typescript` and `@typescript/typescript6` imports as well as
    // their pnpm store realpaths (`.pnpm/@typescript+typescript6@.../node_modules/@typescript/typescript6`
    // and `.pnpm/typescript@.../node_modules/typescript`).
    path: '^node_modules/(?:typescript|@typescript/typescript6|\\.pnpm/@typescript\\+typescript6@[^/]+/node_modules/@typescript/typescript6|\\.pnpm/typescript@[^/]+/node_modules/typescript)(?:/|$)',
  },
}

module.exports = { noApiFixturesTypescriptReachability }
