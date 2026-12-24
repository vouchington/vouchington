import { LATEST_EXPERIENCES_LIMIT } from '@ts-shared/route-classification/experience-links'
import { readOptionalSection } from '@/components/shared/read-optional-section'
import { getPosts } from '@/lib/api/server/posts'

/** The newest public experiences for one template, or `null` when the read fails. */
export function readLatestExperiences(template: string) {
  return readOptionalSection(
    getPosts({
      searchParams: {
        post_types: 'experience',
        experience_template_key: template,
        sort: 'new',
        limit: LATEST_EXPERIENCES_LIMIT,
      },
    }),
    'explore/latest-experiences',
  )
}
