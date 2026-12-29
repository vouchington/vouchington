import '@/test-helpers/next-navigation.mock-support'
import { useState } from 'react'
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { makeCopyrightEmailIntake } from '@/test-helpers/components/copyright/copyright-email-review'
import { createCopyrightEmailApprovalDraft } from './copyright-email-approval-model'
import { useCopyrightEmailApprovalOwnerSelection } from './copyright-email-approval-owner-selection'
import { CopyrightEmailApprovalTargetFields } from './copyright-email-approval-target-fields'
import { createCopyrightEmailCorrespondenceDraft } from './copyright-email-correspondence-model'
import { hasUnsavedEmailReview } from './copyright-email-review-unsaved'

vi.mock(import('@/lib/api/client/copyright-notice-targets'), async original => ({
  ...(await original()),
  resolveCopyrightNoticeTargets: async (url: string) => [
    {
      surface: 'post-image' as const,
      post_id: 'post',
      image_id: 'image',
      target_url: url,
      order_index: 0,
      caption: 'Example',
    },
  ],
}))

const detail = makeCopyrightEmailIntake()
function initialDraft() {
  return createCopyrightEmailApprovalDraft(detail.recommendation?.structured_output)
}
function dirty(draft: ReturnType<typeof initialDraft>) {
  return hasUnsavedEmailReview(detail, draft, createCopyrightEmailCorrespondenceDraft(), [])
}

function Targets() {
  const [draft, setDraft] = useState(initialDraft)
  return (
    <>
      <output>{dirty(draft) ? 'Edited' : 'Original'}</output>
      <CopyrightEmailApprovalTargetFields
        draft={draft}
        onChange={setDraft}
      />
    </>
  )
}

describe('unsaved copyright email review', () => {
  it('ignores lookup but guards selecting and clearing a single image', async () => {
    render(<Targets />)
    const image = await screen.findByLabelText('Hosted image 1: Example')
    expect(screen.getByText('Original')).toBeInTheDocument()
    fireEvent.click(image)
    expect(screen.getByText('Edited')).toBeInTheDocument()
    fireEvent.click(image)
    expect(screen.getByText('Edited')).toBeInTheDocument()
  })

  it('guards manual owner selection even before an image is chosen', () => {
    const { result } = renderHook(() => {
      const [draft, setDraft] = useState(initialDraft)
      const owner = useCopyrightEmailApprovalOwnerSelection(draft.targets[0]!, setDraft)
      return { draft, owner }
    })
    act(() => result.current.owner.selectOwner('post_id', 'post', 'Post', '/post'))
    expect(dirty(result.current.draft)).toBe(true)
  })

  it.each([
    ['kind', 'appeal'],
    ['target_ids', ['target']],
    ['consent_to_federal_jurisdiction', true],
    ['consent_to_service_of_process', true],
    ['good_faith_misidentification_under_penalty_of_perjury', true],
  ] as const)('guards correspondence changes to %s', (key, value) => {
    const draft = { ...createCopyrightEmailCorrespondenceDraft(), [key]: value }
    expect(hasUnsavedEmailReview(detail, null, draft, [])).toBe(true)
  })

  it.each(['has_good_faith_belief', 'has_accuracy_authority_under_penalty_of_perjury'] as const)(
    'guards changes to %s',
    key => {
      const draft = initialDraft()
      draft[key] = !draft[key]
      expect(dirty(draft)).toBe(true)
    },
  )
})
