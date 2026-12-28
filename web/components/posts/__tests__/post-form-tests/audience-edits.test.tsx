import {
  mockDiscussion,
  mockUpdatePost,
} from '@/test-helpers/components/posts/post-form.mock-support'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { PostForm } from '../../post-form'

async function choose(control: string, name: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: control }), { key: 'ArrowDown' })
  fireEvent.click(await screen.findByRole('option', { name }))
}

describe('editing an existing post from an older tab', () => {
  beforeEach(() => {
    mockUpdatePost.mockReset().mockResolvedValue({ post: mockDiscussion })
  })

  it.each([
    ['public', 'Everyone', 'everyone'],
    ['private', 'Users', 'users'],
  ] as const)(
    'includes %s visibility when the author changes the audience to %s',
    async (privacy, label, broadcast) => {
      render(
        <PostForm
          postType='discussion'
          post={{ ...mockDiscussion, broadcast: 'followers', privacy }}
        />,
      )
      fireEvent.click(screen.getByText('Advanced'))
      await choose('Audience', label)
      fireEvent.click(screen.getByText('Save Changes'))
      await waitFor(() => expect(mockUpdatePost).toHaveBeenCalledTimes(1))
      const patch = mockUpdatePost.mock.calls[0]![1]
      expect(patch).toMatchObject({ broadcast, privacy })
      expect(patch).not.toHaveProperty('is_anonymous')
    },
  )

  it('sends restored privacy and anonymity when retrying after a lost response', async () => {
    mockUpdatePost.mockRejectedValueOnce(new Error('Connection closed'))
    render(
      <PostForm
        postType='discussion'
        post={{ ...mockDiscussion, broadcast: 'followers', privacy: 'private', is_anonymous: true }}
      />,
    )
    fireEvent.click(screen.getByText('Advanced'))
    await choose('Visibility', 'Public')
    const checkbox = screen.getByRole('checkbox', { name: 'Post anonymously' })
    fireEvent.click(checkbox)
    fireEvent.click(screen.getByText('Save Changes'))
    await waitFor(() => expect(mockUpdatePost).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(checkbox).toBeEnabled())
    await choose('Visibility', 'Private')
    fireEvent.click(checkbox)
    fireEvent.click(screen.getByText('Save Changes'))
    await waitFor(() => expect(mockUpdatePost).toHaveBeenCalledTimes(2))
    expect(mockUpdatePost.mock.calls[0]![1]).toMatchObject({
      broadcast: 'followers',
      privacy: 'public',
      is_anonymous: false,
    })
    expect(mockUpdatePost.mock.calls[1]![1]).toMatchObject({
      broadcast: 'followers',
      privacy: 'private',
      is_anonymous: true,
    })
  })
})
