import { mockGetMyFinancialProfileClient } from '@/test-helpers/components/posts/post-form.mock-support'

import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { PostForm } from '../../post-form'

const cardTopic = { id: 'card-1', name: 'Test Card', vertical: 'credit_card' as const }

describe('PostForm experience about a member who has not shared their financial profile', () => {
  it('neither reads nor offers to save the profile', async () => {
    mockGetMyFinancialProfileClient.mockClear()
    render(
      <PostForm
        postType='experience'
        initialExperienceTopic={cardTopic}
        currentUserId='author-1'
        experienceSubjectOptions={[
          { individual_id: 'member-1', name: 'Casey', awaiting_financial_access: true },
        ]}
      />,
    )
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Experience subject' }), {
      key: 'ArrowDown',
    })
    fireEvent.click(await screen.findByRole('option', { name: 'Casey' }))
    fireEvent.change(screen.getByLabelText('Attempt'), { target: { value: 'apply' } })
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'approved' } })

    expect(screen.getByText(/has not allowed access to their financial profile/)).toBeVisible()
    expect(screen.queryByRole('checkbox', { name: /profile/ })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: 'Add this card to their profile' })).toBeNull()
    expect(mockGetMyFinancialProfileClient).not.toHaveBeenCalled()
  })
  it('says so for a fixed subject, without the list of subjects', () => {
    render(
      <PostForm
        postType='experience'
        initialExperienceTopic={cardTopic}
        currentUserId='author-1'
        experienceProfileSubject={{
          individual_id: 'member-1',
          name: 'Casey',
          is_self: false,
          awaiting_financial_access: true,
        }}
      />,
    )
    expect(screen.getByText(/has not allowed access to their financial profile/)).toBeVisible()
    expect(screen.queryByRole('combobox', { name: 'Experience subject' })).toBeNull()
  })
})
