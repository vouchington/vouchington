import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, within } from 'storybook/test'
import { CommunityHeader } from '@/components/communities/community-header'
import { CopyrightStaffComplaint } from '@/components/copyright/copyright-staff-case-detail'
import { PostDetailMetadata } from '@/components/posts/post-detail-metadata'
import { TopicDetailHeader } from '@/components/topics/topic-detail-header'
import { makeBusyUsStaffCase } from '@/test-helpers/api-responses/copyright-staff-case'
import { communityEntities } from './entities/communities-story-fixtures'
import { posts, topics } from './entities/entity-fixtures'
import { StoryFrame } from './story-frame'

const meta = {
  title: 'Layout/Mobile overflow',
  parameters: {
    viewport: {
      options: { phone: { name: 'Phone', styles: { width: '390px', height: '844px' } } },
    },
  },
  globals: { viewport: { value: 'phone', isRotated: false } },
  decorators: [
    Story => (
      <StoryFrame>
        <Story />
      </StoryFrame>
    ),
  ],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const topicName = 'a'.repeat(255)
const communityName = 'a'.repeat(100)
const username = 'a'.repeat(50)
const post = posts[0]!
const notice = makeBusyUsStaffCase()
const hostedUrl = `https://voucha.ai/discussion/${'a'.repeat(200)}`
const digest = 'a'.repeat(64)

export const TopicName: Story = {
  render: () => <TopicDetailHeader topic={{ ...topics[0]!, name: topicName }} />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('heading', { name: topicName })).toBeVisible()
    await expect(window.innerWidth).toBe(390)
    await expect(canvasElement.scrollWidth).toBe(canvasElement.clientWidth)
  },
}

export const CommunityName: Story = {
  render: () => <CommunityHeader community={{ ...communityEntities[0]!, name: communityName }} />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('heading', { name: communityName })).toBeVisible()
    await expect(window.innerWidth).toBe(390)
    await expect(canvasElement.scrollWidth).toBe(canvasElement.clientWidth)
  },
}

export const PostByline: Story = {
  render: () => (
    <PostDetailMetadata
      author={{ ...post.created_by!, username }}
      createdAt={post.created_at}
      bylineLabel={`Posted by ${username}`}
      separatorLabel='·'
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(`Posted by ${username}`)).toBeVisible()
    await expect(window.innerWidth).toBe(390)
    await expect(canvasElement.scrollWidth).toBe(canvasElement.clientWidth)
  },
}

export const CopyrightDetail: Story = {
  render: () => (
    <CopyrightStaffComplaint
      notice={{
        ...notice,
        targets: [{ ...notice.targets[0]!, hosted_use_url: hostedUrl }],
        evidence: [{ ...notice.evidence[0]!, sha256: digest }],
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(hostedUrl, { exact: false })).toBeVisible()
    await expect(canvas.getByText(`SHA-256 ${digest}`, { exact: false })).toBeVisible()
    await expect(window.innerWidth).toBe(390)
    await expect(canvasElement.scrollWidth).toBe(canvasElement.clientWidth)
  },
}
