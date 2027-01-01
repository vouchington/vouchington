import type { Translator } from '@ts-shared/ui-messages'

export interface FooterLink {
  label: string
  href: string
  dataPw: string
}

interface FooterLinkGroup {
  id: string
  label: string
  links: readonly FooterLink[]
}

const GITHUB_REPOSITORY_URL = 'https://github.com/vouchington/vouchington'

/** Links that stay visible while the rest of the footer is collapsed. */
export function getFooterPrimaryLinks(t: Translator): FooterLink[] {
  return [
    {
      label: t('extracted.slug.layout.about_4efca0d1'),
      href: '/article/about',
      dataPw: 'footer-site-link-about',
    },
    {
      label: t('extracted.threadid.page.support_be91940b'),
      href: 'mailto:support@voucha.ai',
      dataPw: 'footer-site-link-support',
    },
    {
      label: t('shared.footer.terms'),
      href: '/article/terms-of-service',
      dataPw: 'footer-site-link-terms',
    },
    {
      label: t('extracted.privacy.page.privacy_54a57c31'),
      href: '/article/privacy-policy',
      dataPw: 'footer-site-link-privacy',
    },
  ]
}

export function getFooterLinkGroups(t: Translator): FooterLinkGroup[] {
  return [
    {
      id: 'product',
      label: t('shared.footer.product'),
      links: [
        {
          label: t('extracted.plans.page.plans_dfe8b2f0'),
          href: '/plans',
          dataPw: 'footer-site-link-plans',
        },
        {
          label: t('shared.footer.shortcuts'),
          href: '/article/keyboard-shortcuts',
          dataPw: 'footer-site-link-shortcuts',
        },
        {
          label: t('shared.footer.github'),
          href: GITHUB_REPOSITORY_URL,
          dataPw: 'footer-site-link-github',
        },
      ],
    },
    {
      id: 'browse',
      label: t('shared.footer.browse'),
      links: [
        {
          label: t('shared.articleLanding.index.title'),
          href: '/explore',
          dataPw: 'footer-content-link-explore',
        },
        {
          label: t('extracted.lib.routeConfigs.stories_6d09cf57'),
          href: '/stories',
          dataPw: 'footer-content-link-stories',
        },
        {
          label: t('extracted.lib.routeConfigs.discussions_60157cfc'),
          href: '/discussions',
          dataPw: 'footer-content-link-discussions',
        },
        {
          label: t('extracted.lib.routeConfigs.experiences_1da65e3a'),
          href: '/experiences',
          dataPw: 'footer-content-link-experiences',
        },
        {
          label: t('extracted.compare.topicLinks.reviews_84cb7871'),
          href: '/reviews',
          dataPw: 'footer-content-link-reviews',
        },
        {
          label: t('shared.postType.blogPosts'),
          href: '/blog',
          dataPw: 'footer-content-link-blog-posts',
        },
        {
          label: t('extracted.domains.page.domains_ced67718'),
          href: '/domains',
          dataPw: 'footer-content-link-domains',
        },
      ],
    },
    {
      id: 'policies',
      label: t('shared.footer.policies'),
      links: [
        {
          label: t('shared.footer.communityGuidelines'),
          href: '/article/community-guidelines',
          dataPw: 'footer-site-link-community-guidelines',
        },
        {
          label: t('shared.footer.cookies'),
          href: '/article/cookie-policy',
          dataPw: 'footer-site-link-cookies',
        },
      ],
    },
    {
      id: 'copyright',
      label: t('extracted.shared.reportReasonFieldset.copyright_8dfc77ab'),
      links: [
        {
          label: t('shared.footer.copyrightPolicy'),
          href: '/copyright',
          dataPw: 'footer-site-link-copyright',
        },
        {
          label: t('shared.footer.designatedAgent'),
          href: '/copyright/designated-agent',
          dataPw: 'footer-site-link-designated-agent',
        },
        {
          label: t('shared.footer.repeatInfringerPolicy'),
          href: '/copyright/repeat-infringer-policy',
          dataPw: 'footer-site-link-repeat-infringer-policy',
        },
      ],
    },
  ]
}
