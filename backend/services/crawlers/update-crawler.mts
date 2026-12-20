import { recordModeratorAction } from '@services/moderator-actions'
import { crawlerHistorySnapshot } from './history.mts'
import type { PrivateUser } from '@services/users/types'
import { isUUID } from '@modules/utils'
import { runWithTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { getCrawlerById, toCrawler } from './get.mts'
import assert from 'http-assert'
import createError from 'http-errors'
import type { UpdateCrawlerUpdates, Crawler } from './types.mts'
import sql from 'sql-template-strings'
import { validateCrawlerUpdates } from './update-crawler-validation.mts'

export { updateCrawlerCssSelectorsByHostname } from './update-crawler-css-selectors.mts'

export const updateCrawler = async (
  updater: PrivateUser,
  crawlerId: string,
  updates: UpdateCrawlerUpdates,
): Promise<Crawler> => {
  assert(crawlerId, 422, 'Crawler ID is required')
  if (!isUUID(crawlerId)) throw createError(422, `Invalid crawler ID: ${crawlerId}`)

  const hostnameId = resolveUpdateHostnameId(updates)
  const hasUpdates =
    hostnameId !== undefined ||
    updates.description !== undefined ||
    updates.crawler_type !== undefined ||
    updates.priority !== undefined ||
    updates.css_selectors_to_remove !== undefined ||
    updates.link_text_content_to_remove !== undefined ||
    updates.link_hrefs_to_remove !== undefined ||
    updates.content_selectors !== undefined ||
    updates.referral_program_id !== undefined

  if (!hasUpdates) {
    const crawler = await getCrawlerById(crawlerId)
    if (!crawler) throw createError(404, `Crawler not found: ${crawlerId}`)
    return crawler
  }

  return runWithTransaction(undefined, async (transaction: TransactionQuery) => {
    const {
      rows: [prior],
    } = await transaction<{ referral_program_topic_id: string | null }>(
      sql`/* updateCrawler:priorReferralProgram */
        SELECT referral_program_topic_id FROM hostname_crawler_configurations
        WHERE id = ${crawlerId} AND deleted_at IS NULL`,
    )
    if (!prior) throw createError(404, `Crawler not found: ${crawlerId}`)
    await validateCrawlerUpdates(updates, transaction)
    const query = sql`/* updateCrawler */ UPDATE hostname_crawler_configurations SET updated_by_id = ${updater.id}`
    if (hostnameId !== undefined) query.append(sql`, hostname_id = ${hostnameId}`)
    if (updates.description !== undefined) query.append(sql`, description = ${updates.description}`)
    if (updates.crawler_type !== undefined)
      query.append(sql`, crawler_type = ${updates.crawler_type}`)
    if (updates.priority !== undefined) query.append(sql`, priority = ${updates.priority}`)
    if (updates.css_selectors_to_remove !== undefined) {
      query.append(sql`, css_selectors_to_remove = ${updates.css_selectors_to_remove}`)
    }
    if (updates.link_text_content_to_remove !== undefined) {
      query.append(sql`, link_text_content_to_remove = ${updates.link_text_content_to_remove}`)
    }
    if (updates.link_hrefs_to_remove !== undefined) {
      query.append(sql`, link_hrefs_to_remove = ${updates.link_hrefs_to_remove}`)
    }
    if (updates.content_selectors !== undefined) {
      query.append(sql`, content_selectors = ${updates.content_selectors}`)
    }
    if (updates.referral_program_id !== undefined) {
      query.append(sql`, referral_program_topic_id = ${updates.referral_program_id}`)
    }
    query.append(sql`
    WHERE id = ${crawlerId} AND deleted_at IS NULL
    RETURNING id, hostname_id, description, crawler_type, priority,
      css_selectors_to_remove, link_text_content_to_remove, link_hrefs_to_remove,
      content_selectors, referral_program_topic_id AS referral_program_id,
      created_at, updated_at, deleted_at,
      json_build_object(
        'hostname_id', old.hostname_id, 'description', old.description,
        'crawler_type', old.crawler_type, 'priority', old.priority,
        'css_selectors_to_remove', old.css_selectors_to_remove,
        'link_text_content_to_remove', old.link_text_content_to_remove,
        'link_hrefs_to_remove', old.link_hrefs_to_remove,
        'content_selectors', old.content_selectors,
        'referral_program_id', old.referral_program_topic_id, 'deleted_at', old.deleted_at
      ) AS previous
  `)

    const { rows } = await write(query, { query: transaction })
    const updated = rows[0]
    if (!updated) throw createError(404, `Crawler not found: ${crawlerId}`)
    const previous = toCrawler(updated.previous as Record<string, unknown>)
    if (
      updates.referral_program_id !== undefined &&
      previous.referral_program_id !== prior.referral_program_topic_id &&
      previous.referral_program_id !== updates.referral_program_id &&
      previous.referral_program_id !== null
    )
      throw createError(409, 'Crawler referral program changed during update')
    const crawler = toCrawler(updated)
    await recordModeratorAction(
      updater.id,
      {
        actionType: 'crawler_update',
        crawlerId,
        metadata: {
          before: crawlerHistorySnapshot(previous),
          after: crawlerHistorySnapshot(crawler),
        },
      },
      { query: transaction },
    )
    return crawler
  })
}

function resolveUpdateHostnameId(updates: UpdateCrawlerUpdates): string | undefined {
  if (updates.hostname_id) return updates.hostname_id
  return undefined
}
