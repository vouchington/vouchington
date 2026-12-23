import { creditCardAnnualFeeLanding } from '@ts-shared/route-classification/article-landing-pages/credit-card-annual-fee'
import { createArticleLandingPage } from '@/lib/routes/article-landing-factory'

const route = createArticleLandingPage(creditCardAnnualFeeLanding)

export const dynamic = 'force-dynamic'
export const generateMetadata = route.generateMetadata
export default route.Page
