import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LinkEndorsements } from '@/components/web-search/link-endorsements'

const meta = {
  title: 'WebSearch/LinkEndorsements',
  component: LinkEndorsements,
} satisfies Meta<typeof LinkEndorsements>

export default meta
type Story = StoryObj<typeof meta>

export const PeopleIFollow: Story = {
  args: {
    endorsements: [
      {
        signal: 'vouched',
        users: [
          { id: 'user-1', username: 'maya-bakes' },
          { id: 'user-2', username: 'tomas-cycles' },
        ],
      },
      { signal: 'upvoted', users: [{ id: 'user-3', username: 'ines-reads' }] },
    ],
  },
}

export const Community: Story = {
  args: {
    endorsements: [
      { signal: 'vouched', users: [] },
      { signal: 'posted', users: [] },
      { signal: 'shared', users: [] },
      { signal: 'listed', users: [] },
    ],
  },
}

export const MixedNotes: Story = {
  args: {
    endorsements: [
      {
        signal: 'vouched',
        users: [
          {
            id: 'one',
            username: 'maya-bakes',
            vouch_note: { id: 'a', text: 'The step-by-step photos helped me shape my first loaf.' },
          },
          { id: 'two', username: 'tomas-cycles' },
          {
            id: 'three',
            username: 'ines-reads',
            vouch_note: { id: 'c', text: 'Try the overnight version if you have time.' },
          },
        ],
      },
    ],
  },
}
