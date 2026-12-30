import { expect, userEvent, within } from 'storybook/test'
import { AddCase } from '@/components/evals/cases'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { EvalWorkspace } from '@/components/evals/workspace'

const meta = {
  title: 'Admin/Classifier evaluations',
  component: EvalWorkspace,
  args: {
    initial: {
      administrator: true,
      enabled: true,
      can_write: true,
      slot: true,
      quota: false,
      keys: [],
      results: [],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    },
  },
} satisfies Meta<typeof EvalWorkspace>
export default meta
export const Empty: StoryObj<typeof meta> = {}
export const ModeratorWithoutSlot: StoryObj<typeof meta> = {
  args: {
    communityId: 'example',
    initial: {
      ...meta.args.initial,
      administrator: false,
      slot: false,
      keys: [{ id: 'example', provider: 'openai', last_four: '1234' }],
    },
  },
}

export const SetTypes: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'New set' }))
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole('dialog'))
    await expect(dialog.getAllByRole('radio')).toHaveLength(6)
    await expect(dialog.queryByRole('textbox')).toBeNull()
    await userEvent.click(dialog.getByRole('radio', { name: /^Story writing/ }))
    await expect(dialog.getByRole('radio', { name: /^Story writing/ })).toBeChecked()
  },
}

export const StoryClustering: StoryObj<typeof meta> = {
  render: () => (
    <AddCase
      grader='story_choice'
      pending={false}
      pilot={false}
      add={(_form, close) => close()}
    />
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Add case' }))
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole('dialog'))
    await expect(dialog.getByLabelText(/Expected story ID/)).toBeVisible()
    await expect(dialog.getByRole('combobox', { name: /Source/ })).toHaveValue('rss')
    await expect(dialog.queryByLabelText(/Classifier question/)).toBeNull()
  },
}
