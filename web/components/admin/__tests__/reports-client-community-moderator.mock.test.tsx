import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from 'vouchington-tooling/next-navigation-mock'

createNavMock()

vi.mock(import('@/lib/api/client/post-mutations'), () => ({
  deletePost: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/reports'), () => ({
  resolveModerationReport: vi.fn<VitestLooseMock>(),
  rerunReportJudgement: vi.fn<VitestLooseMock>(),
  getReportJudgementRun: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<VitestLooseMock>(),
  onSuccess: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

import { ReportsClient } from '../reports-client'
import {
  makeCluster,
  makeClusteredReportsResponse,
} from '@/test-helpers/components/reports-client-clustered-fixtures'

describe('ReportsClient community moderator reports', () => {
  it('badges clusters about a community moderator and offers the filter', () => {
    window.history.pushState({}, '', '/reports')
    render(
      <ReportsClient
        viewerTier='staff'
        data={{
          ...makeClusteredReportsResponse(),
          results: [makeCluster({ about_community_moderator: true })],
          duplicate_clusters: [],
        }}
      />,
    )

    expect(screen.getByText('About community moderator')).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Only reports about community moderators' }),
    ).toHaveAttribute('href', '/reports?cluster=entity&about_community_moderator=true')
  })
})
