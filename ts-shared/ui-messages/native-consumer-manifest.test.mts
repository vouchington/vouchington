import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { NativeConsumerManifestEntry } from './native-consumer-manifest.mts'

describe('native consumer manifest', () => {
  const directory = new URL('./native-consumer-manifest/', import.meta.url)
  for (const file of readdirSync(directory)) {
    if (!file.endsWith('.mts') || file === 'types.mts') continue

    it(`keeps ${file} as one area in key order`, async () => {
      expect(file).toMatch(/^[a-z-]+-claims\.mts$/)
      const area: Record<string, readonly NativeConsumerManifestEntry[]> = await import(
        `./native-consumer-manifest/${file.slice(0, -4)}.mts`
      )
      const claims = Object.values(area).flat()
      const keys = claims.map(entry => entry.key)
      expect(keys).toEqual(keys.toSorted())
    })
  }
})
