import { vouchaVsRedditLanding } from '@ts-shared/route-classification/article-landing-pages/voucha-vs-reddit'
import { createArticleLandingPage } from '@/lib/routes/article-landing-factory'

const route = createArticleLandingPage(vouchaVsRedditLanding)

export const dynamic = 'force-dynamic'
export const generateMetadata = route.generateMetadata
export default route.Page
