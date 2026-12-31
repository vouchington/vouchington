import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { createTranslator } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import {
  reportCardEditError,
  reportStatusEditError,
  reportValuationAddError,
} from './financial-edit-errors'

const t = createTranslator('en', enMessages)

describe('Financial edit messages', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    {
      report: reportCardEditError,
      status: 422,
      code: 'CARD_DATE_ORDER_INVALID',
      message:
        'The closing date can’t be before the opening date. Copy your changes and reload to check the saved dates.',
    },
    {
      report: reportCardEditError,
      status: 422,
      code: 'CARD_PARENT_UNAVAILABLE',
      message:
        'The selected card is no longer available. Clear the selection or choose another card.',
    },
    {
      report: reportStatusEditError,
      status: 422,
      code: 'REWARDS_STATUS_DATE_ORDER_INVALID',
      message:
        'The end date can’t be before the start date. Copy your changes and reload to check the saved dates.',
    },
    {
      report: reportValuationAddError,
      status: 409,
      code: 'POINT_VALUATION_ALREADY_EXISTS',
      message: 'You already have a value for this program. Edit the existing value instead.',
    },
  ])('uses the $code explanation only for that code', ({ report, status, code, message }) => {
    const show = vi.spyOn(toast, 'error').mockReturnValue('toast')
    report(new ApiError('Server message', status, { code }), t)
    expect(show).toHaveBeenCalledExactlyOnceWith(message)
    report(new ApiError('Server message', status, { code: 'UNRELATED' }), t)
    expect(show).toHaveBeenLastCalledWith('Server message')
  })
})
