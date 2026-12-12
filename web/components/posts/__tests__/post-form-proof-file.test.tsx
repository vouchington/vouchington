import { VALID_REVIEW_CONTENT } from '@/test-helpers/components/posts/post-form.mock-support'

import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { PostForm } from '../post-form'

const ONE_MIB = 1024 * 1024
const proofLabel = 'Optional proof (PNG, JPEG, or PDF, up to 1 MiB)'
const invalidProof = 'Choose a PNG, JPEG, or PDF file no larger than 1 MiB.'

function proofFile(size: number, type: string, name: string) {
  return new File([new Uint8Array(size)], name, { type })
}

function renderReviewForm() {
  render(<PostForm postType='review' />)
  fireEvent.change(screen.getByPlaceholderText('Write your post...'), {
    target: { value: VALID_REVIEW_CONTENT },
  })
  return {
    input: screen.getByLabelText(proofLabel),
    submit: screen.getByRole('button', { name: 'Post' }),
  }
}

describe('PostForm proof file', () => {
  it.each([
    ['empty', proofFile(0, 'application/pdf', 'empty.pdf')],
    ['oversized', proofFile(ONE_MIB + 1, 'image/jpeg', 'large.jpg')],
    ['unsupported', proofFile(4, 'text/plain', 'notes.txt')],
  ])('uses one result to block submit for a %s file', (_label, file) => {
    const { input, submit } = renderReviewForm()
    expect(input).toHaveAttribute('accept', 'image/png,image/jpeg,application/pdf')
    expect(submit).toBeEnabled()
    fireEvent.change(input, { target: { files: [file] } })
    expect(screen.getByRole('alert')).toHaveTextContent(invalidProof)
    expect(submit).toBeDisabled()
  })

  it('leaves submit enabled for a PNG at the 1 MiB limit', () => {
    const { input, submit } = renderReviewForm()
    fireEvent.change(input, {
      target: { files: [proofFile(ONE_MIB, 'image/png', 'proof.png')] },
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(submit).toBeEnabled()
  })
})
