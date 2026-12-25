import { beforeAll, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { Priority } from './priority'

describe('Priority', () => {
  beforeAll(() => {
    mergeMessages('es', esMessages)
  })

  it('translates the choices and keeps the code as the value', () => {
    render(
      <UiLocaleProvider uiLocale='es'>
        <Priority />
      </UiLocaleProvider>,
    )
    expect(screen.getByRole('option', { name: 'Crítica' })).toHaveValue('critical')
    expect(screen.getByRole('combobox')).toHaveValue('medium')
  })
})
