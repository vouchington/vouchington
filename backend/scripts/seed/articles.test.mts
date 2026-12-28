import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getPostByAny } from '@services/posts/get'
import { seedArticles } from './articles.mts'

describe('seedArticles', () => {
  it('creates valid articles using the seeded official administrator user', async () => {
    const articlesDir = await mkdtemp(join(tmpdir(), 'seed-articles-valid-'))
    const slug = `seed-article-${randomUUID()}`

    try {
      await writeFile(
        join(articlesDir, 'valid.md'),
        `---\ntitle: Seed Article Test\nslug: ${slug}\npost_type: article\n---\n\nSeed body.`,
      )

      const result = await seedArticles(articlesDir)

      expect(result.summary).toMatchObject({ created: 1, errored: 0 })
      const post = await getPostByAny(slug)
      expect(post).not.toBeNull()
      expect(post?.post_type).toBe('article')
    } finally {
      await rm(articlesDir, { force: true, recursive: true })
    }
  })

  it('throws with failing filenames when any article fails to sync', async () => {
    const articlesDir = await mkdtemp(join(tmpdir(), 'seed-articles-invalid-'))

    try {
      await writeFile(
        join(articlesDir, 'broken.md'),
        `---\ntitle: Broken Article\nslug: broken-${randomUUID()}\npost_type: discussion\n---\n\nBody.`,
      )

      await expect(seedArticles(articlesDir)).rejects.toThrow(/broken\.md/)
    } finally {
      await rm(articlesDir, { force: true, recursive: true })
    }
  })
})
