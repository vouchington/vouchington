import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Vote-backed topic tagging during article sync requires registered entity-relation handlers.
import '../../backend/service-registrations/index.mts'
import { syncLocalArticles } from '../../backend/services/articles/sync.mts'
import { createTestUser } from '../../backend/test-helpers/index.mts'

const ARTICLES_DIR = join(import.meta.dirname, '..', '..', 'articles')

/** Committed articles that Playwright specs open by their fixed slugs. */
export const PLAYWRIGHT_COMMITTED_ARTICLE_FILES = [
  'about.md',
  'terms-of-service.md',
  'privacy-policy.md',
  'keyboard-shortcuts.md',
] as const

/**
 * Syncs the committed Playwright articles from `articles/` into Postgres via an isolated
 * temporary directory. Global setup runs it once, before any spec and before the anonymous
 * caches are cleared, so specs never race each other to create these fixed slugs.
 */
export async function syncCommittedArticles(): Promise<void> {
  const tempArticlesDir = await mkdtemp(join(tmpdir(), 'pw-committed-articles-'))
  try {
    await Promise.all(
      PLAYWRIGHT_COMMITTED_ARTICLE_FILES.map(filename =>
        copyFile(join(ARTICLES_DIR, filename), join(tempArticlesDir, filename)),
      ),
    )
    const admin = await createTestUser({ administrator: true })
    const sync = await syncLocalArticles(admin, tempArticlesDir)
    if (sync.summary.errored > 0) {
      throw new Error(`Committed article sync failed: ${JSON.stringify(sync)}`)
    }
  } finally {
    await rm(tempArticlesDir, { force: true, recursive: true })
  }
}
