import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ReviewExperiencePicker } from './review-experience-picker'
import { DEFAULT_READER_LIMITS } from '@ts-shared/utils/reader-limits'

const { fetchPosts, onError } = vi.hoisted(() => ({
  fetchPosts: vi.fn<VitestLooseMock>(),
  onError: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/posts'), async importOriginal => ({
  ...(await importOriginal()),
  fetchPosts,
}))
vi.mock(import('@/lib/on-error'), () => ({ default: onError }))
vi.mock(import('@/hooks/use-content-limits'), () => ({
  useContentLimits: () => ({
    review_experience_links_max_items: 1,
    post_images_max: 20,
    post_markdown_max_length: 40_000,
    copyright_claimant_targets_max: 20,
    follower_distribution_recipients_max: 100,
    reader: DEFAULT_READER_LIMITS,
  }),
}))
vi.mock(
  import('@/lib/auth/context'),
  () =>
    ({
      useOptionalAuth: () => ({ currentUser: { id: 'author' } }),
    }) as typeof import('@/lib/auth/context'),
)

describe('ReviewExperiencePicker', () => {
  beforeEach(() => {
    fetchPosts.mockReset()
    onError.mockReset()
  })

  it('pages through the author’s experiences, filters anonymity, and toggles a selection', async () => {
    const named = { id: 'named', title: 'A named experience', is_anonymous: false }
    const anonymous = { id: 'anonymous', title: 'An anonymous experience', is_anonymous: true }
    const next = { id: 'next', title: 'A second experience', is_anonymous: false }
    fetchPosts
      .mockResolvedValueOnce({
        posts: { named, anonymous },
        results: [{ id: named.id }, { id: anonymous.id }],
        page_info: { has_next_page: true, end_cursor: 'more' },
      })
      .mockResolvedValueOnce({
        posts: { next },
        results: [{ id: next.id }],
        page_info: { has_next_page: false, end_cursor: null },
      })
    const onChange = vi.fn<VitestLooseMock>()
    const { rerender } = render(
      <ReviewExperiencePicker
        isAnonymous={false}
        selected={[]}
        onChange={onChange}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Choose experiences' }))
    const option = await screen.findByRole('checkbox', { name: named.title })
    expect(screen.queryByRole('checkbox', { name: anonymous.title })).toBeNull()
    expect(fetchPosts).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ creator: 'author', post_types: ['experience'] }),
    )
    fireEvent.click(option)
    expect(onChange).toHaveBeenLastCalledWith([named])
    rerender(
      <ReviewExperiencePicker
        isAnonymous={false}
        selected={[named]}
        onChange={onChange}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByRole('checkbox', { name: next.title })).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: named.title }))
    expect(onChange).toHaveBeenLastCalledWith([])
    expect(fetchPosts).toHaveBeenNthCalledWith(2, expect.objectContaining({ after: 'more' }))
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
  })

  it('marks only authored experience titles with content language and direction', () => {
    render(
      <ReviewExperiencePicker
        isAnonymous={false}
        selected={[]}
        saved={[
          { id: 'empty', title: '', lingua_rs_detected_language: 'ar' },
          { id: 'named', title: 'رحلة', lingua_rs_detected_language: 'ar' },
        ]}
        onChange={vi.fn<() => void>()}
      />,
    )
    const fallback = screen.getByText('Untitled experience')
    expect(fallback).not.toHaveAttribute('lang')
    expect(fallback).not.toHaveAttribute('dir')
    const title = screen.getByText('رحلة')
    expect(title).toHaveAttribute('lang', 'ar')
    expect(title).toHaveAttribute('dir', 'rtl')
  })

  it('keeps saved experiences available to reselect without fetching candidates', () => {
    const saved = [{ id: 'saved', title: 'A saved experience' }]
    const onChange = vi.fn<VitestLooseMock>()
    const { rerender } = render(
      <ReviewExperiencePicker
        isAnonymous={false}
        selected={saved}
        saved={saved}
        onChange={onChange}
      />,
    )
    fireEvent.click(screen.getByRole('checkbox', { name: saved[0]!.title }))
    expect(onChange).toHaveBeenLastCalledWith([])
    rerender(
      <ReviewExperiencePicker
        isAnonymous={false}
        selected={[]}
        saved={saved}
        onChange={onChange}
      />,
    )
    const option = screen.getByRole('checkbox', { name: saved[0]!.title })
    expect(option).not.toBeChecked()
    fireEvent.click(option)
    expect(onChange).toHaveBeenLastCalledWith(saved)
    expect(fetchPosts).not.toHaveBeenCalled()
  })

  it('shows a load failure and lets the author retry', async () => {
    const failure = new Error('Request failed')
    fetchPosts.mockRejectedValueOnce(failure).mockResolvedValueOnce({
      posts: {},
      results: [],
      page_info: { has_next_page: false, end_cursor: null },
    })
    render(
      <ReviewExperiencePicker
        isAnonymous={false}
        selected={[]}
        onChange={vi.fn<VitestLooseMock>()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Choose experiences' }))
    await screen.findByRole('button', { name: 'Choose experiences' })
    expect(onError).toHaveBeenCalledWith(failure, { fallback: 'Could not load your experiences.' })
    fireEvent.click(screen.getByRole('button', { name: 'Choose experiences' }))
    expect(await screen.findByText('No matching experiences.')).toBeInTheDocument()
  })

  it('reserves room for saved links outside the current selection', async () => {
    const named = { id: 'named', title: 'A named experience', is_anonymous: false }
    fetchPosts.mockResolvedValueOnce({
      posts: { named },
      results: [{ id: named.id }],
      page_info: { has_next_page: false, end_cursor: null },
    })
    render(
      <ReviewExperiencePicker
        isAnonymous={false}
        selected={[]}
        preservedLinkCount={1}
        onChange={vi.fn<VitestLooseMock>()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Choose experiences' }))
    expect(await screen.findByRole('checkbox', { name: named.title })).toBeDisabled()
  })
})
