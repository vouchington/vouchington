import { render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { ReportCountBadge } from '@/components/moderation/moderation-queue-badges'
import { BulkActionToolbar } from '@/components/moderation/bulk-action-toolbar'
import { ReviewContentCounter } from '@/components/posts/review-content-counter'
import { StarRating } from '@/components/posts/star-rating'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'

const noop = vi.fn<() => void>()

function renderInSpanish(children: React.ReactNode) {
  return render(<UiLocaleProvider uiLocale='es'>{children}</UiLocaleProvider>)
}

describe('counts in the language of the interface', () => {
  beforeAll(() => {
    mergeMessages('es', esMessages)
  })

  it('names one and several stars', () => {
    renderInSpanish(
      <StarRating
        rating={2}
        onChange={noop}
      />,
    )
    expect(screen.getByRole('radio', { name: '1 estrella' })).toBeVisible()
    expect(screen.getByRole('radio', { name: '2 estrellas' })).toBeChecked()
  })

  it('counts the words and sentences of a review', () => {
    renderInSpanish(
      <ReviewContentCounter
        charCount={4}
        wordCount={1}
        sentenceCount={2}
      />,
    )
    expect(screen.getByText('1 palabra')).toBeVisible()
    expect(screen.getByText('2 oraciones')).toBeVisible()
  })

  it.each([
    [1, '1 reporte'],
    [4, '4 reportes'],
  ])('counts %i reports', (count, text) => {
    renderInSpanish(<ReportCountBadge count={count} />)
    expect(screen.getByText(text)).toBeVisible()
  })

  it.each([
    ['dismiss', 'Confirma que quieres descartar 2 elementos seleccionados.'],
    ['remove', 'Confirma que quieres eliminar 2 elementos seleccionados.'],
  ] as const)('asks to confirm the %s action', (action, text) => {
    renderInSpanish(
      <BulkActionToolbar
        action={action}
        removeReason=''
        selectedCount={2}
        onActionChange={noop}
        onClearSelection={noop}
        onConfirm={noop}
      />,
    )
    expect(screen.getByText('2 elementos seleccionados')).toBeVisible()
    expect(screen.getByText(text)).toBeVisible()
  })
})
