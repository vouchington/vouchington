import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { PostDetailBody } from '@/components/posts/post-detail-body'
import { PostDetailHeading } from '@/components/posts/post-detail-heading'
import { ExperienceSeriesPanel } from '@/components/posts/experience-series-panel'
import { defaultTranslator } from '@ts-shared/ui-messages/default-translator'
import { ReviewLinkedExperiences } from '@/components/posts/review-linked-experiences'
import { posts } from '@/storybook/entities/fixtures/posts'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Posts/Post Detail Parts',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const post = posts[0]!

const labels = {
  underReview: 'Under review',
  badges: {
    private: 'Private',
    locked: 'Locked',
    followers: 'Followers',
    signedIn: 'Signed In',
    mutual: 'Mutual',
  },
  ratingAriaLabel: (name: string, rating: number) => `${name}: ${rating} out of 5 stars`,
  experience: {
    creditCard: 'Credit card experience',
    bankAccount: 'Bank account experience',
  },
}

export const Discussion: Story = {
  render: () => (
    <StoryFrame width='max-w-2xl'>
      <PostDetailHeading
        post={post}
        labels={labels}
        isOwner={false}
        isAdmin={false}
        currentUserId={null}
      >
        <p className='text-sm text-muted-foreground'>Posted in a public discussion.</p>
      </PostDetailHeading>
      <PostDetailBody
        post={post}
        html='<p>This fixture includes enough body text to exercise the detail view.</p>'
        labels={labels}
        isOwner={false}
        isAdmin={false}
      />
    </StoryFrame>
  ),
}

export const ExperienceSeries: Story = {
  render: () => (
    <StoryFrame width='max-w-2xl'>
      <ExperienceSeriesPanel
        t={defaultTranslator}
        post={{
          ...post,
          post_type: 'experience',
          can_add_experience_follow_up: true,
          experience_series_neighbors: {
            previous: [
              { id: 'application', slug: 'my-card-application', title: 'My card application' },
            ],
            next: [{ id: 'decision', slug: 'my-card-decision', title: 'I received a decision' }],
          },
        }}
      />
    </StoryFrame>
  ),
}

export const LinkedExperiences: Story = {
  render: () => (
    <StoryFrame width='max-w-2xl'>
      <ReviewLinkedExperiences
        experiences={[
          {
            id: post.id,
            title: 'My application arrived by mail',
            series_preview: [{ id: posts[1]!.id, title: 'I received a decision', slug: null }],
          },
        ]}
        t={defaultTranslator}
      />
    </StoryFrame>
  ),
}
