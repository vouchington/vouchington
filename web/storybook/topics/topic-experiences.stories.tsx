import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { TopicExperienceList } from '@/components/topics/topic-experience-list'
import { TopicExperienceSummary } from '@/components/topics/topic-experience-summary'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { StoryFrame } from '@/storybook/story-frame'

const pageInfo = { has_next_page: false, end_cursor: null, start_cursor: null }
const summary = { outcome_counts: { approved: 1 }, free_form_count: 1 }

const meta = {
  title: 'Topics/Experiences',
  component: TopicExperienceList,
  args: { query: {} },
} satisfies Meta<typeof TopicExperienceList>

export default meta
type Story = StoryObj<typeof meta>

export const Reports: Story = {
  args: {
    initialPage: {
      page_info: pageInfo,
      results: [
        {
          id: 'statement-credit',
          href: '/experience/statement-credit',
          title: 'The statement credit posted',
          language: 'en',
          outcome: null,
          outcomeText: 'Received the credit within a week',
          occurredOn: '2026-06-01',
          monthOnly: true,
        },
        {
          id: 'pending-application',
          href: '/experience/pending-application',
          title: 'My application is under review',
          language: 'en',
          outcome: 'pending',
          outcomeText: null,
          occurredOn: '2026-05-21',
          monthOnly: false,
        },
        {
          id: 'online-approval',
          href: '/experience/online-approval',
          title: 'Approved after applying online',
          language: 'en',
          outcome: 'approved',
          outcomeText: null,
          occurredOn: '2026-05-03',
          monthOnly: false,
        },
      ],
    },
  },
  render: function ExperienceOverview(args) {
    const t = useTranslations()
    const locale = useUiLocale()
    return (
      <StoryFrame>
        <div className='space-y-4'>
          <TopicExperienceSummary
            summary={summary}
            locale={locale}
            t={t}
          />
          <TopicExperienceList {...args} />
        </div>
      </StoryFrame>
    )
  },
}

export const Empty: Story = {
  args: { initialPage: { page_info: pageInfo, results: [] } },
}
