import { write } from '@data-stores/psql'
import { isUniqueViolation } from '@vouchington/postgres'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import {
  landingPageSlugTakenError,
  validateLandingPageSlug,
  validateSubtitle,
  validateTitle,
} from './shared.mts'
import { getLandingPageRowForUser } from './reads.mts'
import { invalidate } from '@services/entity-cache/invalidate'
import type { LandingPage } from './types.mts'

export async function updateMyLandingPage(
  userId: string,
  pageId: string,
  input: { title?: string; subtitle?: string | null; slug?: string },
  preloadedPage?: LandingPage,
): Promise<LandingPage> {
  if (preloadedPage) {
    assert(
      preloadedPage.id === pageId && preloadedPage.user_id === userId,
      404,
      'Landing page not found',
    )
  } else {
    await getLandingPageRowForUser(userId, pageId)
  }

  const title = input.title !== undefined ? validateTitle(input.title) : undefined
  const subtitle = input.subtitle !== undefined ? validateSubtitle(input.subtitle) : undefined
  const slug = input.slug !== undefined ? validateLandingPageSlug(input.slug) : undefined

  try {
    const { rows } = await write(sql`/* updateMyLandingPage */
      UPDATE user_landing_pages
      SET
        title = CASE WHEN ${title !== undefined} THEN ${title ?? null} ELSE title END,
        subtitle = CASE WHEN ${subtitle !== undefined} THEN ${subtitle ?? null} ELSE subtitle END,
        slug = CASE WHEN ${slug !== undefined} THEN ${slug ?? null} ELSE slug END
      WHERE id = ${pageId} AND user_id = ${userId}
      RETURNING id, user_id, title, subtitle, slug, is_default, created_at, updated_at
    `)

    assert(rows[0], 404, 'Landing page not found')
    await invalidate.users(userId)
    return rows[0] as LandingPage
  } catch (err: unknown) {
    if (isUniqueViolation(err)) {
      throw landingPageSlugTakenError()
    }
    throw err
  }
}
