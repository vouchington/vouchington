import { describe, expect, it } from 'vitest'
import { createTranslator } from '@ts-shared/ui-messages'
import { catalogTreeForLocale } from '@ts-shared/ui-messages/load-catalog-json'
import {
  MODERATOR_ACTION_TYPES,
  type ModeratorActionType,
} from '@ts-shared/utils/moderation-catalogs'
import {
  moderationTransparencyCategoryLabel,
  moderatorActionLabel,
} from './moderation-transparency-labels'

const t = createTranslator('en-US', catalogTreeForLocale('en-US'))

describe('moderation transparency and modlog action labels', () => {
  it('maps every MODERATOR_ACTION_TYPES entry to a non-fallback human-readable label', () => {
    const fallback = t('extracted.shared.reportReasonFieldset.other_f97e9da0')
    const unmapped = MODERATOR_ACTION_TYPES.filter(actionType => {
      const actionLabel = moderatorActionLabel(actionType, t)
      const categoryLabel = moderationTransparencyCategoryLabel(actionType, t)
      return actionLabel === fallback || actionLabel.includes('_') || categoryLabel !== actionLabel
    })
    expect(unmapped).toEqual([])
  })

  it('uses the Spanish ban panel terminology for both moderation events', () => {
    const es = createTranslator('es', catalogTreeForLocale('es'))
    expect(moderatorActionLabel('ban', es)).toBe('Banear')
    expect(moderatorActionLabel('lift_ban', es)).toBe('Levantar baneo')
  })

  it('falls back to Other for an unknown action type without leaking raw codes', () => {
    expect(moderatorActionLabel('unknown_future_action' as ModeratorActionType, t)).toBe('Other')
  })
})
