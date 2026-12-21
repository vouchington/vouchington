import type { Translator } from '@ts-shared/ui-messages'

export function getPostCollectionLabel(slug: string, t: Translator): string {
  switch (slug) {
    case 'review': {
      return t('extracted.intents.productPosts.reviews_84cb7871')
    }
    case 'experience': {
      return t('extracted.intents.productPosts.experiences_1da65e3a')
    }
    case 'article': {
      return t('extracted.intents.productPosts.articles_b14ac78a')
    }
    case 'blog-post': {
      return t('shared.postType.blogPosts')
    }
    case 'story': {
      return t('extracted.intents.productPosts.stories_6d09cf57')
    }
    case 'link': {
      return t('extracted.intents.productPosts.links_9024c197')
    }
    default: {
      return t('extracted.intents.productPosts.discussions_60157cfc')
    }
  }
}
