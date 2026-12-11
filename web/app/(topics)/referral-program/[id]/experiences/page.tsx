import { createTopicExperiencesPage } from '@/lib/routes/topic-subpage-factories'
export const dynamic = 'force-dynamic'
const { generateMetadata, default: Page } = createTopicExperiencesPage('referral-program')
export { generateMetadata }
export default Page
