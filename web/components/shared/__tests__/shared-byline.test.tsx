import '@/test-helpers/next-navigation.mock-support'
import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SharedByline } from '../shared-byline'

describe('SharedByline', () => {
  it('keeps attribution readable in sequence and lets the note choose its own direction', () => {
    const text = 'هذا المقال يستحق القراءة'
    render(
      <div
        lang='en'
        dir='ltr'
      >
        <SharedByline
          sharedByUser={{ id: 'sender', username: 'sharer', account_type: null }}
          sharedAt='2027-01-01T12:00:00Z'
          shareNote={{ deliveryId: 'delivery', text }}
        />
      </div>,
    )

    expect(screen.getByRole('link', { name: '@sharer' })).toHaveAttribute('href', '/user/sharer')
    expect(screen.getByText('Shared by').parentElement).toHaveTextContent(
      'Shared by @sharer · Jan 1, 2027',
    )
    const note = screen.getByText(text)
    expect(note).toHaveAttribute('dir', 'auto')
    expect(note).toHaveAttribute('lang', '')
  })
})
