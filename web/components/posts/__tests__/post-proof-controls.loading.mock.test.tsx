import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { navMockModule } from 'vouchington-tooling/next-navigation-mock'
import { PostProofControls } from '../post-proof-controls'

// The panel sits above the post's tabs and comments. If it grows when its status arrives, an open
// menu below it is pushed out of the viewport (vouchington#7825), so it keeps its layout while
// loading and reloading.

// One function for every render, as the real hook returns, so the status effect runs only on reload.
const { translate } = vi.hoisted(() => ({ translate: (key: string) => key }))

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/i18n/ui-locale-context'), () => ({ useUiLocale: () => 'en-US' }))
vi.mock(import('@/lib/i18n/use-translations'), () => ({
  useTranslations: () => translate,
}))
vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<VitestLooseMock>(),
  onSuccess: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/post-proof'), () => ({
  getPostProof: vi.fn<VitestLooseMock>(),
  uploadPostProof: vi.fn<VitestLooseMock>(),
  removePostProof: vi.fn<VitestLooseMock>(),
  downloadPostProof: vi.fn<VitestLooseMock>(),
  verifyPostProof: vi.fn<VitestLooseMock>(),
  placePostProofHold: vi.fn<VitestLooseMock>(),
  liftPostProofHold: vi.fn<VitestLooseMock>(),
}))

import {
  getPostProof,
  liftPostProofHold,
  placePostProofHold,
  removePostProof,
  type PostProofStatus,
} from '@/lib/api/client/post-proof'

const postId = 'post-1'
const noStructuredFacts = '[null,[]]'
const status = (changes: Partial<PostProofStatus> = {}): PostProofStatus => ({
  hasProof: false,
  proofId: null,
  proofFacts: noStructuredFacts,
  canVerify: false,
  proofRequestedUntil: null,
  proofVerified: false,
  legalHold: false,
  ...changes,
})
const pending = () => new Promise<PostProofStatus>(() => {})

describe('PostProofControls layout while loading', () => {
  beforeEach(() => vi.resetAllMocks())
  afterEach(() => vi.restoreAllMocks())

  it('lays out the administrator panel before the status arrives and keeps it after', async () => {
    let resolveStatus: (value: PostProofStatus) => void = () => {}
    vi.mocked(getPostProof).mockReturnValue(
      new Promise<PostProofStatus>(resolve => {
        resolveStatus = resolve
      }),
    )
    render(
      <PostProofControls
        postId={postId}
        isOwner={false}
        isAdmin
        renderedProofFacts={noStructuredFacts}
      />,
    )
    const heading = screen.getByRole('heading', { name: 'shared.proof.heading' })
    const caseReference = screen.getByLabelText('shared.proof.holdCaseReference')
    expect(screen.getByText('shared.proof.privacy')).toBeInTheDocument()
    expect(screen.getByText('shared.proof.loading')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'shared.proof.placeHold' })).toBeDisabled()

    resolveStatus(status())
    expect(await screen.findByText('shared.proof.none')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'shared.proof.heading' })).toBe(heading)
    expect(screen.getByLabelText('shared.proof.holdCaseReference')).toBe(caseReference)
  })

  it('lays out the author upload form before the status arrives', () => {
    vi.mocked(getPostProof).mockReturnValue(pending())
    render(
      <PostProofControls
        postId={postId}
        isOwner
        isAdmin={false}
        renderedProofFacts={null}
      />,
    )
    expect(screen.getByLabelText('shared.proof.fileLabel')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'shared.proof.upload' })).toBeDisabled()
  })

  it('keeps the last status on screen, with its controls disabled, while it reloads', async () => {
    vi.mocked(getPostProof)
      .mockResolvedValueOnce(status({ hasProof: true }))
      .mockReturnValue(pending())
    vi.mocked(removePostProof).mockResolvedValue()
    render(
      <PostProofControls
        postId={postId}
        isOwner
        isAdmin={false}
        renderedProofFacts={null}
      />,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'shared.proof.remove' }))
    await waitFor(() => expect(getPostProof).toHaveBeenCalledTimes(2))
    expect(screen.getByText('shared.proof.attached')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'shared.proof.remove' })).toBeDisabled()
  })

  it('clears the case reference once a placed hold is lifted', async () => {
    // Unheld, then held after the hold is placed, then unheld after it is lifted.
    vi.mocked(getPostProof)
      .mockResolvedValueOnce(status())
      .mockResolvedValueOnce(status({ legalHold: true }))
      .mockResolvedValue(status())
    vi.mocked(placePostProofHold).mockResolvedValue()
    vi.mocked(liftPostProofHold).mockResolvedValue()
    render(
      <PostProofControls
        postId={postId}
        isOwner={false}
        isAdmin
        renderedProofFacts={noStructuredFacts}
      />,
    )
    fireEvent.change(await screen.findByLabelText('shared.proof.holdCaseReference'), {
      target: { value: 'Case 123' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'shared.proof.placeHold' }))
    const liftHold = await screen.findByRole('button', { name: 'shared.proof.liftHold' })
    await waitFor(() => expect(liftHold).toBeEnabled())
    fireEvent.click(liftHold)

    // The input is hidden while the hold is shown, so it reappears only after the unheld status.
    const caseReference = await screen.findByLabelText('shared.proof.holdCaseReference')
    expect(liftPostProofHold).toHaveBeenCalledWith(postId)
    expect(caseReference).toHaveValue('')
    expect(screen.getByRole('button', { name: 'shared.proof.placeHold' })).toBeDisabled()
  })
})
