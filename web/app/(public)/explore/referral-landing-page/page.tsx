import { referralLandingPageLanding } from '@ts-shared/route-classification/article-landing-pages/referral-landing-page'
import { createArticleLandingPage } from '@/lib/routes/article-landing-factory'

const route = createArticleLandingPage(referralLandingPageLanding)

export const dynamic = 'force-dynamic'
export const generateMetadata = route.generateMetadata
export default route.Page
