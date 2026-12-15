import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { EvalWorkspace } from '@/components/evals/workspace'

const meta = {
  title: 'Admin/Classifier evaluations',
  component: EvalWorkspace,
  args: {
    initial: {
      administrator: true,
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
