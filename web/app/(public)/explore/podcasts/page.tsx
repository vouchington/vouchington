import { podcastsLanding } from '@ts-shared/route-classification/article-landing-pages/podcasts'
import { createArticleLandingPage } from '@/lib/routes/article-landing-factory'

const route = createArticleLandingPage(podcastsLanding)

export const dynamic = 'force-dynamic'
export const generateMetadata = route.generateMetadata
export default route.Page
