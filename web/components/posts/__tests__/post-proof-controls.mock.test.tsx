import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { PostProofControls } from '../post-proof-controls'

const { translate } = vi.hoisted(() => ({
  translate: (key: string, values?: { deadline?: string }) =>
    values?.deadline ? `${key}: ${values.deadline}` : key,
}))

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

import onError, { onSuccess } from '@/lib/on-error'
import {
  getPostProof,
  uploadPostProof,
  removePostProof,
  downloadPostProof,
  verifyPostProof,
  placePostProofHold,
  liftPostProofHold,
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

async function showControls(value: PostProofStatus, isOwner = false, isAdmin = false) {
  vi.mocked(getPostProof).mockResolvedValue(value)
  render(
    <PostProofControls
      postId={postId}
      isOwner={isOwner}
      isAdmin={isAdmin}
      renderedProofFacts={isAdmin ? noStructuredFacts : null}
    />,
  )
  await screen.findByRole('heading', { name: 'shared.proof.heading' })
}

describe('PostProofControls', () => {
  beforeEach(() => vi.resetAllMocks())
  afterEach(() => vi.restoreAllMocks())

  it('shows the privacy guidance and deadline, without admin actions to the author', async () => {
    await showControls(status({ proofRequestedUntil: '2030-04-05T12:30:00.000Z' }), true)
    expect(screen.getByText('shared.proof.privacy')).toBeInTheDocument()
    expect(screen.getByText(/shared\.proof\.requestedUntil:/)).toHaveTextContent('2030')
    expect(screen.getByText('shared.proof.none')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'shared.proof.download' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'shared.proof.placeHold' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'shared.proof.upload' })).toBeDisabled()
  })

  it('validates file types and uploads a selected file', async () => {
    await showControls(status(), true)
    const input = screen.getByLabelText('shared.proof.fileLabel')
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'bad.txt', { type: 'text/plain' })] },
    })
    expect(screen.getByRole('alert')).toHaveTextContent('shared.proof.invalidFile')
    expect(screen.getByRole('button', { name: 'shared.proof.upload' })).toBeDisabled()
    const file = new File(['evidence'], 'proof.pdf', { type: 'application/pdf' })
    fireEvent.change(input, { target: { files: [file] } })
    vi.mocked(uploadPostProof).mockResolvedValue()
    vi.mocked(getPostProof).mockResolvedValue(status({ hasProof: true }))
    fireEvent.click(screen.getByRole('button', { name: 'shared.proof.upload' }))
    await waitFor(() => expect(uploadPostProof).toHaveBeenCalledWith(postId, file))
    expect(await screen.findByRole('button', { name: 'shared.proof.remove' })).toBeInTheDocument()
    expect(onSuccess).toHaveBeenCalledWith('shared.proof.uploaded')
  })

  it('removes author proof and prevents removal while held', async () => {
    await showControls(status({ hasProof: true }), true)
    vi.mocked(removePostProof).mockResolvedValue()
    vi.mocked(getPostProof).mockResolvedValue(status({ hasProof: true, legalHold: true }))
    fireEvent.click(screen.getByRole('button', { name: 'shared.proof.remove' }))
    await waitFor(() => expect(removePostProof).toHaveBeenCalledWith(postId))
    expect(await screen.findByText('shared.proof.holdBlocks')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'shared.proof.remove' })).not.toBeInTheDocument()
  })

  it('lets an administrator verify evidence and place or release a hold', async () => {
    await showControls(status({ hasProof: true, proofId: 'proof-1', canVerify: true }), false, true)
    vi.mocked(verifyPostProof).mockResolvedValue()
    vi.mocked(placePostProofHold).mockResolvedValue()
    vi.mocked(liftPostProofHold).mockResolvedValue()
    vi.mocked(getPostProof).mockResolvedValue(
      status({ hasProof: true, proofId: 'proof-1', proofVerified: true }),
    )
    expect(screen.getByRole('button', { name: 'shared.proof.verify' })).toBeDisabled()
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:proof')
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    vi.mocked(downloadPostProof).mockResolvedValueOnce({
      file: new Blob(['proof']),
      filename: 'proof.pdf',
      proofId: 'proof-1',
    })
    fireEvent.click(screen.getByRole('button', { name: 'shared.proof.download' }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'shared.proof.verify' })).toBeEnabled(),
    )
    fireEvent.click(screen.getByRole('button', { name: 'shared.proof.verify' }))
    await waitFor(() => expect(verifyPostProof).toHaveBeenCalledWith(postId, 'proof-1'))
    expect(await screen.findByText(/shared\.proof\.verified/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'shared.proof.verify' })).not.toBeInTheDocument()
    vi.mocked(getPostProof).mockResolvedValue(
      status({ hasProof: true, proofVerified: true, legalHold: true }),
    )
    const holdButton = screen.getByRole('button', { name: 'shared.proof.placeHold' })
    expect(holdButton).toBeDisabled()
    fireEvent.change(screen.getByLabelText('shared.proof.holdCaseReference'), {
      target: { value: ' Case 123 ' },
    })
    // The panel can show new status while its refresh still disables the buttons.
    await waitFor(() => expect(holdButton).toBeEnabled())
    fireEvent.click(holdButton)
    await waitFor(() => expect(placePostProofHold).toHaveBeenCalledWith(postId, 'Case 123'))
    const liftButton = await screen.findByRole('button', { name: 'shared.proof.liftHold' })
    await waitFor(() => expect(liftButton).toBeEnabled())
    fireEvent.click(liftButton)
    await waitFor(() => expect(liftPostProofHold).toHaveBeenCalledWith(postId))
  })

  it('downloads proof for an administrator and reports a failed download', async () => {
    await showControls(status({ hasProof: true, proofId: 'proof-1' }), false, true)
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:proof')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const blob = new Blob(['proof'])
    vi.mocked(downloadPostProof).mockResolvedValueOnce({
      file: blob,
      filename: 'proof.pdf',
      proofId: 'proof-1',
    })
    fireEvent.click(screen.getByRole('button', { name: 'shared.proof.download' }))
    await waitFor(() => expect(click).toHaveBeenCalledOnce())
    expect(create).toHaveBeenCalledWith(blob)
    expect(revoke).not.toHaveBeenCalled()
    const failure = new Error('download failed')
    vi.mocked(downloadPostProof).mockRejectedValueOnce(failure)
    fireEvent.click(screen.getByRole('button', { name: 'shared.proof.download' }))
    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith(failure, { fallback: 'shared.proof.loadFailed' }),
    )
  })

  it('hides verification of an administrator’s own proof', async () => {
    await showControls(status({ hasProof: true, proofId: 'proof-1', canVerify: false }), true, true)
    expect(screen.queryByRole('button', { name: 'shared.proof.verify' })).not.toBeInTheDocument()
  })

  it('verifies the downloaded replacement identity rather than stale status', async () => {
    await showControls(status({ hasProof: true, proofId: 'proof-1', canVerify: true }), false, true)
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:proof')
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    vi.mocked(downloadPostProof).mockResolvedValueOnce({
      file: new Blob(['replacement']),
      filename: 'proof.pdf',
      proofId: 'proof-2',
    })
    vi.mocked(getPostProof).mockResolvedValue(
      status({ hasProof: true, proofId: 'proof-2', canVerify: true }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'shared.proof.download' }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'shared.proof.verify' })).toBeEnabled(),
    )
    vi.mocked(verifyPostProof).mockResolvedValue()
    fireEvent.click(screen.getByRole('button', { name: 'shared.proof.verify' }))
    await waitFor(() => expect(verifyPostProof).toHaveBeenCalledWith(postId, 'proof-2'))
  })

  it('requires another download after verification fails on a replacement', async () => {
    await showControls(status({ hasProof: true, proofId: 'proof-1', canVerify: true }), false, true)
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:proof')
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    vi.mocked(downloadPostProof).mockResolvedValueOnce({
      file: new Blob(['old']),
      filename: 'proof.pdf',
      proofId: 'proof-1',
    })
    fireEvent.click(screen.getByRole('button', { name: 'shared.proof.download' }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'shared.proof.verify' })).toBeEnabled(),
    )
    vi.mocked(verifyPostProof).mockRejectedValueOnce(new Error('Proof changed'))
    vi.mocked(getPostProof).mockResolvedValue(
      status({ hasProof: true, proofId: 'proof-2', canVerify: true }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'shared.proof.verify' }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'shared.proof.verify' })).toBeDisabled(),
    )
    expect(verifyPostProof).toHaveBeenCalledWith(postId, 'proof-1')
  })

  it('requires matching displayed facts and a fresh download after those facts change', async () => {
    const oldFacts = '[null,[{"rating":3,"topic_id":"topic-1"}]]'
    const newFacts = '[null,[{"rating":5,"topic_id":"topic-1"}]]'
    const proofStatus = status({
      hasProof: true,
      proofId: 'proof-2',
      proofFacts: newFacts,
      canVerify: true,
    })
    vi.mocked(getPostProof).mockResolvedValue(proofStatus)
    const controls = (facts: string) => (
      <PostProofControls
        postId={postId}
        isOwner={false}
        isAdmin
        renderedProofFacts={facts}
      />
    )
    const view = render(controls(oldFacts))
    const download = await screen.findByRole('button', { name: 'shared.proof.download' })
    const verify = screen.getByRole('button', { name: 'shared.proof.verify' })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:proof')
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    vi.mocked(downloadPostProof).mockResolvedValue({
      file: new Blob(['evidence']),
      filename: 'proof.pdf',
      proofId: 'proof-2',
    })
    fireEvent.click(download)
    await waitFor(() => expect(click).toHaveBeenCalledOnce())
    expect(verify).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'shared.proof.refreshPostDetails' }))
    await screen.findByRole('button', { name: 'shared.proof.download' })
    view.rerender(controls(newFacts))
    expect(screen.getByRole('button', { name: 'shared.proof.verify' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'shared.proof.refreshPostDetails' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'shared.proof.download' }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'shared.proof.verify' })).toBeEnabled(),
    )
  })

  it('offers retry after a load error and reloads after an action error', async () => {
    const loadFailure = new Error('load failed')
    vi.mocked(getPostProof)
      .mockRejectedValueOnce(loadFailure)
      .mockResolvedValue(status({ hasProof: true }))
    render(
      <PostProofControls
        postId={postId}
        isOwner
        isAdmin={false}
        renderedProofFacts={null}
      />,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'shared.proof.retryLoad' }))
    const remove = await screen.findByRole('button', { name: 'shared.proof.remove' })
    expect(onError).toHaveBeenCalledWith(loadFailure, { fallback: 'shared.proof.loadFailed' })
    const updateFailure = new Error('remove failed')
    vi.mocked(removePostProof).mockRejectedValueOnce(updateFailure)
    fireEvent.click(remove)
    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith(updateFailure, {
        fallback: 'shared.proof.updateFailed',
      }),
    )
    expect(await screen.findByRole('button', { name: 'shared.proof.remove' })).toBeInTheDocument()
  })
})
