import { expect } from 'vitest'

export async function drainStream(
  stream: AsyncGenerator<string[], void, unknown>,
): Promise<{ ids: Set<string>; batchSizes: number[] }> {
  const ids = new Set<string>()
  const batchSizes: number[] = []
  for await (const batch of stream) {
    expect(Array.isArray(batch)).toBe(true)
    batchSizes.push(batch.length)
    for (const id of batch) ids.add(id)
  }
  return { ids, batchSizes }
}
