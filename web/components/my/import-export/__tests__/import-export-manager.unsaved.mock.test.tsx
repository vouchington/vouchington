import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { asksThenStays, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { importTopics } from '@/lib/api/client/import-export'
import { ImportExportManager } from '../import-export-manager'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/api/client/import-export'), () => ({
  importTopics: vi.fn<VitestLooseMock>(),
}))

describe('ImportExportManager with a pasted list', () => {
  it('asks until the list is cleared or imported', async () => {
    vi.mocked(importTopics).mockResolvedValue({
      results: [{ input: 'Tech', status: 'followed', entity_id: 'topic-1' }],
    } as never)
    renderWithSiteLink(<ImportExportManager feedType='topics' />)
    const list = screen.getByRole('textbox')
    const type = (value: string) => fireEvent.change(list, { target: { value } })
    expect(asksThenStays()).toBe(false)
    type('Tech')
    expect(asksThenStays()).toBe(true)
    type('')
    expect(asksThenStays()).toBe(false)
    type('Tech')
    fireEvent.click(screen.getByRole('button', { name: /import topics/i }))
    await waitFor(() => expect(list).toHaveValue(''))
    expect(asksThenStays()).toBe(false)
  })
})
