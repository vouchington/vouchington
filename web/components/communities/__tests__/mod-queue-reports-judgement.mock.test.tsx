import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { CommunityModerationReport } from '@/types/api-responses'

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push: vi.fn<VitestLooseMock>() }),
    }) as unknown as typeof import('next/navigation'),
)

import { ModQueueReportDetails } from '../mod-queue-report-details'
import { ModQueueReports } from '../mod-queue-reports'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'

function makeReport(overrides?: Partial<CommunityModerationReport>): CommunityModerationReport {
  return {
    id: 'report-judgement-1',
    entity_type: 'post',
    entity_id: 'post-1',
    reason: 'spam',
    note: null,
    status: 'pending',
    target_label: 'Test Post',
    target_path: '/posts/post-1',
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  } as CommunityModerationReport
}

describe('ModQueueReports judgement', () => {
  it('shows the reason and the verdict in the language of the interface', () => {
    mergeMessages('es', esMessages)
    render(
      <UiLocaleProvider uiLocale='es'>
        <ModQueueReportDetails
          isBanEvasion={false}
          isStaff={false}
          report={makeReport({
            reason: 'harassment',
            judgement: {
              id: '00000000-0000-7000-8000-000000000303',
              recommended_action: 'no_action',
              public_response: 'Sin problema.',
              internal_response: '',
              is_stale: false,
              judged_report_count: 1,
              judged_report_count_capped: false,
              current_report_count: 1,
              current_report_count_capped: false,
            },
          })}
        />
      </UiLocaleProvider>,
    )

    expect(screen.getByText(/Acoso/)).toBeInTheDocument()
    expect(screen.getByText('Sin acción')).toBeInTheDocument()
  })

  it('renders stale judgement state on community report cards', () => {
    render(
      <ModQueueReports
        communitySlug='my-community'
        loading={null}
        onResolve={vi.fn<VitestLooseMock>()}
        onSelectionToggle={vi.fn<VitestLooseMock>()}
        reports={[
          makeReport({
            judgement: {
              id: '00000000-0000-7000-8000-000000000302',
              recommended_action: 'warn',
              public_response: 'Needs another look.',
              internal_response: 'Older report context.',
              is_stale: true,
              judged_report_count: 1000,
              judged_report_count_capped: true,
              current_report_count: 2000,
              current_report_count_capped: true,
            },
          }),
        ]}
        selectedIds={new Set()}
      />,
    )

    expect(screen.getByText('Warn', { selector: 'div' })).toBeInTheDocument()
    expect(screen.getByText('Outdated')).toBeInTheDocument()
    expect(screen.getByText('At judgement: 1K+ reports')).toBeInTheDocument()
    expect(screen.getByText('Current reports: 2K+ reports')).toBeInTheDocument()
  })
})
