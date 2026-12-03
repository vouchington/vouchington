import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Vote-backed topic tagging during article sync requires registered entity-relation handlers.
import '../../backend/service-registrations/index.mts'
import { syncLocalArticles } from '../../backend/services/articles/sync.mts'
import { createTestUser } from '../../backend/test-helpers/index.mts'

const ARTICLES_DIR = join(import.meta.dirname, '..', '..', 'articles')

/**
 * Syncs the named committed markdown files from `articles/` into Postgres via an
 * isolated temporary directory, retrying once on concurrent worker slug races.
 */
export async function syncCommittedArticles(
  filenames: readonly string[],
  tempDirPrefix: string,
): Promise<void> {
  const tempArticlesDir = await mkdtemp(join(tmpdir(), tempDirPrefix))
  try {
    await Promise.all(
      filenames.map(filename =>
        copyFile(join(ARTICLES_DIR, filename), join(tempArticlesDir, filename)),
      ),
    )
    const admin = await createTestUser({ administrator: true })
    const firstSync = await syncLocalArticles(admin, tempArticlesDir)
    if (firstSync.summary.errored > 0) {
      // Concurrent worker beforeAll may create the slug first; re-sync skips existing rows.
      const retrySync = await syncLocalArticles(admin, tempArticlesDir)
      if (retrySync.summary.errored > 0) {
        throw new Error(`Article sync failed (${tempDirPrefix}): ${JSON.stringify(retrySync)}`)
      }
    }
  } finally {
    await rm(tempArticlesDir, { force: true, recursive: true })
  }
}
