import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { VoteCounts } from './vote-counts'

describe('VoteCounts', () => {
  it('renders nothing when there are no votes', () => {
    const { container } = render(<VoteCounts vote={{ countUp: 0, countDown: 0 } as never} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders both counts once any vote exists', () => {
    const { container } = render(<VoteCounts vote={{ countUp: 0, countDown: 2 } as never} />)
    expect(container).toHaveTextContent('+0 −2')
  })

  it('renders nothing with hidden down counts and no upvotes', () => {
    const { container } = render(
      <VoteCounts
        hideDownCount
        vote={{ countUp: 0, countDown: 3 } as never}
      />,
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('omits the down count when hidden', () => {
    const { container } = render(
      <VoteCounts
        hideDownCount
        vote={{ countUp: 4, countDown: 3 } as never}
      />,
    )
    expect(container).toHaveTextContent('+4')
    expect(container).not.toHaveTextContent('−')
  })
})
