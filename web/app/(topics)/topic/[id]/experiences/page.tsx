import { createTopicExperiencesPage } from '@/lib/routes/topic-subpage-factories'
export const dynamic = 'force-dynamic'
const { generateMetadata, default: Page } = createTopicExperiencesPage('topic')
export { generateMetadata }
export default Page
