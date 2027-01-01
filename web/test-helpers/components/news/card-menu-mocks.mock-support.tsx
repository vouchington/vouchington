import { vi } from 'vitest'

// The card header and its menu load these lazily. Tests that render it for something else
// replace them.
vi.mock(import('@/components/shared/follower-share-actions'), () => ({
  FollowerShareActions: () => <span hidden />,
}))

vi.mock(import('@/components/shared/report-menu-item'), () => ({
  ReportMenuItem: () => <span hidden />,
  ReportMenuKebab: () => (
    <button
      type='button'
      aria-label='Report'
    />
  ),
}))

vi.mock(import('@/components/lists/add-to-list-menu-item'), () => ({
  AddToListMenuItem: () => <span hidden />,
}))

vi.mock(import('@/components/tags/add-tag-form'), () => ({
  AddTagForm: () => <span hidden />,
}))
