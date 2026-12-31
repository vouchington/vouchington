import { CARD_DATE_ORDER_INVALID, CARD_PARENT_UNAVAILABLE } from '@modules/on-error/error-codes'
import { createCodedError } from '@vouchington/sentry'
import createHttpError from 'http-errors'

const individualCardConstraintErrors: Readonly<Record<string, () => Error>> = {
  '23514:individual_cards_date_order': () =>
    createCodedError(
      422,
      'The closing date cannot be before the opening date.',
      CARD_DATE_ORDER_INVALID,
    ),
  '23503:individual_cards_authorized_user_of_id_fkey': () =>
    createCodedError(422, 'Invalid authorized_user_of_card_id', CARD_PARENT_UNAVAILABLE),
  '23514:individual_cards_check1': () =>
    createHttpError(422, 'is_authorized_user must be true when authorized_user_of_card_id is set'),
}

export async function mapIndividualCardConstraintError<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (err) {
    const pgError = err as { code?: string; constraint?: string }
    const key =
      pgError.code && pgError.constraint ? `${pgError.code}:${pgError.constraint}` : undefined
    const domainError = key ? individualCardConstraintErrors[key] : undefined
    if (!domainError) throw err
    throw domainError()
  }
}
