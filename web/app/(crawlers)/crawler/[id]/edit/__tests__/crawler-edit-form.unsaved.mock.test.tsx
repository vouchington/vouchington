import { crawlerEditNav } from '@/test-helpers/app/crawlers/crawler-edit-form.mock-support'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { asksThenStays, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { updateCrawler } from '@/lib/api/client/admin'
import { CrawlerEditForm } from '../crawler-edit-form'

vi.mock(import('@/lib/api/client/admin'), () => ({ updateCrawler: vi.fn<VitestLooseMock>() }))

describe('CrawlerEditForm with unsaved changes', () => {
  it('asks until the fields match the crawler or are saved', async () => {
    vi.mocked(updateCrawler).mockResolvedValue({} as never)
    renderWithSiteLink(
      <CrawlerEditForm
        crawlerId='crawler-1'
        crawler={{
          id: 'crawler-1',
          description: 'Old',
          crawler_type: 'fetch',
          priority: 1,
          css_selectors_to_remove: [],
          link_text_content_to_remove: [],
          link_hrefs_to_remove: [],
        }}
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
    fireEvent.submit(save)
    await waitFor(() => expect(crawlerEditNav.push).toHaveBeenCalled())
    expect(asksThenStays()).toBe(false)
  })
})
