import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InfiniteScroll } from '../infinite-scroll'

function List({ hasNextPage }: { hasNextPage: boolean }) {
  return (
    <>
      <input aria-label='Search' />
      <InfiniteScroll
        hasNextPage={hasNextPage}
        endCursor={hasNextPage ? 'cursor-1' : null}
        onLoadMore={async () => true}
        itemCount={1}
      >
        <p>Row</p>
      </InfiniteScroll>
    </>
  )
}

describe('InfiniteScroll keyboard focus after the last page', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe = vi.fn<VitestLooseMock>()
        unobserve = vi.fn<VitestLooseMock>()
        disconnect = vi.fn<VitestLooseMock>()
      },
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function loadLastPage(before: (button: HTMLElement) => void) {
    const { rerender } = render(<List hasNextPage />)
    const button = screen.getByRole('button', { name: 'Load more' })
    before(button)
    rerender(<List hasNextPage={false} />)
    expect(button).not.toBeInTheDocument()
  }

  it('moves to the end of the list when the focused button disappears', () => {
    loadLastPage(button => act(() => button.focus()))

    expect(screen.getByText('End of list')).toHaveFocus()
  })

  it('still counts a press on the focused button itself', () => {
    loadLastPage(button => {
      act(() => button.focus())
      fireEvent.pointerDown(button)
    })

    expect(screen.getByText('End of list')).toHaveFocus()
  })

  it('still counts a button that lost the focus while it was disabled', () => {
    loadLastPage(button => {
      act(() => button.focus())
      act(() => button.blur())
    })

    expect(screen.getByText('End of list')).toHaveFocus()
  })

  it.each([
    ['never used the button', () => undefined],
    [
      'pressed plain text since',
      (button: HTMLElement) => {
        act(() => button.focus())
        fireEvent.pointerDown(screen.getByText('Row'))
      },
    ],
  ])('leaves the focus alone for a person who %s', (_name, before) => {
    loadLastPage(before)

    expect(screen.queryByText('End of list')).not.toBeInTheDocument()
    expect(document.body).toHaveFocus()
  })

  it('leaves the focus in the field the person has moved on to', () => {
    loadLastPage(button => {
      act(() => button.focus())
      act(() => screen.getByLabelText('Search').focus())
    })

    expect(screen.getByLabelText('Search')).toHaveFocus()
  })
})
