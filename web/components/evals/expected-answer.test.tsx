import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { Example } from '@/types/evals'
import { ExpectedAnswer } from './expected-answer'

// What the API returns for a case whose source was deleted: the labels stay, the choices do not.
function withoutChoices(expected_labels: string[]) {
  return { expected_labels, candidate_snapshot: [] } as unknown as Example
}

describe('ExpectedAnswer for a classifier case with no saved choices', () => {
  it('lists the expected labels', () => {
    render(
      <ExpectedAnswer
        grader='classifier'
        example={withoutChoices(['a', 'b'])}
      />,
    )
    expect(screen.getAllByRole('listitem').map(item => item.textContent)).toEqual(['a', 'b'])
  })
  it('says No match when nothing is expected', () => {
    render(
      <ExpectedAnswer
        grader='classifier'
        example={withoutChoices([])}
      />,
    )
    expect(screen.getByText('No match')).toBeVisible()
  })
})
