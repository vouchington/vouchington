import createHttpError from 'http-errors'

const individualCardConstraintErrors: Readonly<Record<string, string>> = {
  '23514:individual_cards_date_order': 'The closing date cannot be before the opening date.',
  '23503:individual_cards_authorized_user_of_id_fkey': 'Invalid authorized_user_of_card_id',
  '23514:individual_cards_check1':
    'is_authorized_user must be true when authorized_user_of_card_id is set',
}

export async function mapIndividualCardConstraintError<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (err) {
    const pgError = err as { code?: string; constraint?: string }
    const key =
      pgError.code && pgError.constraint ? `${pgError.code}:${pgError.constraint}` : undefined
    const message = key ? individualCardConstraintErrors[key] : undefined
    if (!message) throw err
    throw createHttpError(422, message)
  }
}
