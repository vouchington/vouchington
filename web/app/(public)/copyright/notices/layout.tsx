import type { Metadata } from 'next'

export const metadata: Metadata = {
  // Without this the pages inherit the root canonical, which names the home page.
  alternates: { canonical: null },
  robots: { index: false, follow: false },
}

export default function CopyrightNoticesLayout({ children }: { children: React.ReactNode }) {
  return children
}
