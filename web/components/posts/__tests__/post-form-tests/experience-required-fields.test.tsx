import {
  mockCreatePost,
  mockDiscussion,
  mockGetMyFinancialProfileClient,
  mockRouterPush,
  mockSaveApprovedExperienceToProfile,
  mockToastError,
  mockUpdateMyFinancialProfile,
} from '@/test-helpers/components/posts/post-form.mock-support'

import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import type { FinancialProfile } from '@/types/my'
import { uploadPostProof } from '@/lib/api/client/post-proof'
import { PostForm } from '../../post-form'

const cardTopic = { id: 'card-1', name: 'Test Card', vertical: 'credit_card' as const }
const profile = { currency: 'usd', credit_score_range: '740-799' } as FinancialProfile

const onlyCasey = [{ individual_id: 'member-1', name: 'Casey', awaiting_financial_access: false }]

function fillContent() {
  fireEvent.change(screen.getByPlaceholderText('Write your post...'), {
    target: { value: 'Applied last week' },
  })
}

function selectAttempt() {
  fireEvent.change(screen.getByLabelText('Attempt'), { target: { value: 'apply' } })
}

function fillRequiredFields() {
  selectAttempt()
  fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'approved' } })
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-01' } })
}

describe('PostForm experience required fields', () => {
  beforeEach(() => {
    mockCreatePost.mockReset()
    mockRouterPush.mockClear()
    mockSaveApprovedExperienceToProfile.mockReset()
    mockToastError.mockClear()
  })

  it('offers optional proof on a new experience', () => {
    render(<PostForm postType='experience' />)
    expect(screen.getByLabelText(/optional proof/i)).toBeInTheDocument()
  })

  it('labels the opt-in as rewards status for a status topic', () => {
    render(
      <PostForm
        postType='experience'
        initialExperienceTopic={{ ...cardTopic, topicType: 'rewards_program_status' }}
        currentUserId='author-1'
      />,
    )
    fillRequiredFields()
    expect(
      screen.getByRole('checkbox', { name: 'Add this rewards status to my profile' }),
    ).not.toBeChecked()
  })

  it('discards both report drafts and proof when the subject changes', async () => {
    mockGetMyFinancialProfileClient.mockResolvedValueOnce({ financial_profile: null })
    mockCreatePost.mockResolvedValueOnce({
      post: { ...mockDiscussion, id: 'experience-1', post_type: 'experience' },
    })
    render(
      <PostForm
        postType='experience'
        initialExperienceTopic={cardTopic}
        currentUserId='author-1'
        experienceSubjectOptions={onlyCasey}
      />,
    )
    fireEvent.change(screen.getByLabelText(/optional proof/i), {
      target: { files: [new File(['proof'], 'approval.pdf', { type: 'application/pdf' })] },
    })
    fillRequiredFields()
    const format = screen.getByLabelText('Report format')
    fireEvent.change(format, { target: { value: '' } })
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Experience subject' }), {
      key: 'ArrowDown',
    })
    fireEvent.click(await screen.findByRole('option', { name: 'Casey' }))
    expect(format).toHaveValue('')
    fireEvent.change(format, { target: { value: 'credit_card' } })
    expect(screen.getByLabelText('Attempt')).toHaveValue('')
    expect(screen.queryByRole('checkbox', { name: 'Add this card to their profile' })).toBeNull()
    expect((screen.getByLabelText(/optional proof/i) as HTMLInputElement).files).toHaveLength(0)
    fillContent()
    fillRequiredFields()
    await waitFor(() => expect(screen.getByText('Post')).toBeEnabled())
    fireEvent.click(screen.getByText('Post'))
    await waitFor(() => expect(mockRouterPush).toHaveBeenCalledWith('/experience/experience-1'))
    expect(uploadPostProof).not.toHaveBeenCalled()
  })

  it.each([
    { relationship: null, label: 'Household member' },
    { relationship: 'Sibling', label: 'Sibling' },
  ])('distinguishes duplicate subject options labeled $label', async ({ relationship, label }) => {
    mockGetMyFinancialProfileClient.mockResolvedValueOnce({ financial_profile: null })
    render(
      <PostForm
        postType='experience'
        initialExperienceTopic={cardTopic}
        currentUserId='author-1'
        experienceSubjectOptions={[
          { individual_id: 'member-1', name: relationship, awaiting_financial_access: false },
          { individual_id: 'member-2', name: relationship, awaiting_financial_access: false },
          { individual_id: 'member-3', name: 'Casey', awaiting_financial_access: false },
        ]}
      />,
    )

    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Experience subject' }), {
      key: 'ArrowDown',
    })
    expect(await screen.findByRole('option', { name: `${label} (1)` })).toBeVisible()
    expect(screen.getByRole('option', { name: 'Casey' })).toBeVisible()
    fireEvent.click(screen.getByRole('option', { name: `${label} (2)` }))
    expect(mockGetMyFinancialProfileClient).toHaveBeenLastCalledWith('member-2')
  })

  it.each([false, true])('only adds the approved card when opted in (%s)', async optedIn => {
    mockCreatePost.mockResolvedValueOnce({
      post: { ...mockDiscussion, id: 'experience-1', post_type: 'experience' },
    })
    mockSaveApprovedExperienceToProfile.mockRejectedValueOnce(new Error('Card unavailable'))
    render(
      <PostForm
        postType='experience'
        initialExperienceTopic={cardTopic}
        currentUserId='author-1'
      />,
    )
    expect(screen.queryByRole('checkbox', { name: 'Add this card to my profile' })).toBeNull()
    fillContent()
    fillRequiredFields()
    const checkbox = screen.getByRole('checkbox', { name: 'Add this card to my profile' })
    expect(checkbox).not.toBeChecked()
    if (optedIn) fireEvent.click(checkbox)
    fireEvent.click(screen.getByText('Post'))

    await waitFor(() => expect(mockRouterPush).toHaveBeenCalledWith('/experience/experience-1'))
    expect(mockSaveApprovedExperienceToProfile.mock.calls).toEqual(
      optedIn ? [['experience-1']] : [],
    )
    expect(mockToastError.mock.calls).toEqual(
      optedIn ? [['The post was saved. The card could not be added to the profile.']] : [],
    )
  })

  it('requires an attempt, outcome and date on a templated topic', () => {
    render(
      <PostForm
        postType='experience'
        initialExperienceTopic={cardTopic}
      />,
    )

    expect(screen.getByLabelText('Attempt')).toBeRequired()
    expect(screen.getByLabelText('Outcome')).toBeDisabled()
    selectAttempt()
    expect(screen.getByLabelText('Outcome')).toBeRequired()
    expect(screen.getByLabelText('Date')).toBeRequired()
  })

  it('saves an opted-in member profile against the published experience', async () => {
    mockGetMyFinancialProfileClient.mockResolvedValueOnce({ financial_profile: profile })
    mockCreatePost.mockResolvedValueOnce({
      post: { ...mockDiscussion, id: 'experience-1', post_type: 'experience' },
    })
    mockUpdateMyFinancialProfile.mockRejectedValueOnce(new Error('Profile unavailable'))
    render(
      <PostForm
        postType='experience'
        initialExperienceTopic={cardTopic}
        currentUserId='author-1'
        experienceSubjectOptions={onlyCasey}
      />,
    )

    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Experience subject' }), {
      key: 'ArrowDown',
    })
    fireEvent.click(await screen.findByRole('option', { name: 'Casey' }))
    const saveProfile = screen.getByRole('checkbox', {
      name: 'Save these details to their financial profile',
    })
    await waitFor(() => expect(saveProfile).toBeEnabled())
    fireEvent.click(saveProfile)
    fillContent()
    fillRequiredFields()
    fireEvent.click(screen.getByText('Post'))

    await waitFor(() => expect(mockRouterPush).toHaveBeenCalledWith('/experience/experience-1'))
    expect(mockGetMyFinancialProfileClient).toHaveBeenCalledWith('member-1')
    expect(mockCreatePost).toHaveBeenCalledWith(
      expect.objectContaining({ subject_individual_id: 'member-1' }),
    )
    expect(mockUpdateMyFinancialProfile).toHaveBeenCalledWith(
      { currency: 'usd', credit_score_range: '740-799' },
      'experience-1',
    )
    expect(mockToastError).toHaveBeenCalledWith(
      'The post was saved. The financial profile could not be updated.',
    )
  })

  it('blocks submission until a primary topic is selected', async () => {
    render(<PostForm postType='experience' />)
    fillContent()
    fireEvent.click(screen.getByText('Post'))

    expect(await screen.findByText('Select a primary topic.')).toBeInTheDocument()
    expect(document.getElementById('experience-primary-topic')).toHaveAttribute(
      'aria-invalid',
      'true',
    )
    expect(mockCreatePost).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('topic-autocomplete'))
    expect(screen.queryByText('Select a primary topic.')).not.toBeInTheDocument()
    expect(screen.getByLabelText('What happened?')).toBeEnabled()
  })

  it('keeps the primary topic when an additional topic is removed', () => {
    render(
      <PostForm
        postType='experience'
        initialExperienceTopic={cardTopic}
      />,
    )

    fireEvent.click(screen.getAllByTestId('topic-autocomplete')[1]!)
    expect(screen.getByText('Test Topic')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove topic' }))

    expect(screen.queryByText('Test Topic')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Attempt')).toBeRequired()
  })

  it('shows a field the API names inline, never the validator text', async () => {
    mockCreatePost.mockRejectedValue(
      new ApiError("structured_data must have required property 'result'", 422, {
        code: 'STRUCTURED_DATA_FIELD_REQUIRED',
        field: 'result',
        message: "structured_data must have required property 'result'",
      }),
    )
    render(
      <PostForm
        postType='experience'
        initialExperienceTopic={cardTopic}
        userFinancialProfile={profile}
      />,
    )
    fillContent()
    fillRequiredFields()
    fireEvent.click(screen.getByText('Post'))

    expect(await screen.findByText('Choose a result.')).toBeInTheDocument()
    expect(mockCreatePost).toHaveBeenCalledTimes(1)
    expect(mockToastError).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'denied' } })
    expect(screen.queryByText('Choose a result.')).toBeNull()
  })

  it('toasts catalog copy for a rejected field the form does not mark', async () => {
    mockCreatePost.mockRejectedValue(
      new ApiError('structured_data.stated_income_range must be null', 422, {
        code: 'STRUCTURED_DATA_INVALID',
        field: 'stated_income_range',
        message: 'structured_data.stated_income_range must be null',
      }),
    )
    render(
      <PostForm
        postType='experience'
        initialExperienceTopic={cardTopic}
        userFinancialProfile={profile}
      />,
    )
    fillContent()
    fillRequiredFields()
    fireEvent.click(screen.getByText('Post'))

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(
        'Some details are not valid. Check the form and try again.',
      )
    })
  })
})
