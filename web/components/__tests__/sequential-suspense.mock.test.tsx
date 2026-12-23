import { use } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { SequentialBoundaries } from '../sequential-boundaries'
import { SequentialSuspense } from '../sequential-suspense'

vi.mock<typeof import('@/lib/auth/get-current-user')>(
  import('@/lib/auth/get-current-user'),
  () => ({
    getCurrentUser: vi.fn<typeof getCurrentUser>(),
  }),
)

describe('SequentialSuspense', () => {
  beforeEach(() => {
    vi.mocked(getCurrentUser).mockResolvedValue({ id: 'viewer' } as never)
  })

  it('adds the boundaries for a signed-in viewer', async () => {
    const children = <div>Section</div>

    await expect(SequentialSuspense({ children })).resolves.toMatchObject({
      type: SequentialBoundaries,
      props: { children },
    })
  })

  it('returns the children themselves without a session', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null)
    const children = <div>Section</div>

    await expect(SequentialSuspense({ children })).resolves.toBe(children)
  })
})

describe('SequentialBoundaries', () => {
  it('returns null for empty children', () => {
    const { container } = render(<SequentialBoundaries>{[]}</SequentialBoundaries>)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders synchronous children in order', () => {
    const { container } = render(
      <SequentialBoundaries>
        <div>First</div>
        <div>Second</div>
      </SequentialBoundaries>,
    )
    expect(container).toHaveTextContent('FirstSecond')
  })

  it('renders a single child after it resolves without a fallback', async () => {
    const { promise, resolve } = Promise.withResolvers<void>()
    function PendingChild() {
      use(promise)
      return <div>Only child</div>
    }

    const { container } = await act(async () =>
      render(
        <SequentialBoundaries>
          <PendingChild />
        </SequentialBoundaries>,
      ),
    )
    expect(container).toBeEmptyDOMElement()

    await act(async () => {
      resolve()
      await promise
    })

    expect(screen.getByText('Only child')).toBeInTheDocument()
  })

  it('filters out falsy children', () => {
    const showHidden = false as boolean
    render(
      <SequentialBoundaries>
        <div>Visible</div>
        {showHidden && <div>Hidden</div>}
      </SequentialBoundaries>,
    )
    expect(screen.getByText('Visible')).toBeInTheDocument()
    expect(screen.queryByText('Hidden')).toBeNull()
  })

  it('shows a custom fallback while the first child is pending', async () => {
    const { promise, resolve } = Promise.withResolvers<void>()
    function PendingChild() {
      use(promise)
      return <div>Content</div>
    }

    await act(async () =>
      render(
        <SequentialBoundaries fallback={<div>Loading…</div>}>
          <PendingChild />
        </SequentialBoundaries>,
      ),
    )
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByText('Content')).toBeNull()

    await act(async () => {
      resolve()
      await promise
    })

    expect(screen.getByText('Content')).toBeInTheDocument()
    expect(screen.queryByText('Loading…')).toBeNull()
  })
})
