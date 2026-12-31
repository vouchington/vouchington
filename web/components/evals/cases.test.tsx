import '@/test-helpers/next-navigation.mock-support'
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
  it.each(['source', 'candidate'])('protects a closed case with typed %s text', async kind => {
    const dialog = await openForm('story_post')
    const mayLeave = () => fireEvent(window, new Event('beforeunload', { cancelable: true }))
    fireEvent.change(dialog.getByLabelText(/^Source$/), { target: { value: 'custom' } })
    expect(mayLeave()).toBe(true)
    const label = kind === 'source' ? /Story title/ : /Article text/
    const field = dialog.getByLabelText(label)
    fireEvent.change(field, { target: { value: 'Unfinished' } })
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mayLeave()).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Add case' }))
    fireEvent.change(screen.getByLabelText(label), { target: { value: '' } })
    expect(mayLeave()).toBe(true)
  })

  it('stops guarding a saved case', () => {
    render(
      <AddCase
        grader='topics'
        pending={false}
        pilot={false}
        add={(_, close) => close()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Add case' }))
    const dialog = within(screen.getByRole('dialog'))
    fireEvent.change(dialog.getByLabelText(/Post ID/), { target: { value: 'example' } })
    expect(fireEvent(window, new Event('beforeunload', { cancelable: true }))).toBe(false)
    fireEvent.click(dialog.getByRole('button', { name: 'Add case' }))
    expect(fireEvent(window, new Event('beforeunload', { cancelable: true }))).toBe(true)
  })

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
      const label = { post: /Post ID/, rss: /Feed item ID/, story: /Story ID/ }[kind]
      fireEvent.change(dialog.getByLabelText(label), { target: { value: 'source-id' } })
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
    expect(dialog.getByLabelText('Expected topic IDs')).toHaveAccessibleDescription(/blank/i)
  })

  it('keeps only current story choices and clears a removed answer', async () => {
    const dialog = await openForm('story_choice')
    fireEvent.change(dialog.getByLabelText(/^Source$/), { target: { value: 'custom' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Add candidate' }))
    const answer = dialog.getByRole('combobox', { name: 'Expected story' })
    const change = (field: HTMLElement, value: string) =>
      fireEvent.change(field, { target: { value } })
    const key = dialog.getAllByLabelText('Candidate key')[1]!
    change(key, 'two')
    change(dialog.getAllByLabelText('Candidate title')[1]!, 'Example')
    change(answer, 'two')
    expect(answer).toHaveDisplayValue(/Example/)
    change(key, 'edited')
    expect(answer).toHaveValue('edited')
    fireEvent.click(dialog.getByRole('button', { name: 'Remove last candidate' }))
    expect(answer).toHaveValue('')
    expect(answer).toBeInvalid()
    change(answer, 'none')
    expect(answer).toHaveDisplayValue('No match')
    change(dialog.getByLabelText(/^Source$/), 'rss')
    expect(dialog.getByLabelText('Expected story ID')).toHaveValue('')
  })

  it.each(['story_post', 'story_choice', 'topics'] as const)(
    'submits a custom %s fixture after removing an extra candidate',
    async grader => {
      const dialog = await openForm(grader)
      const fill = (label: RegExp, value: string) =>
        fireEvent.change(dialog.getByLabelText(label), { target: { value } })
      fill(/^Source$/, 'custom')
      fill(grader === 'story_post' ? /Story title/ : /^Text/, 'Fixture')
      if (grader !== 'story_post') {
        fill(/Candidate key/, 'one')
        fill(/Expected story|Expected topic IDs/, 'one')
      }
      fill(/Candidate title|Topic name/, 'Example')
      if (grader !== 'topics') fill(/Article text/, 'Article')
      fireEvent.click(dialog.getByRole('button', { name: 'Add candidate' }))
      expect(dialog.getAllByLabelText(/Candidate title|Topic name/)).toHaveLength(2)
      fireEvent.click(dialog.getByRole('button', { name: 'Remove last candidate' }))
      expect(dialog.getAllByLabelText(/Candidate title|Topic name/)).toHaveLength(1)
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
