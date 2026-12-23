import { describe, expect, it } from 'vitest'
import { createTranslator } from '@ts-shared/ui-messages'
import { loadJsonMessages } from '@/lib/i18n/load-json-messages'
import { summarizeTopicImport } from '../topic-import-message'

const t = createTranslator('en', await loadJsonMessages('en'))

describe('summarizeTopicImport', () => {
  it('counts a repeated topic once and reports suggestions apart from follows', () => {
    expect(
      summarizeTopicImport(t, [
        { input: 'Delta SkyMiles', status: 'followed', entity_id: 'delta' },
        { input: 'AAdvantage', status: 'already_following', entity_id: 'aadvantage' },
        { input: 'No such topic', status: 'recommendation_created', recommendation_post_id: 'p1' },
        { input: 'delta skymiles', status: 'already_following', entity_id: 'delta' },
      ]),
    ).toStrictEqual({
      message: 'Now following: 1. Already followed: 1. Sent as suggestions: 1.',
      unfinished: [],
    })
  })

  it('does not report a name as failed when a repeat in other capitals was sent', () => {
    expect(
      summarizeTopicImport(t, [
        { input: 'New Idea', status: 'recommendation_created', recommendation_post_id: 'p1' },
        { input: 'new idea', status: 'error', error: 'boom' },
      ]),
    ).toStrictEqual({ message: 'Sent as suggestions: 1.', unfinished: [] })
  })

  it('returns each name that failed or was skipped once, and says why some were skipped', () => {
    expect(
      summarizeTopicImport(t, [
        { input: 'Tech', status: 'error', error: 'boom' },
        { input: 'Finance', status: 'skipped', error_code: 'RELATION_LIMIT_REACHED' },
        { input: 'finance', status: 'skipped', error_code: 'RELATION_LIMIT_REACHED' },
      ]),
    ).toStrictEqual({
      message: 'Not imported, still in the box: 2. 1 skipped because the follow limit was reached.',
      unfinished: ['Tech', 'Finance'],
    })
  })
})
