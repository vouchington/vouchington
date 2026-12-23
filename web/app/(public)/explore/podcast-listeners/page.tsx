import { podcastListenersLanding } from '@ts-shared/route-classification/article-landing-pages/podcast-listeners'
import { createArticleLandingPage } from '@/lib/routes/article-landing-factory'

const route = createArticleLandingPage(podcastListenersLanding)

export const dynamic = 'force-dynamic'
export const generateMetadata = route.generateMetadata
export default route.Page
