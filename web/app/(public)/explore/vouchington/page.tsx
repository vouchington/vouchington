import { vouchingtonLanding } from '@ts-shared/route-classification/article-landing-pages/vouchington'
import { createArticleLandingPage } from '@/lib/routes/article-landing-factory'

const route = createArticleLandingPage(vouchingtonLanding)

export const dynamic = 'force-dynamic'
export const generateMetadata = route.generateMetadata
export default route.Page
