import type { Translator } from '@ts-shared/ui-messages'
import onError from '@/lib/on-error'

export function reportCardEditError(error: unknown, t: Translator) {
  onError(error, {
    fallback: t('extracted.my.cardsManager.failedToUpdateCard_595f6bd2'),
    displayMessageByCode: {
      CARD_DATE_ORDER_INVALID: t('settings.financialEdits.cardDates'),
      CARD_PARENT_UNAVAILABLE: t('settings.financialEdits.parentUnavailable'),
    },
  })
}

export function reportValuationAddError(error: unknown, t: Translator) {
  onError(error, {
    fallback: t('extracted.my.pointValuationsManager.failedToAddPointValuation_f5379775'),
    displayMessageByCode: {
      POINT_VALUATION_ALREADY_EXISTS: t('settings.financialEdits.duplicateValuation'),
    },
  })
}

export function reportStatusEditError(error: unknown, t: Translator) {
  onError(error, {
    fallback: t('extracted.my.rewardsProgramStatusesManager.failedToUpdateStatus_9e93be01'),
    displayMessageByCode: {
      REWARDS_STATUS_DATE_ORDER_INVALID: t('settings.financialEdits.statusDates'),
    },
  })
}
