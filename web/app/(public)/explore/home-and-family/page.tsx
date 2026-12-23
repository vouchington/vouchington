import { homeAndFamilyLanding } from '@ts-shared/route-classification/article-landing-pages/home-and-family'
import { createArticleLandingPage } from '@/lib/routes/article-landing-factory'

const route = createArticleLandingPage(homeAndFamilyLanding)

export const dynamic = 'force-dynamic'
export const generateMetadata = route.generateMetadata
export default route.Page
