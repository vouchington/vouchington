import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { getLandingPageRowForUser } from './reads.mts'
import { invalidate } from '@services/entity-cache/invalidate'
import type { LandingPage } from './types.mts'

export async function setMyLandingPageDefault(
  userId: string,
  pageId: string,
): Promise<LandingPage> {
  await using query = await beginTransaction()
  const page = await updateLandingPageDefault(query, userId, pageId)
  await query.commit()
  await invalidate.users(userId)
  return page
}

async function updateLandingPageDefault(
  query: Awaited<ReturnType<typeof beginTransaction>>,
  userId: string,
  pageId: string,
): Promise<LandingPage> {
  await getLandingPageRowForUser(userId, pageId, { query })
  return replaceLandingPageDefault(query, userId, pageId)
}

async function replaceLandingPageDefault(
  query: Awaited<ReturnType<typeof beginTransaction>>,
  userId: string,
  pageId: string,
): Promise<LandingPage> {
  const { rows } = await query(sql`/* setMyLandingPageDefault */
      WITH cleared AS (
        UPDATE user_landing_pages
        SET is_default = FALSE
        WHERE user_id = ${userId} AND is_default AND id <> ${pageId}
        RETURNING 1
      ), done AS (
        SELECT count(*) AS n FROM cleared
      )
      UPDATE user_landing_pages
      SET is_default = TRUE
      FROM done
      WHERE id = ${pageId} AND user_id = ${userId} AND done.n >= 0
      RETURNING id, user_id, title, subtitle, slug, is_default, created_at, updated_at
    `)
  assert(rows[0], 404, 'Landing page not found')
  return rows[0] as LandingPage
}
