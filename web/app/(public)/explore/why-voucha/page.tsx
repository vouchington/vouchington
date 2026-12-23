import { whyVouchaLanding } from '@ts-shared/route-classification/article-landing-pages/why-voucha'
import { createArticleLandingPage } from '@/lib/routes/article-landing-factory'

const route = createArticleLandingPage(whyVouchaLanding)

export const dynamic = 'force-dynamic'
export const generateMetadata = route.generateMetadata
export default route.Page
