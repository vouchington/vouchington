import { landingMetadata, renderLanding, type PageProps } from '../../../(posts)/experience-landing'

export const dynamic = 'force-dynamic'

export function generateMetadata(props: PageProps) {
  return landingMetadata(props, 'explore')
}

export default function ExperienceLandingPage(props: PageProps) {
  return renderLanding(props, 'explore')
}
