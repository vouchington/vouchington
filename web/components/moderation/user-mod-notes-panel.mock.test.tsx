import '@/test-helpers/next-navigation.mock-support'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const {
  mockGetUserModerationContext,
  mockCreateUserModNote,
  mockDeleteUserModNote,
  mockOnError,
  mockOnSuccess,
} = vi.hoisted(() => ({
  mockGetUserModerationContext: vi.fn<VitestLooseMock>(),
  mockCreateUserModNote: vi.fn<VitestLooseMock>(),
  mockDeleteUserModNote: vi.fn<VitestLooseMock>(),
  mockOnError: vi.fn<VitestLooseMock>(),
  mockOnSuccess: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/users'), () => ({
  getUserModerationContext: mockGetUserModerationContext,
  createUserModNote: mockCreateUserModNote,
  deleteUserModNote: mockDeleteUserModNote,
}))

vi.mock(import('@/lib/on-error'), () => ({ default: mockOnError, onSuccess: mockOnSuccess }))

import { UserModNotesPanel } from './user-mod-notes-panel'
import { makeContext, makeNote } from '@/test-helpers/components/moderation/mod-note-fixtures'
import type { UserModerationContext, UserModNote } from '@/types/api-responses'
const makeContextResponse = (
  notes: UserModNote[] = [],
  contextOverrides: Partial<UserModerationContext> = {},
) => ({
  context: makeContext(contextOverrides),
  notes,
  page_info: { has_next_page: false },
})

