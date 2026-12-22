import { createPostTagsPage } from '@/lib/routes/post-edit-factories'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.posts.postDetailTabs.manageTags_7a3cc33f',
)
const { default: Page } = createPostTagsPage('experience', 'experience')
export default Page
