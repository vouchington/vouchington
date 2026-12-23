import { firstRewardsCreditCardLanding } from '@ts-shared/route-classification/article-landing-pages/first-rewards-credit-card'
import { createArticleLandingPage } from '@/lib/routes/article-landing-factory'

const route = createArticleLandingPage(firstRewardsCreditCardLanding)

export const dynamic = 'force-dynamic'
export const generateMetadata = route.generateMetadata
export default route.Page
