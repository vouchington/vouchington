import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { MyLists } from '@/components/lists/my-lists'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Lists/My Lists',
  component: MyLists,
  parameters: { nextjs: { appDirectory: true } },
  render: args => (
    <StoryFrame width='max-w-xl'>
      <MyLists {...args} />
    </StoryFrame>
  ),
} satisfies Meta<typeof MyLists>

export default meta
type Story = StoryObj<typeof meta>

const page_info = { has_next_page: false, start_cursor: null, end_cursor: null }

export const Default: Story = {
  args: {
    initialData: {
      results: [
        { __entity_type: 'list', id: 'list-card-picks' },
        { __entity_type: 'list', id: 'list-weekend' },
      ],
      lists: {
        'list-card-picks': {
          id: 'list-card-picks',
          name: 'Card picks',
          description: 'Cards I would get again',
        },
        'list-weekend': { id: 'list-weekend', name: 'Weekend reading', description: null },
      },
      page_info,
    },
    followedData: {
      unavailable_list_ids: ['hidden-list'],
      results: [{ __entity_type: 'list', id: 'list-essays' }],
      lists: { 'list-essays': { id: 'list-essays', name: 'Essays', description: null } },
      page_info,
    },
  },
}

export const Empty: Story = {
  args: {
    initialData: { results: [], lists: {}, page_info },
    followedData: { results: [], lists: {}, page_info, unavailable_list_ids: [] },
  },
}
