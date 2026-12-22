import type { TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import { describe, expect, it, vi } from 'vitest'
import {
  listNotificationEmailCandidates,
  type NotificationEmailCleanupName,
} from '../cleanup-notification-email-candidates.mts'

const targets = {
  ses_bounce_events: { table: 'amazon_ses_bounce_events' },
  moderation_email_sends: { table: 'user_moderation_email_sends' },
  system_pruned_notifications: { reason: 'system_pruned' },
  user_deleted_notifications: { reason: 'user_deleted' },
} satisfies Record<NotificationEmailCleanupName, { table: string } | { reason: string }>

const cutoff = new Date('2025-03-01T00:00:00Z')
const start = new Date('2025-01-01T00:00:00Z')
const cursor = {
  cursor_at: '2025-02-01 00:00:00.123456+00',
  cursor_notification_id: crypto.randomUUID(),
  cursor_notification_partition_id: crypto.randomUUID(),
  sweep_cutoff_at: cutoff,
}

describe.each(Object.keys(targets) as NotificationEmailCleanupName[])('%s candidate SQL', name => {
  const target = targets[name]
  for (const lower of [undefined, start]) {
    const bounds = lower ? [cutoff, lower] : [cutoff]
    const range = lower ? 'bounded' : 'upper bound only'
    const pages = 'table' in target ? [false] : [false, true]
    it.each(pages)(`${range}, continuation %s`, async continuation => {
      const query = vi
        .fn<(sql: string, values: unknown[]) => Promise<unknown>>()
        .mockResolvedValue({ rows: [] })
      await listNotificationEmailCandidates(
        query as unknown as TransactionQuery,
        name,
        cutoff,
        7,
        continuation ? cursor : undefined,
        lower,
      )
      const position = continuation
        ? [cursor.cursor_at, cursor.cursor_notification_id, cursor.cursor_notification_partition_id]
        : []
      const tuple = lower
        ? '($3::timestamptz, $4::uuid, $5::uuid)'
        : '($2::timestamptz, $3::uuid, $4::uuid)'
      const values = [...bounds, ...position, 7]
      expect(query.mock.calls).toEqual([
        'table' in target
          ? [
              `/* listNotificationEmailRetentionCandidates */
     SELECT source.id, NULL::text AS position_at
     FROM ${target.table} source
     WHERE source.id < $1::uuid${lower ? '\n       AND source.id >= $2::uuid' : ''}
     ORDER BY source.id LIMIT ${lower ? '$3' : '$2'}`,
              [...bounds.map(date => getMinUuidv7ForDate(date)), 7],
            ]
          : [
              `/* listNotificationEmailRetentionCandidates */
     SELECT source.user_id, source.id, source.deleted_at::text AS position_at
     FROM notifications source
     WHERE source.deleted_at < $1::timestamptz AND source.deleted_at IS NOT NULL AND source.delete_reason = '${target.reason}'
       AND source.event_key IS NULL AND source.entity_type <> 'copyright_notice'${lower ? '\n       AND source.deleted_at >= $2::timestamptz' : ''}${continuation ? `\n       AND (source.deleted_at, source.id, source.user_id) > ${tuple}` : ''}
     ORDER BY source.deleted_at, source.id, source.user_id LIMIT $${values.length}`,
              values,
            ],
      ])
    })
  }
})
