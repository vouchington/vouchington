import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LinkTab, LinkTabs } from '@/components/shared/link-tabs'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Shared/Link Tabs',
  component: LinkTabs,
  args: { label: 'Content type', children: null },
} satisfies Meta<typeof LinkTabs>

export default meta
type Story = StoryObj<typeof meta>

const TABS = ['News', 'Podcasts', 'Videos', 'Discussions', 'Communities']

function Tabs({ current }: { current: string }) {
  return TABS.map(tab => (
    <LinkTab
      key={tab}
      href={`/${tab.toLowerCase()}`}
      active={tab === current}
      data-pw='story-link-tab'
    >
      {tab}
    </LinkTab>
  ))
}

export const FullWidth: Story = {
  render: args => (
    <StoryFrame>
      <LinkTabs {...args}>
        <Tabs current='News' />
      </LinkTabs>
    </StoryFrame>
  ),
}

/** In a page header the row is only as wide as its tabs. */
export const BesideOtherControls: Story = {
  render: args => (
    <StoryFrame>
      <LinkTabs
        {...args}
        className='w-auto max-w-full'
      >
        <Tabs current='Podcasts' />
      </LinkTabs>
    </StoryFrame>
  ),
}

/** The row scrolls inside its own box and starts with the current tab in view. */
export const Narrow: Story = {
  render: args => (
    <StoryFrame>
      <div className='w-64'>
        <LinkTabs {...args}>
          <Tabs current='Communities' />
        </LinkTabs>
      </div>
    </StoryFrame>
  ),
}
