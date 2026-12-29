import { crawlerEditNav } from '@/test-helpers/app/crawlers/crawler-edit-form.mock-support'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { asksThenStays, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { updateCrawler } from '@/lib/api/client/admin'
import { CrawlerEditForm } from '../crawler-edit-form'

vi.mock(import('@/lib/api/client/admin'), () => ({ updateCrawler: vi.fn<VitestLooseMock>() }))

const crawler = {
  id: 'crawler-1',
  description: 'Old',
  crawler_type: 'fetch' as const,
  priority: 1,
  css_selectors_to_remove: [],
  link_text_content_to_remove: [],
  link_hrefs_to_remove: [],
}

describe('CrawlerEditForm with unsaved changes', () => {
  it('does not ask when the reader cancels typed text', () => {
    renderWithSiteLink(
      <CrawlerEditForm
        crawlerId='crawler-1'
        crawler={crawler}
      />,
    )
    fireEvent.change(screen.getByLabelText(/description/i, { selector: '#description' }), {
      target: { value: 'New' },
    })
    fireEvent.click(screen.getByRole('link', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(asksThenStays()).toBe(true)
  })

  it('asks until the fields match the crawler or are saved', async () => {
    vi.mocked(updateCrawler)
      .mockRejectedValueOnce(new Error('failed'))
      .mockResolvedValue({ crawler: { ...crawler, crawler_type: 'automation' } })
    renderWithSiteLink(
      <CrawlerEditForm
        crawlerId='crawler-1'
        crawler={crawler}
      />,
    )
    const description = screen.getByLabelText(/description/i, { selector: '#description' })
    const save = document.querySelector('form')!
    expect(asksThenStays()).toBe(false)
    fireEvent.change(description, { target: { value: 'New' } })
    expect(asksThenStays()).toBe(true)
    fireEvent.change(description, { target: { value: 'Old' } })
    expect(asksThenStays()).toBe(false)
    fireEvent.change(screen.getByLabelText('Crawler Type'), { target: { value: 'automation' } })
    expect(asksThenStays()).toBe(true)
    await act(async () => {
      fireEvent.submit(save)
    })
    expect(asksThenStays()).toBe(true)
    fireEvent.submit(save)
    await waitFor(() => expect(crawlerEditNav.push).toHaveBeenCalled())
    expect(asksThenStays()).toBe(false)
  })
})
