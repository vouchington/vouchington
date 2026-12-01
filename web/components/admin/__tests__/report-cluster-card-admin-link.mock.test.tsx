import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { navMockModule } from 'vouchington-tooling/next-navigation-mock'
import { makeCluster } from '@/test-helpers/components/reports-client-clustered-fixtures'
import { ReportClusterCard } from '../report-cluster-card'

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

function renderCard(canRemove: boolean, cluster = makeCluster()) {
  render(
    <ReportClusterCard
      active={false}
      cluster={cluster}
      canRemove={canRemove}
      disabled={false}
      loadingAction={null}
      onActiveChange={vi.fn<() => void>()}
      onDismiss={vi.fn<() => void>()}
      onRemoveTarget={vi.fn<() => void>()}
      onReview={vi.fn<() => void>()}
      onRerun={vi.fn<() => void>()}
      onWarn={vi.fn<() => void>()}
      onBanEvasionAction={vi.fn<() => void>()}
      rerunningReportId={null}
      uiLocale='en-US'
    />,
  )
}

describe('ReportClusterCard admin link', () => {
  it('links administrators to the post page that carries the removal actions', () => {
    renderCard(true)

    expect(screen.getByRole('link', { name: 'Open admin' })).toHaveAttribute(
      'href',
      '/discussion/reported-post',
    )
  })

  it('offers a plain target link instead of a dead-end admin link without removal rights', () => {
    renderCard(false)

    expect(screen.queryByRole('link', { name: 'Open admin' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Open target' })).toHaveAttribute(
      'href',
      '/discussion/reported-post',
    )
  })

  it('sends a moderator to the public profile, not the administrator-only user admin page', () => {
    const userCluster = makeCluster({
      entity_type: 'user',
      target_path: '/user/reported',
      admin_action_path: '/user/reported/admin',
    })
    renderCard(false, userCluster)

    expect(screen.queryByRole('link', { name: 'Open admin' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Open target' })).toHaveAttribute(
      'href',
      '/user/reported',
    )
  })

  it('keeps the user admin page for administrators', () => {
    const userCluster = makeCluster({
      entity_type: 'user',
      target_path: '/user/reported',
      admin_action_path: '/user/reported/admin',
    })
    renderCard(true, userCluster)

    expect(screen.getByRole('link', { name: 'Open admin' })).toHaveAttribute(
      'href',
      '/user/reported/admin',
    )
  })
})
