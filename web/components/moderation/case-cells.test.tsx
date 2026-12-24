import { beforeAll, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { toModerationAppealSummary } from '@/types/appeals'
import { makeAppeal } from '@/test-helpers/appeals-client-fixtures'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { CaseAiRecommendation, CaseCells } from './case-cells'

describe('case cells in Spanish', () => {
  beforeAll(() => {
    mergeMessages('es', esMessages)
  })

  it('translates the status of an appeal', () => {
    render(
      <UiLocaleProvider uiLocale='es'>
        <table>
          <tbody>
            <tr>
              <CaseCells summary={toModerationAppealSummary(makeAppeal({ status: 'pending' }))} />
            </tr>
          </tbody>
        </table>
      </UiLocaleProvider>,
    )
    expect(screen.getByText('Pendiente')).toBeInTheDocument()
  })

  it('translates the action that the AI draft recommends', () => {
    render(
      <UiLocaleProvider uiLocale='es'>
        <CaseAiRecommendation
          hasDraft
          action='annotate'
        />
      </UiLocaleProvider>,
    )
    expect(screen.getByText('IA: Anotar')).toBeInTheDocument()
  })
})
