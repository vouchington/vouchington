import type { ComponentProps } from 'react'
import { createTranslator } from '@ts-shared/ui-messages'
import { getPostDetailLabels } from '@/components/posts/post-detail-labels'
import { PostDetailView } from '@/components/posts/post-detail-view'
import { loadJsonMessages } from '@/lib/i18n/load-json-messages'

const t = createTranslator('en', await loadJsonMessages('en'))

/** The post view with the English labels its server wrapper would pass. */
export function PostDetailInEnglish(props: Omit<ComponentProps<typeof PostDetailView>, 'labels'>) {
  return (
    <PostDetailView
      {...props}
      labels={getPostDetailLabels(props.post, t)}
    />
  )
}
