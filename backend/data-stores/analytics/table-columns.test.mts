import { describe, expectTypeOf, it } from 'vitest'
import type { AnalyticsRecordDifferences } from './table-columns.mts'

interface Base {
  id: string
}
type UnionRecord = Base &
  ({ kind: 'a'; count: number; note?: string } | { kind: 'b'; count: number | null; seen: boolean })

describe('AnalyticsRecordDifferences', () => {
  it('is never when every union member is covered', () => {
    const columns = [
      { name: 'id', type: 'string', required: true },
      { name: 'kind', type: 'string', required: true },
      { name: 'count', type: 'long', required: false },
      { name: 'note', type: 'string', required: false },
      { name: 'seen', type: 'boolean', required: false },
    ] as const
    expectTypeOf<AnalyticsRecordDifferences<UnionRecord, typeof columns>>().toEqualTypeOf<never>()
  })

  it('names each way columns and record differ', () => {
    const columns = [
      { name: 'id', type: 'string', required: false },
      { name: 'kind', type: 'boolean', required: true },
      { name: 'count', type: 'long', required: true },
      { name: 'other', type: 'date', required: false },
    ] as const
    expectTypeOf<AnalyticsRecordDifferences<UnionRecord, typeof columns>>().toEqualTypeOf<
      | 'column-optional:id'
      | 'type:kind'
      | 'column-required:count'
      | 'missing-column:note'
      | 'missing-column:seen'
      | 'extra-column:other'
    >()
  })
})