describe('UserModNotesPanel', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('shows "Loading..." initially', () => {
    // Never resolves -- stays in loading state
    mockGetUserModerationContext.mockReturnValueOnce(new Promise(() => {}))
    render(<UserModNotesPanel targetUserId='user-abc' />)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
  })

  it('shows error message when API fails', async () => {
    mockGetUserModerationContext.mockRejectedValueOnce(new Error('Network error'))
    render(<UserModNotesPanel targetUserId='user-abc' />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load.')
  })

  it('shows "No notes yet." when notes array is empty', async () => {
    mockGetUserModerationContext.mockResolvedValueOnce(makeContextResponse([]))
    render(<UserModNotesPanel targetUserId='user-abc' />)
    expect(await screen.findByText('No notes yet.')).toBeInTheDocument()
  })

  it('shows a note item when notes are present', async () => {
    mockGetUserModerationContext.mockResolvedValueOnce(
      makeContextResponse([
        makeNote({
          body: 'This is a mod note',
          community_id: 'community-1',
          community_name: 'Cardholders',
        }),
      ]),
    )
    render(<UserModNotesPanel targetUserId='user-abc' />)
    expect(await screen.findByText('This is a mod note')).toBeInTheDocument()
    expect(screen.getByText('moderator')).toBeInTheDocument()
    expect(screen.getByText('Cardholders')).toBeInTheDocument()
    expect(screen.queryByText(/admin-00000001|community-1/)).not.toBeInTheDocument()
  })

  it('shows account age from context', async () => {
    mockGetUserModerationContext.mockResolvedValueOnce(
      makeContextResponse([], { account_age_ms: 86_400_000 }),
    )
    render(<UserModNotesPanel targetUserId='user-abc' />)
    expect(await screen.findByText('Account age:')).toBeInTheDocument()
    expect(screen.getByText('1 day')).toBeInTheDocument()
  })

  it('renders the add-note form with textarea and submit button', async () => {
    mockGetUserModerationContext.mockResolvedValueOnce(makeContextResponse([]))
    render(<UserModNotesPanel targetUserId='user-abc' />)
    await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument())
    expect(screen.getByPlaceholderText('Add a moderator note…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /add note/i })).toBeInTheDocument()
  })

  it('calls deleteUserModNote when delete button is clicked', async () => {
    mockGetUserModerationContext.mockResolvedValueOnce(
      makeContextResponse([makeNote({ id: 'note-del', body: 'Note to delete' })]),
    )
    mockDeleteUserModNote.mockResolvedValueOnce({ ok: true })
    render(<UserModNotesPanel targetUserId='user-abc' />)
    const deleteBtn = await screen.findByRole('button', { name: /delete note/i })
    fireEvent.click(deleteBtn)
    await waitFor(() => expect(mockDeleteUserModNote).toHaveBeenCalledWith('user-abc', 'note-del'))
  })

  it('calls deleteUserModNote error path via onError', async () => {
    mockGetUserModerationContext.mockResolvedValueOnce(
      makeContextResponse([makeNote({ id: 'note-fail', body: 'Note fail' })]),
    )
    mockDeleteUserModNote.mockRejectedValueOnce(new Error('Delete failed'))
    render(<UserModNotesPanel targetUserId='user-abc' />)
    const deleteBtn = await screen.findByRole('button', { name: /delete note/i })
    fireEvent.click(deleteBtn)
    await waitFor(() => expect(mockOnError).toHaveBeenCalled())
  })

  it('calls createUserModNote when form is submitted with text', async () => {
    mockGetUserModerationContext.mockResolvedValueOnce(makeContextResponse([]))
    mockCreateUserModNote.mockResolvedValueOnce({
      note: makeNote({ id: 'note-new', body: 'Submitted note' }),
    })
    render(<UserModNotesPanel targetUserId='user-abc' />)
    await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument())
    fireEvent.change(screen.getByPlaceholderText('Add a moderator note…'), {
      target: { value: 'Submitted note' },
    })
    fireEvent.submit(screen.getByRole('button', { name: /add note/i }).closest('form')!)
    await waitFor(() =>
      expect(mockCreateUserModNote).toHaveBeenCalledWith('user-abc', {
        body: 'Submitted note',
        community_id: null,
      }),
    )
  })

  it('lets the author delete a note right after adding it', async () => {
    mockGetUserModerationContext.mockResolvedValueOnce(makeContextResponse([]))
    mockCreateUserModNote.mockResolvedValueOnce({
      note: makeNote({ id: 'note-new', body: 'Submitted note' }),
    })
    render(<UserModNotesPanel targetUserId='user-abc' />)
    await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument())
    fireEvent.change(screen.getByPlaceholderText('Add a moderator note…'), {
      target: { value: 'Submitted note' },
    })
    fireEvent.submit(screen.getByRole('button', { name: /add note/i }).closest('form')!)
    expect(await screen.findByRole('button', { name: /delete note/i })).toBeEnabled()
  })

  it('locks the note while it is being added', async () => {
    const create = Promise.withResolvers<never>()
    mockGetUserModerationContext.mockResolvedValueOnce(makeContextResponse([]))
    mockCreateUserModNote.mockReturnValueOnce(create.promise)
    render(<UserModNotesPanel targetUserId='user-abc' />)
    const body = await screen.findByPlaceholderText('Add a moderator note…')
    fireEvent.change(body, { target: { value: 'Some note' } })
    fireEvent.submit(body.closest('form')!)

    expect(body).toBeDisabled()
    create.reject(new Error('Create failed'))
    await waitFor(() => expect(body).toBeEnabled())
    expect(body).toHaveValue('Some note')
  })

  it('calls onError when createUserModNote fails', async () => {
    mockGetUserModerationContext.mockResolvedValueOnce(makeContextResponse([]))
    mockCreateUserModNote.mockRejectedValueOnce(new Error('Create failed'))
    render(<UserModNotesPanel targetUserId='user-abc' />)
    await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument())
    fireEvent.change(screen.getByPlaceholderText('Add a moderator note…'), {
      target: { value: 'Some note' },
    })
    fireEvent.submit(screen.getByRole('button', { name: /add note/i }).closest('form')!)
    await waitFor(() => expect(mockOnError).toHaveBeenCalled())
  })
})
