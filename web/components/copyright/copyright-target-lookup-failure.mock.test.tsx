import { configure, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { CopyrightTargetLookupError } from '@/lib/api/client/copyright-target-lookup-error'
import {
  resolveCopyrightNoticeTargets,
  type CopyrightNoticeResolvedTarget,
} from '@/lib/api/client/copyright-notice-targets'
import onError from '@/lib/on-error'
import { CopyrightNoticeTargetPicker } from './copyright-notice-target-picker'
import { CopyrightTargetLookupFailure } from './copyright-target-lookup-failure'

configure({ testIdAttribute: 'data-pw' })

vi.mock(import('@/lib/api/client/copyright-notice-targets'), async importOriginal => ({
  ...(await importOriginal()),
  resolveCopyrightNoticeTargets: vi.fn<typeof resolveCopyrightNoticeTargets>(),
}))

vi.mock(import('@/lib/on-error'), () => ({ default: vi.fn<typeof onError>() }))

const mockResolveTargets = vi.mocked(resolveCopyrightNoticeTargets)
const mockOnError = vi.mocked(onError)

function lookUp(url: string) {
  render(
    <CopyrightNoticeTargetPicker
      targets={[]}
      onChange={vi.fn<(targets: CopyrightNoticeResolvedTarget[]) => void>()}
    />,
  )
  fireEvent.change(screen.getByLabelText('Hosted use URL'), { target: { value: url } })
  fireEvent.click(screen.getByRole('button', { name: 'Find hosted material' }))
}

describe('CopyrightTargetLookupFailure', () => {
  it.each([
    ['invalid-url', /supported voucha page/i],
    ['not-found', /could not find a voucha page/i],
    ['no-images', /found that page, but it has no hosted images/i],
  ] as const)('says why a %s lookup failed, without the designated agent', (reason, copy) => {
    render(<CopyrightTargetLookupFailure reason={reason} />)

    const alert = screen.getByTestId(`copyright-target-${reason}`)
    expect(alert).toHaveTextContent(copy)
    expect(alert).not.toHaveTextContent(/designated agent|e-?mail/i)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})

describe('CopyrightNoticeTargetPicker lookup failures', () => {
  it.each([
    ['an API 404', new ApiError('Post not found', 404), 'copyright-target-not-found'],
    [
      'an API 422',
      new ApiError('Hosted image placement was not found', 422),
      'copyright-target-not-found',
    ],
    [
      'a post with no images',
      new CopyrightTargetLookupError(
        'no-images',
        'This hosted use does not have any available images.',
      ),
      'copyright-target-no-images',
    ],
    [
      'a URL that is not a Voucha page',
      new CopyrightTargetLookupError('invalid-url', 'Enter the URL of a supported Voucha page.'),
      'copyright-target-invalid-url',
    ],
  ])('shows its own message for %s', async (_label, failure, testId) => {
    mockResolveTargets.mockRejectedValueOnce(failure)
    lookUp('https://voucha.ai/discussion/missing')
    expect(await screen.findByTestId(testId)).toBeInTheDocument()
    expect(screen.getAllByRole('alert')).toHaveLength(1)
  })

  it('does not report or toast a lookup the claimant can fix', async () => {
    mockResolveTargets.mockRejectedValueOnce(
      new CopyrightTargetLookupError(
        'no-images',
        'This hosted use does not have any available images.',
      ),
    )
    lookUp('https://voucha.ai/discussion/no-images')
    await screen.findByTestId('copyright-target-no-images')
    expect(mockOnError).not.toHaveBeenCalled()
  })
})
