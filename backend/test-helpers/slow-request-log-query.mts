import { read } from '@data-stores/psql'

/** One real database query with a known annotation. */
export async function runSlowRequestLogTestQuery(): Promise<void> {
  await read(`/* slowRequestLogTest */ SELECT 1`)
}
