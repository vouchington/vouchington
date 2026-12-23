import { hackerNewsReadersLanding } from '@ts-shared/route-classification/article-landing-pages/hacker-news-readers'
import { createArticleLandingPage } from '@/lib/routes/article-landing-factory'

const route = createArticleLandingPage(hackerNewsReadersLanding)

export const dynamic = 'force-dynamic'
export const generateMetadata = route.generateMetadata
export default route.Page
