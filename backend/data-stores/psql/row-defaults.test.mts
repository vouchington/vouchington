import { describe, expectTypeOf, it } from 'vitest'
import type { Post } from '@voucha/types/entities/post'
import type { QueryExecutor, QueryInput } from './types.mts'
import type * as Runtime from './runtime.mts'

declare const execute: QueryExecutor
declare const db: typeof Runtime

describe('PostgreSQL defaults', () => {
  it('requires an explicit row type before treating a result as a Post', () => {
    // Infer each default independently without executing any database queries.
    const defaults = (input: QueryInput) =>
      [execute(input), db.query(input), db.read(input), db.write(input)] as const
    type Row<I extends number> = Awaited<ReturnType<typeof defaults>[I]>['rows'][number]
    expectTypeOf<Post>().not.toBeAny()
    expectTypeOf<Row<0>>().not.toExtend<Post>()
    expectTypeOf<Row<1>>().not.toExtend<Post>()
    expectTypeOf<Row<2>>().not.toExtend<Post>()
    expectTypeOf<Row<3>>().not.toExtend<Post>()
    expectTypeOf<Row<number>>().not.toBeAny()
  })
})
