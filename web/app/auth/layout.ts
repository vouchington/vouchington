import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'

export const generateMetadata = translatedNoIndexMetadata('shared.pageTitle.authentication')

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return children
}
