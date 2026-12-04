import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as oxfmt from 'oxfmt'
import { describe, expect, it, vi } from 'vitest'
import { writeNoMistakesCatalog } from './no-mistakes-catalog.mts'

vi.mock(import('oxfmt'), { spy: true })

describe('no-mistakes catalog formatter failure', () => {
  it('reports formatter diagnostics and preserves the existing catalog', async () => {
    const root = await mkdtemp(join(tmpdir(), 'no-mistakes-catalog-'))
    try {
      const filename = 'no-mistakes-catalog.json'
      const path = join(root, filename)
      const existing = '{}\n'
      await writeFile(path, existing)
      const failure = await oxfmt.format(path, '{')
      vi.mocked(oxfmt.format).mockResolvedValueOnce(failure)

      await expect(
        writeNoMistakesCatalog({
          catalog: {
            formatVersion: 2,
            coverage: 'complete',
            schema: 'public',
            currentDatabase: 'voucha',
            enums: {},
            functions: {},
            tables: {},
            views: {},
          },
          root,
        }),
      ).rejects.toThrow(
        `oxfmt failed to format ${path}:\n${failure.errors.map(error => error.message).join('\n')}`,
      )
      expect(await readFile(path, 'utf8')).toBe(existing)
      expect(await readdir(root)).toEqual([filename])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
