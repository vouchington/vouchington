import { landingMetadata, renderLanding, type PageProps } from '../../experience-landing'

export const dynamic = 'force-dynamic'

export function generateMetadata(props: PageProps) {
  return landingMetadata(props, 'experiences')
}

export default function ExperienceLandingPage(props: PageProps) {
  return renderLanding(props, 'experiences')
}
