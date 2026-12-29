import '@/test-helpers/i18n/mock-json-messages'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { emptyUrlListResponse } from '@/lib/api/url-query-min-length'
import * as events from '@/lib/api/client/events'
import UrlsPage from './page'

vi.mock(import('next/navigation'), async original => ({ ...(await original()), ...navMockModule }))
vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>().mockResolvedValue({ id: 'reader' }),
}))
vi.mock(import('@/lib/api/server/urls'), () => ({ getUrls: async () => emptyUrlListResponse() }))

describe('URLs page', () => {
  it('attributes only submitted URL queries to the URLs page', async () => {
    using queue = vi.spyOn(events, 'queueEvent').mockImplementation(() => {})
    render(await UrlsPage({ searchParams: Promise.resolve({ query: 'example.org' }) }))
    const input = screen.getByDisplayValue('example.org')
    fireEvent.change(input, { target: { value: 'example.com' } })
    expect(queue).not.toHaveBeenCalled()
    fireEvent.submit(input.closest('form')!)
    expect(queue).toHaveBeenCalledExactlyOnceWith({
      type: 'search',
      search_kind: 'urls',
      search_text: 'example.com',
    })
  })
})
