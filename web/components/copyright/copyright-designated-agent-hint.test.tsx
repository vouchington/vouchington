import { configure, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  CopyrightDesignatedAgentHint,
  CopyrightTargetLookupFailure,
} from './copyright-designated-agent-hint'

configure({ testIdAttribute: 'data-pw' })

describe('CopyrightDesignatedAgentHint', () => {
  it('points to the form, not to email, while no designated agent is published', () => {
    render(<CopyrightDesignatedAgentHint />)

    const hint = screen.getByTestId('copyright-designated-agent-hint')
    expect(hint).toHaveTextContent(/use this form to file your notice/i)
    expect(hint).not.toHaveTextContent(/e-?mail/i)
    expect(screen.getByRole('link', { name: 'designated agent status' })).toHaveAttribute(
      'href',
      '/copyright/designated-agent',
    )
  })

  it('offers the email route once a designated agent is published', () => {
    render(<CopyrightDesignatedAgentHint agentPublished />)

    expect(screen.getByTestId('copyright-designated-agent-hint')).toHaveTextContent(
      /email your notice to our designated agent/i,
    )
    expect(screen.getByRole('link', { name: 'designated agent' })).toHaveAttribute(
      'href',
      '/copyright/designated-agent',
    )
  })
})

describe('CopyrightTargetLookupFailure', () => {
  it.each([
    ['not-found', /could not find a voucha page/i],
    ['no-images', /found that page, but it has no hosted images/i],
  ] as const)('says why a %s lookup failed, without the designated agent', (reason, copy) => {
    render(<CopyrightTargetLookupFailure reason={reason} />)

    const alert = screen.getByTestId(`copyright-target-${reason}`)
    expect(alert).toHaveTextContent(copy)
    expect(alert).not.toHaveTextContent(/designated agent|e-?mail/i)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('shows what is wrong with an invalid URL', () => {
    render(
      <CopyrightTargetLookupFailure
        reason='invalid-url'
        message='Enter the full URL of the Voucha page containing the image.'
      />,
    )

    expect(screen.getByTestId('copyright-target-invalid-url')).toHaveTextContent(
      'Enter the full URL of the Voucha page containing the image.',
    )
  })
})
