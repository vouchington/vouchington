import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { Example } from '@/types/evals'
import { ExpectedAnswer } from './expected-answer'

// What the API returns for a case whose source was deleted: the labels stay, the choices do not.
function withoutChoices(expected_labels: string[]) {
  return { expected_labels, candidate_snapshot: [] } as unknown as Example
}

describe('ExpectedAnswer for classifier cases', () => {
  it('distinguishes a missing question from no match', () => {
    render(
      <ExpectedAnswer
        grader='classifier'
        example={withoutChoices(['a'])}
      />,
    )
    expect(screen.getByText('Match (question no longer available)')).toBeVisible()
  })
  it('summarizes multiple missing questions without exposing keys', () => {
    render(
      <ExpectedAnswer
        grader='classifier'
        example={withoutChoices(['a', 'b'])}
      />,
    )
    expect(screen.getByText('2 matches (questions no longer available)')).toBeVisible()
  })
  it.each([1, 2, 3])('shows a missing match alongside %i saved questions', count => {
    const example = withoutChoices(['a', 'missing-key'])
    example.candidate_snapshot = ['a', 'b', 'c']
      .slice(0, count)
      .map(key => ({ key, title: key, body: `Question ${key}` }))
    render(
      <ExpectedAnswer
        grader='classifier'
        example={example}
      />,
    )
    expect(screen.getByText('Question a')).toBeVisible()
    expect(screen.getByText('Match (question no longer available)')).toBeVisible()
    expect(screen.queryByText('missing-key')).toBeNull()
  })
  it('shows a saved question named none in a longer list', () => {
    const example = withoutChoices(['none'])
    example.candidate_snapshot = ['a', 'b', 'none'].map(key => ({
      key,
      title: key,
      body: `Question ${key}`,
    }))
    render(
      <ExpectedAnswer
        grader='classifier'
        example={example}
      />,
    )
    expect(screen.getByText('Question none')).toBeVisible()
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
