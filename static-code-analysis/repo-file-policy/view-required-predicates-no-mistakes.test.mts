import type { DeclaredConfig } from 'no-mistakes'
import { describe, expect, it } from 'vitest'
import { checkViewRequiredPredicates } from './view-required-predicates-no-mistakes.mts'

const lookupView = 'view_publicly_projected_image_placements'
const postView = 'view_public_posts'
const view = { definition: '', comment: null, materialized: false }
const schema = {
  views: {
    [lookupView]: view,
    [postView]: view,
    view_Reports: view,
    view_cost$: view,
    internal_posts: view,
    view_topic_totals: { ...view, materialized: true },
  },
}

function config(tables: string[]): DeclaredConfig {
  return {
    rules: [
      {
        rule: 'postgres-required-predicates',
        options: { relations: tables.map(table => ({ table })) },
      },
    ],
  }
}

describe('view lookup predicate coverage', () => {
  it('accepts the configured ordinary views and preserves the unquoted catalog scope', () => {
    expect(checkViewRequiredPredicates(schema, config([lookupView, postView]))).toEqual([])
  })

  it('reports a missing view lookup rule', () => {
    expect(checkViewRequiredPredicates(schema, { rules: [] })).toEqual([
      '::error::view lookup predicate rule is missing',
    ])
  })

  it('reports a view missing from the lookup rule', () => {
    expect(checkViewRequiredPredicates(schema, config([lookupView]))).toEqual([
      '::error::missing view lookup predicate for view_public_posts',
    ])
  })

  it('reports a stale view in the lookup rule', () => {
    expect(
      checkViewRequiredPredicates(schema, config([lookupView, postView, 'view_old_posts'])),
    ).toEqual(['::error::stale view lookup predicate for view_old_posts'])
  })

  it('reports duplicate view entries', () => {
    expect(checkViewRequiredPredicates(schema, config([lookupView, postView, postView]))).toEqual([
      '::error::duplicate view lookup predicate configuration',
    ])
  })
})
