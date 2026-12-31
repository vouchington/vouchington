import type { SomeDraft } from '@/hooks/use-row-drafts'
import type { IndividualCard, UpdateMyCardBody } from '@/types/my'
import type { CardEditForm } from './types'
import { majorUnitsInputValue } from '@/lib/money'
import { parseMajorUnitsToMoney } from '@ts-shared/money'
import { normalizeLocalizedMajorUnitDraft } from '@vouchington/utils/money-format'

export const EMPTY_CARD_EDIT_FORM: CardEditForm = {
  opened_on: '',
  closed_on: '',
  received_sign_up_bonus_on: '',
  credit_limit: '',
  currency: 'usd',
  is_authorized_user: false,
  authorized_user_of_card_id: '',
  note: '',
}

export function cardToEditForm(card: IndividualCard, locale: string): CardEditForm {
  return {
    opened_on: card.opened_on ?? '',
    closed_on: card.closed_on ?? '',
    received_sign_up_bonus_on: card.received_sign_up_bonus_on ?? '',
    credit_limit: card.credit_limit ? majorUnitsInputValue(card.credit_limit, locale) : '',
    currency: card.credit_limit?.currency ?? 'usd',
    is_authorized_user: card.is_authorized_user,
    authorized_user_of_card_id: card.authorized_user_of_card_id ?? '',
    note: card.note ?? '',
  }
}

/** Whether a kept draft holds typed text that its card does not. */
export function hasTypedCardDraft(
  some: SomeDraft<CardEditForm>,
  cards: IndividualCard[],
  locale: string,
) {
  return some((id, draft) => {
    const card = cards.find(item => item.id === id)
    if (!card) return false
    const saved = cardToEditForm(card, locale)
    return draft.note !== saved.note || draft.credit_limit !== saved.credit_limit
  })
}

export function buildCardUpdatePayload(
  original: IndividualCard | undefined,
  editForm: CardEditForm,
  locale: string,
  retry?: ReadonlySet<string>,
): UpdateMyCardBody | null | 'invalid-credit-limit' {
  const payload: UpdateMyCardBody = {}
  const opened_on = editForm.opened_on || null
  const closed_on = editForm.closed_on || null
  const received_sign_up_bonus_on = editForm.received_sign_up_bonus_on || null
  const creditLimitDraft = editForm.credit_limit.trim()
  let credit_limit: ReturnType<typeof parseMajorUnitsToMoney> | null
  try {
    credit_limit =
      creditLimitDraft === ''
        ? null
        : parseMajorUnitsToMoney(
            normalizeLocalizedMajorUnitDraft(creditLimitDraft, locale),
            editForm.currency,
          )
  } catch {
    return 'invalid-credit-limit'
  }
  const authorized_user_of_card_id = editForm.authorized_user_of_card_id || null
  const note = editForm.note || null
  if (!original || retry?.has('opened_on') || opened_on !== original.opened_on)
    payload.opened_on = opened_on
  if (!original || retry?.has('closed_on') || closed_on !== original.closed_on)
    payload.closed_on = closed_on
  if (
    !original ||
    retry?.has('received_sign_up_bonus_on') ||
    received_sign_up_bonus_on !== original.received_sign_up_bonus_on
  ) {
    payload.received_sign_up_bonus_on = received_sign_up_bonus_on
  }
  if (!original || retry?.has('credit_limit') || !sameMoney(credit_limit, original.credit_limit)) {
    payload.credit_limit = credit_limit
  }
  if (
    !original ||
    retry?.has('is_authorized_user') ||
    editForm.is_authorized_user !== original.is_authorized_user
  ) {
    payload.is_authorized_user = editForm.is_authorized_user
    if (!editForm.is_authorized_user && original?.authorized_user_of_card_id) {
      payload.authorized_user_of_card_id = null
    }
  }
  if (
    !original ||
    retry?.has('authorized_user_of_card_id') ||
    authorized_user_of_card_id !== original.authorized_user_of_card_id
  ) {
    payload.authorized_user_of_card_id = authorized_user_of_card_id
  }
  if (!original || retry?.has('note') || note !== original.note) payload.note = note
  return Object.keys(payload).length === 0 ? null : payload
}

function sameMoney(
  left: UpdateMyCardBody['credit_limit'],
  right: IndividualCard['credit_limit'],
): boolean {
  return (
    left === right ||
    (left !== null &&
      left !== undefined &&
      right !== null &&
      left.amount === right.amount &&
      left.currency === right.currency)
  )
}
