import { post } from '@/test-helpers/lib/api/eval-requests'
import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { AddCase } from './cases'
import { evals } from '@/lib/api/client/evals'

describe('administrator case forms', () => {
  it.each([
    ['story_choice', 'rss', '', undefined],
    ['story_choice', 'rss', 'none', ['none']],
    ['story_choice', 'rss', 'abc', ['story:abc']],
    ['story_post', 'story', '', []],
    ['topics', 'post', 'a, b', ['a', 'b']],
  ] as const)(
    'adds a %s case from %s with answer %s',
    async (grader, kind, answer, expectedLabels) => {
      render(
        <AddCase
          grader={grader}
          pending={false}
          pilot={false}
          add={form => {
            void evals.add('s', new FormData(form), undefined, grader)
          }}
        />,
      )
      fireEvent.click(screen.getByRole('button', { name: 'Add case' }))
      const dialog = within(await screen.findByRole('dialog'))
      expect(dialog.queryByLabelText(/Classifier question/)).toBeNull()
      fireEvent.change(dialog.getByLabelText(/Source ID/), { target: { value: 'source-id' } })
      if (answer)
        fireEvent.change(dialog.getByLabelText(/Expected story ID|Expected topic IDs/), {
          target: { value: answer },
        })
      fireEvent.click(dialog.getByRole('button', { name: 'Add case' }))
      expect(post).toHaveBeenLastCalledWith(
        '/api/v1/evals/s/cases',
        expect.objectContaining({
          source: { kind, id: 'source-id' },
          expectedLabels,
          candidates: [],
        }),
      )
    },
  )
})
