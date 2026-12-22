import { readPool } from '@data-stores/psql'
import { expect, onTestFinished, vi } from 'vitest'

export function observeReplicaStatements(marker: string) {
  const spy = vi.spyOn(readPool, 'query')
  onTestFinished(() => spy.mockRestore())
  return (count = 0) => {
    const matches = spy.mock.calls.filter(([query]: [string | { text: string }, ...unknown[]]) => {
      const text = typeof query === 'string' ? query : query.text
      return text.includes(`/* ${marker} */`)
    })
    expect(matches).toHaveLength(count)
  }
}
