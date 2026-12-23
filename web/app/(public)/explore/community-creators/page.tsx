import { communityCreatorsLanding } from '@ts-shared/route-classification/article-landing-pages/community-creators'
import { createArticleLandingPage } from '@/lib/routes/article-landing-factory'

const route = createArticleLandingPage(communityCreatorsLanding)

export const dynamic = 'force-dynamic'
export const generateMetadata = route.generateMetadata
export default route.Page
