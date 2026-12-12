import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PostProofUploadControls } from '../post-proof-upload-controls'

vi.mock(import('@/lib/i18n/use-translations'), () => ({
  useTranslations: () => (key: string) => key,
}))

const ONE_MIB = 1024 * 1024

function proofFile(size: number, type: string, name: string) {
  return new File([new Uint8Array(size)], name, { type })
}

describe('PostProofUploadControls', () => {
  const act = vi.fn<(action: () => Promise<void>, message: string) => Promise<void>>(async () => {})

  it.each([
    ['empty', proofFile(0, 'application/pdf', 'empty.pdf')],
    ['oversized', proofFile(ONE_MIB + 1, 'application/pdf', 'large.pdf')],
    ['unsupported', proofFile(4, 'text/plain', 'notes.txt')],
  ])('shows the same invalid-file feedback for a %s file', (_label, file) => {
    render(
      <PostProofUploadControls
        postId='post-1'
        disabled={false}
        act={act}
      />,
    )
    const input = screen.getByLabelText('shared.proof.fileLabel')
    expect(input).toHaveAttribute('accept', 'image/png,image/jpeg,application/pdf')
    fireEvent.change(input, { target: { files: [file] } })
    expect(screen.getByRole('alert')).toHaveTextContent('shared.proof.invalidFile')
    expect(screen.getByRole('button', { name: 'shared.proof.upload' })).toBeDisabled()
  })

  it('enables upload for a PDF at the 1 MiB limit', () => {
    render(
      <PostProofUploadControls
        postId='post-1'
        disabled={false}
        act={act}
      />,
    )
    fireEvent.change(screen.getByLabelText('shared.proof.fileLabel'), {
      target: { files: [proofFile(ONE_MIB, 'application/pdf', 'proof.pdf')] },
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'shared.proof.upload' })).toBeEnabled()
  })
})
