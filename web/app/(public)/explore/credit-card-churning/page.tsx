import { creditCardChurningLanding } from '@ts-shared/route-classification/article-landing-pages/credit-card-churning'
import { createArticleLandingPage } from '@/lib/routes/article-landing-factory'

const route = createArticleLandingPage(creditCardChurningLanding)

export const dynamic = 'force-dynamic'
export const generateMetadata = route.generateMetadata
export default route.Page
