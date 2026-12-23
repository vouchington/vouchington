import { softwareEngineeringLanding } from '@ts-shared/route-classification/article-landing-pages/software-engineering'
import { createArticleLandingPage } from '@/lib/routes/article-landing-factory'

const route = createArticleLandingPage(softwareEngineeringLanding)

export const dynamic = 'force-dynamic'
export const generateMetadata = route.generateMetadata
export default route.Page
