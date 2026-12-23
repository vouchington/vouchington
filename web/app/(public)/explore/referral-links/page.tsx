import { referralLinksLanding } from '@ts-shared/route-classification/article-landing-pages/referral-links'
import { createArticleLandingPage } from '@/lib/routes/article-landing-factory'

const route = createArticleLandingPage(referralLinksLanding)

export const dynamic = 'force-dynamic'
export const generateMetadata = route.generateMetadata
export default route.Page
