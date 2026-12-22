import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, within } from 'storybook/test'
import { CopyrightEuNoticeDetail } from '@/components/copyright/copyright-eu-notice-detail'
import { CopyrightNoticeDetailView } from '@/components/copyright/copyright-notice-detail'
import { CopyrightStaffCase } from '@/components/copyright/copyright-staff-case'
import { CopyrightStaffTerritorial } from '@/components/copyright/copyright-staff-territorial'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import { defaultTranslator } from '@/test-helpers/i18n/default-translator'
import { CommunityHeader } from '@/components/communities/community-header'
import { CopyrightStaffComplaint } from '@/components/copyright/copyright-staff-case-detail'
import { PostDetailMetadata } from '@/components/posts/post-detail-metadata'
import { TopicDetailHeader } from '@/components/topics/topic-detail-header'
import { makeBusyUsStaffCase } from '@/test-helpers/api-responses/copyright-staff-case'
import { communityEntities } from './entities/communities-story-fixtures'
import {
  setCopyrightStaffCaseFixture,
  clearCopyrightStaffCaseFixture,
} from './mocks/copyright-staff-case-fixture'
import { digest, hostedUrl, euNotice, territorialItem, usNotice } from './mobile-overflow-fixtures'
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

async function expectPhoneWidth(canvasElement: HTMLElement) {
  await expect(window.innerWidth).toBe(390)
  await expect(canvasElement.scrollWidth).toBe(canvasElement.clientWidth)
}

export const TopicName: Story = {
  render: () => <TopicDetailHeader topic={{ ...topics[0]!, name: topicName }} />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('heading', { name: topicName })).toBeVisible()
    await expectPhoneWidth(canvasElement)
  },
}

export const CommunityName: Story = {
  render: () => <CommunityHeader community={{ ...communityEntities[0]!, name: communityName }} />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('heading', { name: communityName })).toBeVisible()
    await expectPhoneWidth(canvasElement)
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
    await expectPhoneWidth(canvasElement)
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
    await expectPhoneWidth(canvasElement)
  },
}

const participantProps = { t: defaultTranslator, uiLocale: 'en-US' } as const

export const ParticipantNotice: Story = {
  render: () => (
    <CopyrightEuNoticeDetail
      {...participantProps}
      notice={euNotice}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: hostedUrl })).toBeVisible()
    await expect(canvas.getByText(digest)).toBeVisible()
    await expect(canvas.getByText(`Evidence: ${hostedUrl}`)).toBeVisible()
    await expectPhoneWidth(canvasElement)
  },
}

export const StaffReview: Story = {
  beforeEach() {
    setCopyrightStaffCaseFixture(username)
    return () => clearCopyrightStaffCaseFixture()
  },
  render: () => (
    <CopyrightStaffCase
      canAdminister
      pending={false}
      rationale='Reviewed'
      submit={() => undefined}
      submitRecovery={() => undefined}
      notice={makeCopyrightStaffQueueItem({
        targets: [{ ...notice.targets[0]!, hosted_use_url: hostedUrl }],
        restrictions: [notice.restrictions[0]!],
        action_intents: [{ ...notice.action_intents[0]!, failure_message: digest }],
        staydown_matches: [notice.staydown_matches[0]!],
      })}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const guests = await canvas.findByRole('list', { name: 'Issued guest access' })
    await expect(within(guests).getByText(`@${username}`, { exact: false })).toBeVisible()
    const revoke = within(guests).getByRole('button', { name: 'Revoke' })
    await expect(revoke).toBeVisible()
    await expect(revoke.getBoundingClientRect().right).toBeLessThanOrEqual(
      guests.getBoundingClientRect().right,
    )
    const review = canvas.getByRole('region', { name: `Restriction review for ${hostedUrl}` })
    await expect(within(review).getByRole('link', { name: hostedUrl })).toBeVisible()
    await expect(within(review).getByRole('button', { name: 'Confirm restriction' })).toBeVisible()
    const reverse = within(review).getByRole('button', { name: 'Reverse restriction' })
    await expect(reverse.getBoundingClientRect().right).toBeLessThanOrEqual(
      review.getBoundingClientRect().right,
    )
    await expect(
      canvas.getByText(`Media withholding failed: ${digest}`, { exact: false }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: `Original hosted use: ${hostedUrl}` }),
    ).toBeVisible()
    await expectPhoneWidth(canvasElement)
  },
}

export const TerritorialDecision: Story = {
  render: () => (
    <CopyrightStaffTerritorial
      pending={false}
      onReview={() => undefined}
      item={territorialItem}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: hostedUrl })).toBeVisible()
    await expect(canvas.getByText(`Internal rationale: ${digest}`)).toBeVisible()
    await expect(canvas.getByText(`Public explanation: ${hostedUrl}`)).toBeVisible()
    await expectPhoneWidth(canvasElement)
  },
}

export const UsNoticeDetail: Story = {
  render: () => (
    <CopyrightNoticeDetailView
      {...participantProps}
      notice={usNotice}
      responseEligibility={null}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('link', { name: hostedUrl })).toBeVisible()
    await expectPhoneWidth(canvasElement)
  },
}
