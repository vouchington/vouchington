import { describe, expect, it } from 'vitest'
import { createTranslator } from '@ts-shared/ui-messages'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { codeLabel } from '../code-label'
import { MEMBERSHIP_STATUS_LABEL_KEYS } from '../code-labels/membership-status'

const t = createTranslator('es', esMessages)

describe('codeLabel', () => {
  it('translates a code', () => {
    expect(codeLabel(MEMBERSHIP_STATUS_LABEL_KEYS, 'past_due', t)).toBe('Pago atrasado')
  })

  it('shows readable text for a code that a newer API sends', () => {
    expect(codeLabel(MEMBERSHIP_STATUS_LABEL_KEYS, 'in_grace' as 'active', t)).toBe('Desconocido')
  })
})
