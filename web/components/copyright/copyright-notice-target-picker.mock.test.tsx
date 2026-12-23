import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CopyrightTargetLookupError } from '@/lib/api/client/copyright-target-lookup-error'
import {
  resolveCopyrightNoticeTargets,
  type CopyrightNoticeResolvedTarget,
} from '@/lib/api/client/copyright-notice-targets'
import { CopyrightNoticeTargetPicker } from './copyright-notice-target-picker'

configure({ testIdAttribute: 'data-pw' })

vi.mock(import('@/lib/api/client/copyright-notice-targets'), async importOriginal => ({
  ...(await importOriginal()),
  resolveCopyrightNoticeTargets: vi.fn<typeof resolveCopyrightNoticeTargets>(),
}))

const mockResolveTargets = vi.mocked(resolveCopyrightNoticeTargets)

describe('CopyrightNoticeTargetPicker', () => {
  it('discards a response for a URL that has since changed', async () => {
    const first = deferred<Awaited<ReturnType<typeof resolveCopyrightNoticeTargets>>>()
    const second = deferred<Awaited<ReturnType<typeof resolveCopyrightNoticeTargets>>>()
    mockResolveTargets.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const onChange = vi.fn<(targets: CopyrightNoticeResolvedTarget[]) => void>()
    render(
      <CopyrightNoticeTargetPicker
        targets={[]}
        onChange={onChange}
      />,
    )

    const input = screen.getByLabelText('Hosted use URL')
    fireEvent.change(input, { target: { value: 'https://voucha.ai/discussion/first' } })
    fireEvent.click(screen.getByRole('button', { name: 'Find hosted material' }))
    fireEvent.change(input, { target: { value: 'https://voucha.ai/discussion/second' } })
    fireEvent.click(screen.getByRole('button', { name: 'Find hosted material' }))

    second.resolve([makeTarget('second')])
    expect(await screen.findByLabelText('Hosted image 1: second')).toBeInTheDocument()
    expect(screen.getByLabelText('Hosted image 1: second')).not.toBeChecked()
    first.resolve([makeTarget('first')])
    await waitFor(() => expect(mockResolveTargets).toHaveBeenCalledTimes(2))
    expect(screen.queryByLabelText('Hosted image 1: first')).not.toBeInTheDocument()
  })

  it('selects only the second picker when its image caption is clicked', async () => {
    const first = makeTarget('first')
    const second = makeTarget('second')
    mockResolveTargets.mockResolvedValueOnce([first]).mockResolvedValueOnce([second])
    const firstChange = vi.fn<(targets: CopyrightNoticeResolvedTarget[]) => void>()
    const secondChange = vi.fn<(targets: CopyrightNoticeResolvedTarget[]) => void>()
    render(
      <>
        <CopyrightNoticeTargetPicker
          targets={[]}
          onChange={firstChange}
          initialUrl={first.target_url}
          legend='First material'
        />
        <CopyrightNoticeTargetPicker
          targets={[]}
          onChange={secondChange}
          initialUrl={second.target_url}
          legend='Second material'
        />
      </>,
    )
    fireEvent.click(
      within(screen.getByRole('group', { name: 'First material' })).getByRole('button', {
        name: 'Find hosted material',
      }),
    )
    await screen.findByText('first')
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Second material' })).getByRole('button', {
        name: 'Find hosted material',
      }),
    )
    const caption = await screen.findByText('second')
    firstChange.mockClear()
    secondChange.mockClear()
    fireEvent.click(caption)
    expect(secondChange).toHaveBeenCalledWith([second])
    expect(firstChange).not.toHaveBeenCalled()
  })

  it.each([
    ['a page with no images', [], { postImagesOnly: true }, /has no hosted images/i],
    [
      'a page whose images are all filtered out of the post-only picker',
      [{ ...makeTarget('profile'), surface: 'user-profile-image' as const }],
      { postImagesOnly: true },
      /has images, but none can be selected here/i,
    ],
    [
      'a page without an image of the required surface',
      [{ ...makeTarget('profile'), surface: 'community-profile-image' as const }],
      { surface: 'community-banner-image' as const },
      /no image of the selected kind/i,
    ],
  ])('explains an empty selection for %s', async (_name, resolved, props, copy) => {
    mockResolveTargets.mockResolvedValue(resolved as CopyrightNoticeResolvedTarget[])
    render(
      <CopyrightNoticeTargetPicker
        targets={[]}
        onChange={vi.fn<(targets: CopyrightNoticeResolvedTarget[]) => void>()}
        {...props}
      />,
    )
    fireEvent.change(screen.getByLabelText('Hosted use URL'), {
      target: { value: 'https://voucha.ai/discussion/example' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Find hosted material' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(copy)
  })

  it('clears resolved images when lookup fails', async () => {
    mockResolveTargets.mockRejectedValue(new CopyrightTargetLookupError('not-found', 'not found'))
    const onChange = vi.fn<(targets: CopyrightNoticeResolvedTarget[]) => void>()
    render(
      <CopyrightNoticeTargetPicker
        targets={[]}
        onChange={onChange}
      />,
    )
    fireEvent.change(screen.getByLabelText('Hosted use URL'), {
      target: { value: 'https://voucha.ai/discussion/missing' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Find hosted material' }))
    await waitFor(() => expect(onChange).toHaveBeenCalledWith([]))
  })

  it('points to the form, not to email, before and after a lookup', async () => {
    mockResolveTargets.mockRejectedValue(new CopyrightTargetLookupError('not-found', 'not found'))
    render(
      <CopyrightNoticeTargetPicker
        targets={[]}
        onChange={vi.fn<(targets: CopyrightNoticeResolvedTarget[]) => void>()}
      />,
    )
    const hint = screen.getByTestId('copyright-designated-agent-hint')
    expect(hint).toHaveTextContent(/use this form to file your notice/i)
    expect(hint).not.toHaveTextContent(/e-?mail/i)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Hosted use URL'), {
      target: { value: 'https://voucha.ai/discussion/missing' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Find hosted material' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/could not find a vouchington page/i)
    expect(alert).not.toHaveTextContent(/designated agent|e-?mail/i)
    expect(screen.getByTestId('copyright-designated-agent-hint')).toHaveTextContent(
      /use this form to file your notice/i,
    )
    expect(screen.getByRole('link', { name: 'designated agent status' })).toHaveAttribute(
      'href',
      '/copyright/designated-agent',
    )

    fireEvent.change(screen.getByLabelText('Hosted use URL'), {
      target: { value: 'https://voucha.ai/discussion/other' },
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByTestId('copyright-designated-agent-hint')).toBeInTheDocument()
  })

  it('does not select more than the configured number of hosted images', async () => {
    const many: CopyrightNoticeResolvedTarget[] = Array.from({ length: 21 }, (_, index) => ({
      surface: 'post-image',
      post_id: '019f0000-0000-7000-8000-000000000001',
      image_id: `019f0000-0000-7000-8000-0000000000${String(index + 10)}`,
      target_url: 'https://voucha.ai/discussion/hosted-material',
      order_index: index,
      caption: `Image ${index + 1}`,
    }))
    mockResolveTargets.mockResolvedValue(many)
    const onChange = vi.fn<(targets: CopyrightNoticeResolvedTarget[]) => void>()
    const { rerender } = render(
      <CopyrightNoticeTargetPicker
        targets={many.slice(0, 20)}
        onChange={onChange}
        maxTargets={20}
      />,
    )
    fireEvent.change(screen.getByLabelText('Hosted use URL'), {
      target: { value: 'https://voucha.ai/discussion/hosted-material' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Find hosted material' }))
    expect(await screen.findByLabelText('Hosted image 21: Image 21')).toBeInTheDocument()
    rerender(
      <CopyrightNoticeTargetPicker
        targets={many.slice(0, 20)}
        onChange={onChange}
        maxTargets={20}
      />,
    )
    onChange.mockClear()
    fireEvent.click(screen.getByLabelText('Hosted image 21: Image 21'))
    expect(onChange).not.toHaveBeenCalled()
  })
  it('keeps two image slots with the same image ID distinct', async () => {
    const choices: CopyrightNoticeResolvedTarget[] = [
      {
        surface: 'topic-logo-image',
        topic_id: 'topic-1',
        image_id: 'image-1',
        target_url: 'https://voucha.ai/topic/photos',
        order_index: 0,
        caption: 'Topic logo',
      },
      {
        surface: 'topic-hero-image',
        topic_id: 'topic-1',
        image_id: 'image-1',
        target_url: 'https://voucha.ai/topic/photos',
        order_index: 1,
        caption: 'Topic hero image',
      },
    ]
    mockResolveTargets.mockResolvedValue(choices)
    const onChange = vi.fn<(targets: CopyrightNoticeResolvedTarget[]) => void>()
    const { rerender } = render(
      <CopyrightNoticeTargetPicker
        targets={[]}
        onChange={onChange}
      />,
    )
    fireEvent.change(screen.getByLabelText('Hosted use URL'), {
      target: { value: 'https://voucha.ai/topic/photos' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Find hosted material' }))
    fireEvent.click(await screen.findByLabelText('Hosted image 1: Topic logo'))
    expect(onChange).toHaveBeenLastCalledWith([choices[0]])
    rerender(
      <CopyrightNoticeTargetPicker
        targets={[choices[0]!]}
        onChange={onChange}
      />,
    )
    fireEvent.click(screen.getByLabelText('Hosted image 2: Topic hero image'))
    expect(onChange).toHaveBeenLastCalledWith(choices)
  })
  it('removes the selected slot without changing another slot that shares its image', async () => {
    const choices: CopyrightNoticeResolvedTarget[] = [
      {
        surface: 'topic-logo-image',
        topic_id: 'topic-1',
        image_id: 'image-1',
        target_url: 'https://voucha.ai/topic/photos',
        order_index: 0,
        caption: 'Logo',
      },
      {
        surface: 'topic-hero-image',
        topic_id: 'topic-1',
        image_id: 'image-1',
        target_url: 'https://voucha.ai/topic/photos',
        order_index: 1,
        caption: 'Hero',
      },
    ]
    mockResolveTargets.mockResolvedValue(choices)
    const onChange = vi.fn<(targets: CopyrightNoticeResolvedTarget[]) => void>()
    render(
      <CopyrightNoticeTargetPicker
        targets={choices}
        onChange={onChange}
      />,
    )
    fireEvent.change(screen.getByLabelText('Hosted use URL'), {
      target: { value: 'https://voucha.ai/topic/photos' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Find hosted material' }))
    const logo = await screen.findByLabelText('Hosted image 1: Logo')
    const logoCheckbox = within(logo).getByRole('checkbox')
    expect(logoCheckbox).toBeChecked()
    fireEvent.click(logoCheckbox)
    expect(onChange).toHaveBeenLastCalledWith([choices[1]])
  })
})

function makeTarget(caption: string): CopyrightNoticeResolvedTarget {
  return {
    surface: 'post-image',
    post_id: '019f0000-0000-7000-8000-000000000001',
    image_id: `019f0000-0000-7000-8000-00000000000${caption === 'first' ? '2' : '3'}`,
    target_url: `https://voucha.ai/discussion/${caption}`,
    order_index: 0,
    caption,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(next => {
    resolve = next
  })
  return { promise, resolve }
}
