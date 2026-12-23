import { chase524RuleLanding } from '@ts-shared/route-classification/article-landing-pages/chase-5-24-rule'
import { createArticleLandingPage } from '@/lib/routes/article-landing-factory'

const route = createArticleLandingPage(chase524RuleLanding)

export const dynamic = 'force-dynamic'
export const generateMetadata = route.generateMetadata
export default route.Page
