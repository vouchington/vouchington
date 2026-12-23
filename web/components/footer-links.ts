import type { Translator } from '@ts-shared/ui-messages'

export interface FooterLink {
  label: string
  href: string
  dataPw: string
}

export function getFooterSiteLinks(t: Translator): FooterLink[] {
  return [
    {
      label: t('extracted.plans.page.plans_dfe8b2f0'),
      href: '/plans',
      dataPw: 'footer-site-link-plans',
    },
    {
      label: t('extracted.threadid.page.support_be91940b'),
      href: 'mailto:support@voucha.ai',
      dataPw: 'footer-site-link-support',
    },
    {
      label: t('shared.footer.shortcuts'),
      href: '/article/keyboard-shortcuts',
      dataPw: 'footer-site-link-shortcuts',
    },
    {
      label: t('extracted.slug.layout.about_4efca0d1'),
      href: '/article/about',
      dataPw: 'footer-site-link-about',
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
    {
      label: t('shared.footer.communityGuidelines'),
      href: '/article/community-guidelines',
      dataPw: 'footer-site-link-community-guidelines',
    },
    {
      label: t('extracted.shared.reportReasonFieldset.copyright_8dfc77ab'),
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
    {
      label: t('shared.footer.cookies'),
      href: '/article/cookie-policy',
      dataPw: 'footer-site-link-cookies',
    },
  ]
}

export function getFooterContentLinks(t: Translator): FooterLink[] {
  return [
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
  ]
}
