import { post } from '@/test-helpers/lib/api/eval-requests'
import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { AddCase } from './cases'
import { evals } from '@/lib/api/client/evals'

async function openForm(grader: 'story_post' | 'story_choice' | 'topics') {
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
  return dialog
}

describe('administrator case forms', () => {
  it.each([
    ['story_choice', 'rss', '', undefined],
    ['story_choice', 'rss', 'none', ['none']],
    ['story_choice', 'rss', 'abc', ['story:abc']],
    ['story_post', 'story', '', []],
    ['topics', 'post', 'a, b', ['a', 'b']],
    ['topics', 'post', '', []],
  ] as const)(
    'adds a %s case from %s with answer %s',
    async (grader, kind, answer, expectedLabels) => {
      const dialog = await openForm(grader)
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

  it('says that leaving the expected topics blank means no topic should be chosen', async () => {
    const dialog = await openForm('topics')
    expect(dialog.getByLabelText(/blank if no topic should be chosen/)).toBeVisible()
  })

  it.each(['story_post', 'story_choice', 'topics'] as const)(
    'submits a custom %s fixture after removing an extra candidate',
    async grader => {
      const dialog = await openForm(grader)
      const fill = (label: RegExp, value: string) =>
        fireEvent.change(dialog.getByLabelText(label), { target: { value } })
      fill(/^Source$/, 'custom')
      fill(grader === 'story_post' ? /Story title/ : /Source ID/, 'Fixture')
      if (grader !== 'story_post') {
        fill(/Candidate key/, 'one')
        fill(/Expected story ID|Expected topic IDs/, 'one')
      }
      fill(/Candidate title/, 'Example')
      if (grader !== 'topics') fill(/Article text/, 'Article')
      fireEvent.click(dialog.getByRole('button', { name: 'Add candidate' }))
      expect(dialog.getAllByLabelText(/Candidate title/)).toHaveLength(2)
      fireEvent.click(dialog.getByRole('button', { name: 'Remove last candidate' }))
      expect(dialog.getAllByLabelText(/Candidate title/)).toHaveLength(1)
      fireEvent.click(dialog.getByRole('button', { name: 'Add case' }))
      expect(post).toHaveBeenLastCalledWith(
        '/api/v1/evals/s/cases',
        expect.objectContaining({
          source:
            grader === 'story_post'
              ? { kind: 'custom', title: 'Fixture', publishedAt: '' }
              : { kind: 'custom', title: '', body: 'Fixture' },
          candidates: [
            {
              key: grader === 'story_post' ? 'article_1' : 'one',
              title: 'Example',
              body: grader === 'topics' ? 'Example' : 'Article',
            },
          ],
          expectedLabels: grader === 'story_post' ? [] : ['one'],
        }),
      )
    },
  )
})
