import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock(import('./user-mod-notes-panel'), () => ({ UserModNotesPanel: () => <p>Loading</p> }))

import { UserModNotesControl } from './user-mod-notes-cell'

describe('UserModNotesControl', () => {
  it('names the popup before its notes have loaded', () => {
    render(<UserModNotesControl targetUserId='user-1' />)

    fireEvent.click(screen.getByRole('button', { name: 'View moderator notes' }))

    expect(screen.getByRole('dialog', { name: 'Moderator Notes' })).toBeInTheDocument()
  })
})
