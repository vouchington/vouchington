import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { RssArticleContent } from '@/components/rss-feed-items/rss-article-content'
import { useTranslations } from '@/lib/i18n/use-translations'
import { newsItems } from '@/storybook/entities/entity-fixtures'
import { EntityStoryFrame } from '@/storybook/entities/entity-story-frame'

const meta = {
  title: 'RSS Feed Items/Article Content',
  component: RssArticleContent,
} satisfies Meta<typeof RssArticleContent>

export default meta

function ArticleContent({ contentHtml }: { contentHtml?: string }) {
  const t = useTranslations()
  return (
    <RssArticleContent
      item={newsItems[0]!}
      contentHtml={contentHtml}
      t={t}
      uiLocale='en-US'
    />
  )
}

export const FullText: StoryObj = {
  render: () => (
    <EntityStoryFrame title='Full text'>
      <ArticleContent contentHtml='<p>The full text of the article, as its source published it.</p>' />
    </EntityStoryFrame>
  ),
}

export const SummaryOnly: StoryObj = {
  render: () => (
    <EntityStoryFrame title='Summary only'>
      <ArticleContent />
    </EntityStoryFrame>
  ),
}
