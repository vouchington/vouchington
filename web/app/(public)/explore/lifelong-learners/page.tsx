import { lifelongLearnersLanding } from '@ts-shared/route-classification/article-landing-pages/lifelong-learners'
import { createArticleLandingPage } from '@/lib/routes/article-landing-factory'

const route = createArticleLandingPage(lifelongLearnersLanding)

export const dynamic = 'force-dynamic'
export const generateMetadata = route.generateMetadata
export default route.Page
